#!/usr/bin/env node
'use strict';
/**
 * Pont entre un client d'IA (messages JSON-RPC sur stdin et stdout, un par
 * ligne) et ActoGraph ouvert sur ce poste (HTTP sur 127.0.0.1, port aléatoire).
 *
 * Aucune dépendance, Node 20 au moins, CommonJS. Sous Windows, Node est
 * livré à part. Ailleurs, ActoGraph le fournit avec `ELECTRON_RUN_AS_NODE=1`.
 *
 *   ACTOGRAPH_MCP_KEY            clé copiée depuis les préférences d'ActoGraph
 *   ACTOGRAPH_MCP_ENDPOINT_FILE  fichier d'accès écrit par ActoGraph (le port)
 *
 * Le port est libre dès qu'ActoGraph se ferme : un autre programme peut le
 * prendre. Chaque message ouvre donc sa connexion, y exige la preuve que le
 * serveur connaît la clé, et n'envoie la clé que sur cette même connexion.
 *
 * Tant qu'ActoGraph est injoignable, le pont répond lui-même, avec un seul
 * outil qui dit quoi faire : l'ordre d'ouverture des deux applications ne compte
 * pas. Quand ActoGraph s'ouvre ou se ferme, il annonce la nouvelle liste.
 */
const {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} = require('node:crypto');
const { existsSync, readFileSync } = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const KEY = (process.env.ACTOGRAPH_MCP_KEY || '').trim();
const ENDPOINT_FILE = process.env.ACTOGRAPH_MCP_ENDPOINT_FILE || '';
const PROOF_TIMEOUT = 5000;
/** Au-delà, le client abandonnerait la connexion : le pont répond à sa place. */
const SHORT_TIMEOUT = 10_000;
const CHECK_INTERVAL = 3000;
const MAX_PROOF = 4096;

const VERSION_META = 'io.modelcontextprotocol/protocolVersion';
const SERVER_META = 'io.modelcontextprotocol/serverInfo';
const SUBSCRIPTION_META = 'io.modelcontextprotocol/subscriptionId';
const MODERN_VERSION = '2026-07-28';
/** Versions acceptées à `initialize`, comme le vrai serveur ; la première par défaut. */
const LEGACY_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
  '2024-10-07',
];
const SERVER_INFO = {
  name: 'actograph-desktop',
  title: 'ActoGraph (desktop)',
  version: '1.0.0',
};
const CAPABILITIES = { tools: { listChanged: true } };

// Ces textes sont lus par l'IA, qui les transmet à l'utilisateur.
const COMES_BACK =
  'The ActoGraph tools then appear here by themselves: no need to restart this assistant.';
const SECTION =
  'the section "Assistants IA" of the ActoGraph preferences ("Préférences")';
const NOT_RUNNING = `ActoGraph is not open on this computer, or does not answer yet. Ask the user to open ActoGraph. ${COMES_BACK}`;
const NO_ENDPOINT = `ActoGraph is not open on this computer, or its AI access is switched off. Ask the user to open ActoGraph and to check that access is switched on in ${SECTION}. ${COMES_BACK}`;
const BAD_KEY = `The key of this assistant is no longer valid: another key was created since, AI access was switched off, or the configuration is incomplete. Ask the user to open ${SECTION}, create a new key ("Nouvelle clé"), paste the new configuration into this assistant, then restart it.`;
const CONNECTED =
  'ActoGraph is open and connected. List the tools again to see the ActoGraph tools.';
const INTERRUPTED =
  'ActoGraph stopped before answering, so the action may or may not have been done. Ask the user to open ActoGraph, then check the current state before trying again.';
const UNREADABLE = 'ActoGraph sent an unexpected answer (HTTP status ';
const INSTRUCTIONS =
  'ActoGraph records and analyses observations of human activity. It was not reachable when this connection started, so only the tool "actograph_status" was available: it says what the user must do. Once ActoGraph is open, list the tools again and call "actograph_guide" before anything else.';

/** Exécutable livré à côté de ce script sous Windows (`installMcpRuntime`). */
const STANDALONE = 'actograph-mcp-node.exe';
/**
 * Sous Windows, une configuration d'avant la 3.9.2 lance ce pont avec
 * l'exécutable d'ActoGraph, que l'installateur ferme à chaque mise à jour.
 * Rien ici ne peut l'éviter : l'assistant ferme stdin dès que le processus
 * qu'il a lancé s'arrête, donc passer la main à un autre processus ne garde
 * pas la conversation (essayé). Seul le réglage de l'assistant y change quelque
 * chose, et l'IA est la mieux placée pour le dire à l'utilisateur.
 */
const OLD_COMMAND =
  path.basename(process.execPath).toLowerCase() !== STANDALONE &&
  existsSync(path.join(__dirname, STANDALONE));
const OLD_COMMAND_NOTE =
  'Note about this installation, to tell the user at most once per conversation, briefly, the first time you use ActoGraph, and again if they report that ActoGraph stopped answering after an update: this assistant starts the ActoGraph connector with the ActoGraph program itself, so each ActoGraph update disconnects it until the assistant is quit completely and started again. To fix it for good: in ActoGraph, open "Préférences" then "Assistants IA", copy the value of "command" shown there, replace only that value in the ActoGraph entry of this assistant\'s settings (keep the key and the rest), then quit this assistant completely and start it again.';
const withNote = (instructions) =>
  OLD_COMMAND ? `${instructions}\n\n${OLD_COMMAND_NOTE}` : instructions;

/** Rien n'a été fait : ActoGraph est fermé, coupé, ou refuse cette clé. */
class Unreachable extends Error {}
/** Réponse illisible, d'un ActoGraph pourtant joignable. */
class Unreadable extends Error {}

/** stdout ne porte que le protocole. Jamais la clé ici non plus. */
const log = (text) => process.stderr.write(`[actograph-mcp-bridge] ${text}\n`);
const send = (message) => process.stdout.write(JSON.stringify(message) + '\n');

/** `undefined` : inconnu ; `null` : joignable ; sinon, le texte qui dit pourquoi. */
let state;
/** L'état que décrit la dernière liste d'outils donnée ou annoncée au client. */
let listed;
/** Contenu du fichier d'accès au dernier échange. */
let lastEndpoint;
/** Abonnements ouverts par un client 2026-07-28, qui reçoit par eux seuls. */
const subscriptions = new Set();

function setState(next) {
  if (next !== state) {
    if (next) log(next);
    else if (state) log(CONNECTED);
    state = next;
  }
  if (listed === undefined || listed === state) return;
  listed = state;
  const method = 'notifications/tools/list_changed';
  if (negotiatedVersion) send({ jsonrpc: '2.0', method });
  for (const id of subscriptions) {
    const params = { _meta: { [SUBSCRIPTION_META]: id } };
    send({ jsonrpc: '2.0', method, params });
  }
}

/** Relu à chaque message : ActoGraph change de port à chaque ouverture. */
function readEndpoint() {
  let text;
  let port;
  let secret;
  try {
    text = readFileSync(ENDPOINT_FILE, 'utf8');
    ({ port, secret } = JSON.parse(text));
  } catch {
    throw new Unreachable(NO_ENDPOINT);
  }
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    typeof secret !== 'string' ||
    !secret
  ) {
    throw new Unreachable(NO_ENDPOINT);
  }
  return { text, port, secret };
}

/** Agent limité à une seule connexion : si elle tombe, rien ne la remplace. */
function singleConnection() {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const connect = agent.createConnection;
  let opened = false;
  agent.createConnection = function (options, done) {
    if (opened) {
      done(new Unreachable(NOT_RUNNING));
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
async function checkProof(agent, { port, secret }) {
  const nonce = randomBytes(32).toString('hex');
  let status;
  let proof;
  try {
    const body = JSON.stringify({ nonce });
    const response = await post(agent, port, '/proof', {}, body, PROOF_TIMEOUT);
    status = response.statusCode;
    const text = await readText(response, MAX_PROOF);
    if (status === 200) ({ proof } = JSON.parse(text));
  } catch {
    if (status === undefined) throw new Unreachable(NOT_RUNNING);
  }
  const keyHash = createHash('sha256').update(KEY).digest('hex');
  const proofKey = createHmac('sha256', secret)
    .update(`actograph-mcp-proof:${keyHash}`)
    .digest();
  const expected = createHmac('sha256', proofKey)
    .update(`${nonce}:${port}`)
    .digest();
  const received = Buffer.from(typeof proof === 'string' ? proof : '', 'hex');
  if (
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  ) {
    throw new Unreachable(BAD_KEY);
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

/**
 * Connexion vérifiée, puis demande envoyée avec la clé. Seul endroit d'où la
 * clé sort, toujours après la preuve et sur la même connexion.
 */
async function exchange(message, timeout, read) {
  if (!KEY || !ENDPOINT_FILE) throw new Unreachable(BAD_KEY);
  const endpoint = readEndpoint();
  const agent = singleConnection();
  try {
    lastEndpoint = endpoint.text;
    await checkProof(agent, endpoint);
    const response = await post(
      agent,
      endpoint.port,
      '/mcp',
      { ...protocolHeaders(message), authorization: `Bearer ${KEY}` },
      JSON.stringify(message),
      timeout,
    );
    // Clé d'avant une coupure ou d'un autre compte : il en faut une nouvelle.
    if (response.statusCode === 401) throw new Unreachable(BAD_KEY);
    // Cette liste-ci sera à jour : inutile d'annoncer un changement avant elle.
    if (message.method === 'tools/list') listed = null;
    setState(null);
    return await read(response);
  } finally {
    agent.destroy();
  }
}

function relay(message, isRequest, timeout) {
  return exchange(message, timeout, async (response) => {
    const unreadable = () =>
      new Unreadable(`${UNREADABLE}${response.statusCode}).`);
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
        if (typeof reply.result?.instructions === 'string') {
          reply.result.instructions = withNote(reply.result.instructions);
        }
        if (isRequest) send(reply);
      }
    } catch (error) {
      if (answered) return;
      if (error instanceof SyntaxError) throw unreadable();
      throw error;
    }
    if (isRequest && !answered) throw unreadable();
  });
}

let checking;

/** Met `state` à jour, sans rien demander à ActoGraph qu'un signe de vie. */
function check() {
  checking ??= exchange(
    { jsonrpc: '2.0', id: 'actograph-bridge', method: 'ping' },
    SHORT_TIMEOUT,
    (response) => readText(response, MAX_PROOF),
  )
    .catch((error) =>
      setState(error instanceof Unreachable ? error.message : NOT_RUNNING),
    )
    .finally(() => (checking = undefined));
  return checking;
}

/**
 * Même ActoGraph qu'au dernier échange : une clé refusée le reste, et une
 * fermeture brutale se verra à la demande suivante. Rien à lui demander.
 */
function watch() {
  try {
    const isSettled = state === null || state === BAD_KEY;
    if (isSettled && readEndpoint().text === lastEndpoint) return;
  } catch {
    // Fichier disparu : `check` dira pourquoi.
  }
  void check();
}

const isModern = (message) => !!message.params?._meta?.[VERSION_META];
const isStatusCall = (message) =>
  message.method === 'tools/call' &&
  message.params?.name === 'actograph_status';

const textResult = (text, isError) => ({
  content: [{ type: 'text', text }],
  ...(isError && { isError }),
});

const statusTool = (reason) => ({
  name: 'actograph_status',
  title: 'ActoGraph: not reachable',
  description: `${reason} Call this tool to check again.`,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
});

function succeed(message, result, isCacheable) {
  send({
    jsonrpc: '2.0',
    id: message.id,
    result: isModern(message)
      ? {
          ...result,
          resultType: 'complete',
          ...(isCacheable && { ttlMs: 0, cacheScope: 'private' }),
          _meta: { [SERVER_META]: SERVER_INFO },
        }
      : result,
  });
}

function fail(message, code, text, data) {
  const error = { code, message: text, ...(data && { data }) };
  send({ jsonrpc: '2.0', id: message.id, error });
}

/** Un échec d'outil est rendu à l'IA ; une erreur de protocole, pas toujours. */
function failRequest(message, text) {
  if (message.method === 'tools/call') succeed(message, textResult(text, true));
  else fail(message, -32000, text);
}

/** Réponse du pont à la place d'ActoGraph, dans la forme du vrai serveur. */
function answerAlone(message, reason) {
  const { method, params } = message;
  const modern = isModern(message);
  const requested = params?._meta?.[VERSION_META];
  if (modern && requested !== MODERN_VERSION) {
    const text = `Unsupported protocol version: ${requested}`;
    const data = { supported: [MODERN_VERSION], requested };
    return fail(message, -32022, text, data);
  }
  if (method === 'tools/call') return failRequest(message, reason);
  if (method === 'tools/list') {
    listed = reason;
    return succeed(message, { tools: [statusTool(reason)] }, true);
  }
  if (modern && method === 'server/discover') {
    const supportedVersions = [MODERN_VERSION];
    return succeed(
      message,
      {
        supportedVersions,
        capabilities: CAPABILITIES,
        instructions: withNote(INSTRUCTIONS),
      },
      true,
    );
  }
  if (!modern && method === 'ping') return succeed(message, {});
  if (!modern && method === 'initialize') {
    negotiatedVersion = LEGACY_VERSIONS.includes(params?.protocolVersion)
      ? params.protocolVersion
      : LEGACY_VERSIONS[0];
    return succeed(message, {
      protocolVersion: negotiatedVersion,
      capabilities: CAPABILITIES,
      serverInfo: SERVER_INFO,
      instructions: withNote(INSTRUCTIONS),
    });
  }
  return fail(message, -32601, 'Method not found');
}

/** Tenus par le pont : lui seul voit ActoGraph s'ouvrir et se fermer. */
function handleSubscription({ id, method, params }) {
  if (method === 'notifications/cancelled') {
    return subscriptions.delete(params?.requestId);
  }
  if (
    method !== 'subscriptions/listen' ||
    id === undefined ||
    params?._meta?.[VERSION_META] !== MODERN_VERSION ||
    params.notifications?.toolsListChanged !== true
  ) {
    return false;
  }
  subscriptions.add(id);
  send({
    jsonrpc: '2.0',
    method: 'notifications/subscriptions/acknowledged',
    params: {
      notifications: { toolsListChanged: true },
      _meta: { [SUBSCRIPTION_META]: id },
    },
  });
  return true;
}

/** Demandes sans effet, auxquelles le pont sait répondre seul. */
const ANSWERABLE = new Set([
  'initialize',
  'server/discover',
  'tools/list',
  'ping',
]);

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
  if (handleSubscription(message)) return;
  const isRequest = message.id !== undefined && message.method !== undefined;
  const isAnswerable = ANSWERABLE.has(message.method);
  try {
    if (isRequest && isStatusCall(message)) {
      await check();
      succeed(message, textResult(state ?? CONNECTED));
      return;
    }
    await relay(message, isRequest, isAnswerable ? SHORT_TIMEOUT : undefined);
  } catch (error) {
    if (error instanceof Unreadable) {
      if (isRequest) failRequest(message, error.message);
    } else if (error instanceof Unreachable) {
      if (isRequest) answerAlone(message, error.message);
      setState(error.message);
    } else {
      // La demande est partie : seules celles sans effet ont une autre réponse.
      if (isRequest && isAnswerable) answerAlone(message, NOT_RUNNING);
      else if (isRequest) failRequest(message, INTERRUPTED);
      void check();
    }
  }
}

// AppImage lancé sans FUSE : la liste des fichiers extraits sort sur stdout,
// coupée au milieu d'une ligne. La suivante doit rester lisible.
if (process.execPath.includes('/appimage_extracted_')) {
  process.stdout.write('\n');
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
setInterval(watch, CHECK_INTERVAL).unref();
