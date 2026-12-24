#!/usr/bin/env node
'use strict';
/**
 * Pont entre un client d'IA (messages JSON-RPC sur stdin et stdout, un par
 * ligne) et ActoGraph ouvert sur ce poste (HTTP sur 127.0.0.1, port aléatoire).
 *
 * Aucune dépendance, Node 20 au moins, CommonJS : lancé avec l'exécutable
 * d'ActoGraph et `ELECTRON_RUN_AS_NODE=1`.
 *
 *   ACTOGRAPH_MCP_KEY            clé copiée depuis les préférences d'ActoGraph
 *   ACTOGRAPH_MCP_ENDPOINT_FILE  fichier d'accès écrit par ActoGraph (le port)
 *
 * Le port est libre dès qu'ActoGraph se ferme : un autre programme peut le
 * prendre. Chaque message ouvre donc sa connexion, y exige la preuve que le
 * serveur connaît la clé, et n'envoie la clé que sur cette même connexion.
 */
const {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} = require('node:crypto');
const { readFileSync } = require('node:fs');
const http = require('node:http');

const KEY = (process.env.ACTOGRAPH_MCP_KEY || '').trim();
const ENDPOINT_FILE = process.env.ACTOGRAPH_MCP_ENDPOINT_FILE || '';
const PROOF_TIMEOUT = 5000;
const MAX_PROOF = 4096;
const VERSION_META = 'io.modelcontextprotocol/protocolVersion';

// Ces textes sont lus par l'IA, qui les transmet à l'utilisateur.
const NOT_RUNNING =
  'ActoGraph is not running on this computer. Ask the user to open ActoGraph, then try again.';
const NO_ENDPOINT =
  'ActoGraph is not running on this computer, or its AI access is turned off. Ask the user to open ActoGraph, check in its preferences that AI access is turned on, then try again.';
const BAD_KEY =
  'ActoGraph refused this connection: AI access is turned off or the key is no longer valid. Ask the user to open ActoGraph preferences, turn AI access on, create a new key and copy it into the configuration of this assistant.';
const INTERRUPTED =
  'ActoGraph stopped before answering, so the action may or may not have been done. Ask the user to open ActoGraph, then check the current state before trying again.';
const UNREADABLE = 'ActoGraph sent an unexpected answer (HTTP status ';

class BridgeError extends Error {}

/** stdout ne porte que le protocole. Jamais la clé ici non plus. */
const log = (text) => process.stderr.write(`[actograph-mcp-bridge] ${text}\n`);
const send = (message) => process.stdout.write(JSON.stringify(message) + '\n');

/** Relu à chaque message : ActoGraph change de port à chaque ouverture. */
function readPort() {
  let port;
  try {
    ({ port } = JSON.parse(readFileSync(ENDPOINT_FILE, 'utf8')));
  } catch {
    throw new BridgeError(NO_ENDPOINT);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new BridgeError(NO_ENDPOINT);
  }
  return port;
}

/** Agent limité à une seule connexion : si elle tombe, rien ne la remplace. */
function singleConnection() {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const connect = agent.createConnection;
  let opened = false;
  agent.createConnection = function (options, done) {
    if (opened) {
      done(new BridgeError(NOT_RUNNING));
      return undefined;
    }
    opened = true;
    return connect.call(this, options, done);
  };
  return agent;
}

function post(agent, port, path, headers, body, timeout) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        agent,
        host: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          ...headers,
        },
      },
      resolve,
    );
    if (timeout) {
      const timer = setTimeout(
        () => request.destroy(new Error('timeout')),
        timeout,
      );
      request.on('close', () => clearTimeout(timer));
    }
    request.on('error', reject);
    request.end(body);
  });
}

async function readText(response, limit = Infinity) {
  response.setEncoding('utf8');
  let text = '';
  for await (const chunk of response) {
    text += chunk;
    if (text.length > limit) throw new Error('answer too long');
  }
  return text;
}

/** Le port entre dans le calcul : une preuve relayée d'ailleurs est fausse. */
async function checkProof(agent, port) {
  const nonce = randomBytes(32).toString('hex');
  let status;
  let proof;
  try {
    const body = JSON.stringify({ nonce });
    const response = await post(agent, port, '/proof', {}, body, PROOF_TIMEOUT);
    status = response.statusCode;
    const text = await readText(response, MAX_PROOF);
    if (status === 200) ({ proof } = JSON.parse(text));
  } catch (error) {
    if (status === undefined) throw new BridgeError(NOT_RUNNING);
    log(`unreadable proof from port ${port}`);
  }
  const keyHash = createHash('sha256').update(KEY).digest('hex');
  const expected = createHmac('sha256', keyHash)
    .update(`${nonce}:${port}`)
    .digest();
  const received = Buffer.from(typeof proof === 'string' ? proof : '', 'hex');
  if (
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  ) {
    log(`the program on port ${port} did not prove that it knows the key`);
    throw new BridgeError(BAD_KEY);
  }
}

/** Version négociée à `initialize`, à rappeler ensuite (avant 2026-07-28). */
let negotiatedVersion;

const PLAIN_HEADER = /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/;
const headerValue = (value) =>
  PLAIN_HEADER.test(value) && !value.startsWith('=?base64?')
    ? value
    : `=?base64?${Buffer.from(value).toString('base64')}?=`;

function protocolHeaders(message) {
  const headers = { accept: 'application/json, text/event-stream' };
  const modern = message.params?._meta?.[VERSION_META];
  const version =
    modern ?? (message.method === 'initialize' ? undefined : negotiatedVersion);
  if (version) headers['mcp-protocol-version'] = headerValue(String(version));
  if (modern && message.method) {
    headers['mcp-method'] = headerValue(String(message.method));
    const name = message.params.name ?? message.params.uri;
    if (name) headers['mcp-name'] = headerValue(String(name));
  }
  return headers;
}

/** Messages d'une réponse JSON, ou d'un flux d'événements au fil de l'eau. */
async function* readMessages(response) {
  if (!response.headers['content-type']?.startsWith('text/event-stream')) {
    const text = await readText(response);
    if (text) yield JSON.parse(text);
    return;
  }
  response.setEncoding('utf8');
  let data = [];
  let rest = '';
  for await (const chunk of response) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    for (const raw of lines) {
      const line = raw.replace(/\r$/, '');
      if (line.startsWith('data:')) {
        data.push(line.slice(5));
      } else if (!line && data.length) {
        const text = data.join('\n');
        data = [];
        if (text.trim()) yield JSON.parse(text);
      }
    }
  }
}

async function relay(message, isRequest) {
  if (!KEY || !ENDPOINT_FILE) {
    log('ACTOGRAPH_MCP_KEY or ACTOGRAPH_MCP_ENDPOINT_FILE is missing');
    throw new BridgeError(BAD_KEY);
  }
  const port = readPort();
  const agent = singleConnection();
  try {
    await checkProof(agent, port);
    const response = await post(
      agent,
      port,
      '/mcp',
      { ...protocolHeaders(message), authorization: `Bearer ${KEY}` },
      JSON.stringify(message),
    );
    const status = response.statusCode;
    if (status === 401) throw new BridgeError(BAD_KEY);
    let answered = false;
    try {
      for await (const reply of readMessages(response)) {
        if (reply?.jsonrpc !== '2.0') continue;
        if (!reply.method) {
          // Une erreur d'enveloppe revient sans identifiant : le client
          // attendrait sans fin une réponse qu'il ne peut pas rattacher.
          if (reply.error && reply.id == null) reply.id = message.id;
          answered = true;
        }
        if (message.method === 'initialize' && reply.result) {
          negotiatedVersion = reply.result.protocolVersion;
        }
        if (isRequest) send(reply);
      }
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new BridgeError(`${UNREADABLE}${status}).`);
      }
      throw error;
    }
    if (isRequest && !answered) {
      throw new BridgeError(`${UNREADABLE}${status}).`);
    }
  } finally {
    agent.destroy();
  }
}

async function handle(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    message = null;
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    log('ignored a line that is not a JSON-RPC message');
    return;
  }
  const isRequest = message.id !== undefined && message.method !== undefined;
  try {
    await relay(message, isRequest);
  } catch (error) {
    const known = error instanceof BridgeError;
    if (!known) log(`request failed: ${error.code || error.name}`);
    if (!isRequest) return;
    send({
      jsonrpc: '2.0',
      id: message.id,
      error: { code: -32000, message: known ? error.message : INTERRUPTED },
    });
  }
}

// Pas de `readline` : il coupe aussi aux séparateurs U+2028 et U+2029, permis
// tels quels dans du JSON et fréquents dans un texte collé.
let pending = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  const lines = (pending + chunk).split('\n');
  pending = lines.pop();
  for (const line of lines) if (line.trim()) void handle(line);
});
// Le client a fermé son côté : plus personne ne lira les réponses.
process.stdout.on('error', () => process.exit(0));
