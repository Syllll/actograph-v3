import { Injectable } from '@nestjs/common';
import { Resolver } from 'node:dns/promises';
import { Agent, request } from 'node:https';
import { isIP } from 'node:net';
import type { TLSSocket } from 'node:tls';
import { isPublicAddress } from './addresses';

export const MAX_DOCUMENT = 5 * 1024;
export const FETCH_TIMEOUT = 3000;

/** Lit le document d'identité d'une application. Remplacé dans les tests. */
export abstract class MetadataFetcher {
  /** Lève une erreur pour tout ce qui n'est pas un petit document JSON. */
  abstract fetch(url: string): Promise<unknown>;
}

/** Ce que les tests remplacent pour viser un serveur local. */
export interface FetcherNetwork {
  resolve(hostname: string): Promise<string[]>;
  isAllowed(address: string): boolean;
  port: number;
  ca?: string;
  timeout: number;
}

const REAL_NETWORK: FetcherNetwork = {
  /**
   * Interroge le DNS directement : ni `/etc/hosts`, ni le petit groupe de fils
   * d'exécution de `dns.lookup`, qu'un domaine lent bloquerait pour toute l'API.
   */
  async resolve(hostname) {
    const resolver = new Resolver({ timeout: FETCH_TIMEOUT, tries: 1 });
    const answers = await Promise.all([
      resolver.resolve4(hostname).catch(() => []),
      resolver.resolve6(hostname).catch(() => []),
    ]);
    return answers.flat();
  },
  isAllowed: isPublicAddress,
  port: 443,
  timeout: FETCH_TIMEOUT,
};

/**
 * `client_id` qui peut être lu comme une adresse de document : HTTPS, port
 * habituel, nom de domaine, chemin, et une seule écriture possible.
 */
export function isMetadataUrl(clientId: string): boolean {
  if (clientId.length > 512 || !clientId.startsWith('https://')) return false;
  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    return false;
  }
  return (
    url.href === clientId &&
    !url.username &&
    !url.password &&
    !url.port &&
    !clientId.includes('#') &&
    url.pathname !== '/' &&
    url.hostname.includes('.') &&
    !url.hostname.startsWith('[') &&
    !isIP(url.hostname)
  );
}

/**
 * Lecture durcie : l'adresse vient d'un inconnu, qui cherche peut-être à faire
 * parler l'API avec son réseau interne. Le nom est résolu une seule fois et la
 * connexion part vers l'adresse contrôlée, pas vers le nom : une réponse DNS
 * qui change entre-temps est sans effet.
 */
@Injectable()
export class HttpsMetadataFetcher extends MetadataFetcher {
  protected readonly network: FetcherNetwork = REAL_NETWORK;

  async fetch(url: string): Promise<unknown> {
    if (!isMetadataUrl(url)) throw refused('address');
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), this.network.timeout);
    try {
      // La limite couvre tout : DNS, connexion et lecture.
      return await Promise.race([
        this.read(new URL(url), abort.signal),
        new Promise<never>((_, reject) =>
          abort.signal.addEventListener('abort', () =>
            reject(refused('timeout')),
          ),
        ),
      ]);
    } finally {
      clearTimeout(timer);
      abort.abort();
    }
  }

  private async read(url: URL, signal: AbortSignal): Promise<unknown> {
    const { network } = this;
    const addresses = await network.resolve(url.hostname);
    if (!addresses.length) throw refused('dns');
    // Une seule adresse interne suffit à écarter le domaine entier.
    if (!addresses.every((address) => network.isAllowed(address))) {
      throw refused('address');
    }
    if (signal.aborted) throw refused('timeout');
    const [address] = addresses;
    const text = await new Promise<string>((resolve, reject) => {
      const req = request(
        {
          // Le nom sert au certificat et à l'en-tête `Host`, jamais au DNS.
          hostname: url.hostname,
          port: network.port,
          path: url.pathname + url.search,
          method: 'GET',
          headers: {
            accept: 'application/json',
            'accept-encoding': 'identity',
          },
          agent: new Agent({ keepAlive: false, maxCachedSessions: 0 }),
          lookup: (_hostname, options, callback) => {
            const family = isIP(address);
            const all = (options as { all?: boolean }).all;
            if (all) {
              (callback as (e: null, a: object[]) => void)(null, [
                { address, family },
              ]);
            } else {
              callback(null, address, family);
            }
          },
          ca: network.ca,
          rejectUnauthorized: true,
          maxHeaderSize: 8 * 1024,
          signal,
        },
        (res) => {
          const fail = (reason: string) => {
            req.destroy();
            reject(refused(reason));
          };
          const socket = res.socket as TLSSocket;
          if (!network.isAllowed(socket.remoteAddress ?? '')) {
            return fail('address');
          }
          // Une redirection est une réponse comme une autre : refusée.
          if (res.statusCode !== 200) return fail('status');
          if (
            !/^application\/([\w.-]+\+)?json\s*(;|$)/i.test(
              res.headers['content-type'] ?? '',
            )
          ) {
            return fail('type');
          }
          if (res.headers['content-encoding']) return fail('encoding');
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_DOCUMENT) fail('size');
            else chunks.push(chunk);
          });
          res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          res.on('error', () => reject(refused('connection')));
          res.on('close', () => reject(refused('connection')));
        },
      );
      // Avant l'envoi de la demande : l'adresse atteinte est bien la bonne.
      req.on('socket', (socket) =>
        socket.once('connect', () => {
          if (!network.isAllowed(socket.remoteAddress ?? '')) {
            req.destroy();
            reject(refused('address'));
          }
        }),
      );
      req.on('error', () => reject(refused('connection')));
      req.end();
    });
    try {
      return JSON.parse(text);
    } catch {
      throw refused('json');
    }
  }
}

/** Le motif reste ici : le dire au demandeur lui décrirait notre réseau. */
const refused = (reason: string) =>
  new Error(`Client metadata document refused: ${reason}`);
