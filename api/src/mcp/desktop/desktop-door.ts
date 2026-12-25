import {
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import {
  createServer,
  IncomingMessage,
  OutgoingHttpHeaders,
  Server,
  ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { McpContext } from '../contracts/context';
import { McpDb } from '../db/mcp-db';
import { McpDesktopKey } from '../db/entities/mcp-desktop-key.entity';
import { McpSettings } from '../db/entities/mcp-settings.entity';
import { McpServerFactory } from '../server/mcp-server';
import { McpEntitlement } from '../settings/entitlement';
import { carriesKey, hashKey, proofOf } from './desktop-keys';
import { removeEndpointFile, writeEndpointFile } from './endpoint-file';
import { findLocalUserId } from './local-user';

const MAX_BODY = 8 * 1024 * 1024;
/** `/proof` répond sans clé : il n'accepte que de quoi porter un défi. */
const MAX_PROOF_BODY = 4096;
const REFUSAL_DELAY = 250;
const START_DELAY = 1000;
/** Sous la seconde : le superviseur tue l'API au bout de 5 s en tout. */
const STOP_TIMEOUT = 900;
const LAST_USED_PRECISION = 60_000;

export interface DesktopDoorState {
  listening: boolean;
  port?: number;
  error?: 'listen-failed' | 'endpoint-file-failed' | 'internal';
}

interface Listener {
  http: Server;
  port: number;
  /** Partagé avec le pont par le fichier d'accès, jamais par la base. */
  secret: string;
  calls: Set<Promise<void>>;
}

const randomHex = () => randomBytes(32).toString('hex');

class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly headers: OutgoingHttpHeaders = {},
  ) {
    super('Refused');
  }
}

/**
 * Porte du bureau : une écoute HTTP locale, distincte de l'API de l'interface,
 * ouverte seulement quand l'utilisateur local a activé la fonction. Rien de ce
 * qui se passe ici ne doit gêner l'application : les échecs sont notés dans
 * `state`, que l'écran de réglages affiche.
 */
@Injectable()
export class DesktopDoor implements OnApplicationBootstrap, OnModuleDestroy {
  private listener?: Listener;
  private current: DesktopDoorState = { listening: false };
  private queue: Promise<void> = Promise.resolve();
  private timer?: NodeJS.Timeout;
  private closed = false;
  /**
   * Empreinte de la clé en cours, tenue en mémoire par `reconcile` (chaque
   * changement de clé passe par `sync`) : écarter un inconnu ne coûte rien à la
   * base, dont l'unique file sert aussi l'application. Sans clé, une valeur au
   * hasard : `/proof` répond pareil, et rien ne peut y correspondre.
   */
  private keyHash = hashKey(randomHex());

  constructor(
    private readonly db: McpDb,
    private readonly entitlement: McpEntitlement,
    private readonly server: McpServerFactory,
  ) {}

  get state(): DesktopDoorState {
    return this.current;
  }

  /**
   * Jamais attendu par Nest : le démarrage de l'API n'en dépend pas. En
   * développement, l'écoute n'est ouverte que par une activation à la main.
   */
  onApplicationBootstrap(): void {
    if (!process.env.PROD && process.env.ACTOGRAPH_MCP_DEV !== '1') return;
    this.timer = setTimeout(() => {
      void this.enqueue(async () => {
        // ActoGraph n'a qu'une instance par dossier : un fichier déjà là vient
        // d'un arrêt brutal, et désigne un port que n'importe qui peut prendre.
        if (!this.listener) removeEndpointFile();
        await this.reconcile();
      });
    }, START_DELAY);
    this.timer.unref();
  }

  /** Premier crochet d'arrêt : la porte se ferme avant l'API et la base. */
  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    clearTimeout(this.timer);
    await this.stop();
  }

  /** Ouvre ou ferme l'écoute selon les réglages en base. Ne lève jamais. */
  sync(): Promise<void> {
    return this.enqueue(() => this.reconcile());
  }

  async stop(): Promise<void> {
    const listener = this.listener;
    if (!listener) return;
    this.listener = undefined;
    this.current = { listening: false };
    listener.http.close();
    listener.http.closeAllConnections();
    try {
      removeEndpointFile();
    } catch (error) {
      this.report('endpoint-file-failed', error);
    }
    // Un appel coupé peut encore écrire : on lui laisse le temps de finir sa
    // transaction avant que la base ne se ferme.
    await Promise.race([
      Promise.all(listener.calls),
      delay(STOP_TIMEOUT, true),
    ]);
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    this.queue = this.queue
      .then(work)
      .catch((error) => this.report('internal', error));
    return this.queue;
  }

  private report(
    code: NonNullable<DesktopDoorState['error']>,
    error: unknown,
  ): void {
    this.current = { ...this.current, error: code };
    logFailure(code, error);
  }

  private async reconcile(): Promise<void> {
    if (this.closed) return;
    const { enabled, key } = await this.db.read(async (manager) => {
      const userId = await findLocalUserId(manager);
      if (!userId) return { enabled: false, key: null };
      const settings = await manager.findOneBy(McpSettings, { userId });
      return {
        enabled: settings?.enabled === true,
        key: await manager.findOneBy(McpDesktopKey, { userId }),
      };
    });
    this.keyHash = key?.hash ?? hashKey(randomHex());
    if (!enabled) await this.stop();
    else await this.start();
  }

  private async start(): Promise<void> {
    if (!this.listener) {
      try {
        const listener = await this.listen();
        // L'arrêt a pu être demandé pendant l'ouverture.
        if (this.closed) {
          listener.http.close();
          return;
        }
        this.listener = listener;
      } catch (error) {
        this.current = { listening: false };
        this.report('listen-failed', error);
        return;
      }
    }
    const { port, secret } = this.listener;
    try {
      await writeEndpointFile(port, secret);
      if (this.closed) removeEndpointFile();
      else this.current = { listening: true, port };
    } catch (error) {
      await this.stop();
      this.report('endpoint-file-failed', error);
    }
  }

  private async listen(): Promise<Listener> {
    const calls = new Set<Promise<void>>();
    const http = createServer((req, res) => {
      const call = this.serve(req, res, listener)
        .catch((error) => this.fail(res, error))
        .finally(() => calls.delete(call));
      calls.add(call);
    });
    const listener: Listener = { http, port: 0, secret: randomHex(), calls };
    await new Promise<void>((resolve, reject) => {
      http.once('error', reject);
      http.listen(0, '127.0.0.1', () => {
        http.off('error', reject);
        resolve();
      });
    });
    // Sans écouteur, une erreur tardive ferait tomber toute l'API.
    http.on('error', (error) => this.report('listen-failed', error));
    listener.port = (http.address() as AddressInfo).port;
    return listener;
  }

  private async serve(
    req: IncomingMessage,
    res: ServerResponse,
    { port, secret }: Listener,
  ): Promise<void> {
    if (!isLocalHost(req.headers.host, port)) throw new Refusal(403);
    if (!isLocalOrigin(req.headers.origin)) throw new Refusal(403);
    if (req.url !== '/mcp' && req.url !== '/proof') throw new Refusal(404);
    if (req.method !== 'POST') throw new Refusal(405, { allow: 'POST' });
    if (Number(req.headers['content-length']) > MAX_BODY) throw tooLarge();

    if (req.url === '/proof') {
      const { nonce } = (await readJson(req, MAX_PROOF_BODY)) as {
        nonce?: unknown;
      };
      if (
        typeof nonce !== 'string' ||
        nonce.length < 16 ||
        nonce.length > 128
      ) {
        throw new Refusal(400);
      }
      send(res, 200, { proof: proofOf(this.keyHash, secret, nonce, port) });
      return;
    }

    const startedAt = Date.now();
    const ctx = await this.authenticate(req.headers.authorization);
    if (!ctx) {
      // Pas de blocage après plusieurs échecs : tous les programmes du poste
      // partagent la même adresse, l'un d'eux pourrait fermer la porte.
      await delay(REFUSAL_DELAY - (Date.now() - startedAt));
      throw new Refusal(401, { 'www-authenticate': 'Bearer' });
    }
    await this.server.handle(req, res, ctx, await readJson(req, MAX_BODY));
  }

  /**
   * La clé d'abord, en mémoire. Pour qui la présente, tout est ensuite relu en
   * base à chaque demande : une coupure vaut dès l'appel suivant.
   */
  private async authenticate(
    authorization: string | undefined,
  ): Promise<McpContext | null> {
    const hash = this.keyHash;
    if (!carriesKey(authorization, hash)) return null;
    const found = await this.db.read(async (manager) => {
      const key = await manager.findOneBy(McpDesktopKey, { hash });
      if (!key) return null;
      const userId = await findLocalUserId(manager);
      if (!userId || key.userId !== userId) return null;
      const settings = await manager.findOneBy(McpSettings, { userId });
      if (settings?.enabled !== true || settings.epoch !== key.epoch) {
        return null;
      }
      const { access } = await this.entitlement.check(manager, userId);
      return access ? { key, userId, access } : null;
    });
    if (!found) return null;
    const { key, userId, access } = found;
    await this.touch(key);
    return {
      userId,
      door: 'desktop',
      clientId: `desktop-key-${key.id}`,
      clientName: 'Assistant IA (bureau)',
      epoch: key.epoch,
      access,
      canElicit: false,
    };
  }

  private async touch({ id, lastUsedAt }: McpDesktopKey): Promise<void> {
    const now = Date.now();
    if (lastUsedAt && now - lastUsedAt < LAST_USED_PRECISION) return;
    try {
      await this.db.write([], (manager) =>
        manager.update(McpDesktopKey, { id }, { lastUsedAt: now }),
      );
    } catch (error) {
      // Simple information d'affichage : elle ne doit pas refuser l'appel.
      logFailure('last use not recorded', error);
    }
  }

  private fail(res: ServerResponse, error: unknown): void {
    if (res.headersSent || res.destroyed) {
      res.destroy();
      return;
    }
    if (error instanceof Refusal) {
      send(res, error.status, { message: 'Refused' }, error.headers);
      return;
    }
    logFailure('request failed', error);
    send(res, 500, { message: 'Internal error' });
  }
}

/** Le message d'une erreur peut porter du SQL ou un chemin : il est tu. */
function logFailure(what: string, error: unknown): void {
  const { code, name } = (error ?? {}) as NodeJS.ErrnoException;
  console.error(`MCP desktop door: ${what} (${code ?? name ?? 'unknown'})`);
}

const tooLarge = () => new Refusal(413, { connection: 'close' });

function send(
  res: ServerResponse,
  status: number,
  body: object,
  headers: OutgoingHttpHeaders = {},
): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

/** Un site qui fait pointer son propre nom vers 127.0.0.1 garde son `Host`. */
function isLocalHost(host: string | undefined, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

/** Absent hors navigateur ; `null` vient d'une page isolée ou d'un fichier. */
function isLocalOrigin(origin: string | undefined): boolean {
  if (origin === undefined) return true;
  try {
    const { protocol, hostname } = new URL(origin);
    return (
      /^https?:$/.test(protocol) &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(hostname)
    );
  } catch {
    return false;
  }
}

async function readJson(req: IncomingMessage, limit: number): Promise<object> {
  const text = await new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) reject(tooLarge());
      else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
    // Connexion coupée en cours d'envoi : sans effet si `end` est passé.
    req.on('close', () => reject(new Refusal(400)));
  });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Refusal(400);
  }
  if (typeof body !== 'object' || body === null) throw new Refusal(400);
  return body;
}

function delay(ms: number, unref = false): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, Math.max(0, ms));
    if (unref) timer.unref();
  });
}
