import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Worker } from 'node:worker_threads';

const FOLDER = 'mcp-render';
const MEMORY_CHECK_MS = 50;
const MB = 1024 * 1024;

export interface ThreadLimits {
  /** Du lancement du fil à sa dernière réponse. */
  timeoutMs: number;
  /** Mémoire JavaScript du fil. */
  maxHeapMb: number;
  /** Mémoire que le processus entier peut prendre en plus. */
  maxGrowthMb: number;
}

/** Erreurs à rendre à l'IA ; `cause` ne cite aucune donnée. */
export interface ThreadErrors {
  tooHeavy(cause: string): Error;
  unavailable(cause: unknown): Error;
}

/**
 * Fichier d'un fil, dans le dossier produit par `scripts/build-render.js` : à
 * côté de `api.bundle.js` sur le bureau, dans `dist/` sur le serveur web.
 * `fromSources` : accepte aussi celui de `dist/` quand l'API tourne depuis ses
 * sources, au risque qu'il date de la construction précédente.
 */
export function findThreadFolder(
  file: string,
  { fromSources }: { fromSources: boolean },
): string | null {
  const folders =
    basename(__dirname) === 'render'
      ? [
          join(__dirname, '../../../..', FOLDER),
          ...(fromSources ? [join(__dirname, '../../../../dist', FOLDER)] : []),
        ]
      : [join(__dirname, FOLDER)];
  return folders.find((folder) => existsSync(join(folder, file))) ?? null;
}

/**
 * Un fil neuf par travail, surveillé en temps et en mémoire : l'API reste
 * disponible, et toute la mémoire est rendue à la fermeture.
 */
export class Thread {
  private readonly replies: unknown[] = [];
  private waiting?: {
    resolve(reply: unknown): void;
    reject(error: Error): void;
  };
  private failure?: Error;
  private readonly timer: NodeJS.Timeout;
  private readonly watch: NodeJS.Timeout;

  private constructor(
    private readonly worker: Worker,
    { timeoutMs, maxGrowthMb }: ThreadLimits,
    errors: ThreadErrors,
  ) {
    this.timer = setTimeout(
      () => this.fail(errors.tooHeavy('time')),
      timeoutMs,
    );
    // `resourceLimits` ignore la mémoire du wasm, et cède devant un
    // `--max-old-space-size` donné au processus.
    const maxRss = process.memoryUsage.rss() + maxGrowthMb * MB;
    this.watch = setInterval(() => {
      if (process.memoryUsage.rss() > maxRss) {
        this.fail(errors.tooHeavy('memory'));
      }
    }, MEMORY_CHECK_MS);
    worker.on('message', (reply) => {
      if (!this.waiting) this.replies.push(reply);
      else this.waiting.resolve(reply);
      this.waiting = undefined;
    });
    worker.on('error', (error: NodeJS.ErrnoException) =>
      this.fail(
        error?.code === 'ERR_WORKER_OUT_OF_MEMORY'
          ? errors.tooHeavy('memory')
          : errors.unavailable(error),
      ),
    );
    worker.on('exit', () => this.fail(errors.unavailable('stopped')));
  }

  static async start(
    path: string,
    workerData: unknown,
    limits: ThreadLimits,
    errors: ThreadErrors,
    // Le fil n'a pas à connaître les secrets du serveur.
    env: Record<string, string> = {},
  ): Promise<Thread> {
    try {
      const { Worker: Constructor } = await import('node:worker_threads');
      const worker = new Constructor(path, {
        workerData,
        resourceLimits: { maxOldGenerationSizeMb: limits.maxHeapMb },
        env,
        execArgv: [],
      });
      return new Thread(worker, limits, errors);
    } catch (error) {
      throw errors.unavailable(error);
    }
  }

  post(message: unknown): void {
    this.worker.postMessage(message);
  }

  /** Prochaine réponse du fil. Une seule attente à la fois. */
  next<T>(): Promise<T> {
    if (this.replies.length) return Promise.resolve(this.replies.shift() as T);
    if (this.failure) return Promise.reject(this.failure);
    return new Promise<T>((resolve, reject) => {
      this.waiting = { resolve: resolve as (reply: unknown) => void, reject };
    });
  }

  /** Attendu : le travail suivant ne commence qu'une fois la mémoire rendue. */
  async close(): Promise<void> {
    clearTimeout(this.timer);
    clearInterval(this.watch);
    // L'arrêt demandé ici n'est plus une panne.
    this.worker.removeAllListeners();
    this.worker.on('error', () => undefined);
    await this.worker.terminate();
  }

  private fail(error: Error): void {
    if (this.failure) return;
    this.failure = error;
    this.waiting?.reject(error);
    this.waiting = undefined;
  }
}
