import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Worker } from 'node:worker_threads';
import { McpToolError } from '../../contracts/errors';
import type { RenderLimits } from './limits';
import {
  RENDER_FILES,
  RenderJob,
  RenderReply,
  RenderResult,
} from './worker/protocol';

const FOLDER = 'mcp-render';
const MEMORY_CHECK_MS = 50;
const MB = 1024 * 1024;

/**
 * Dossier produit par `scripts/build-render.js` : à côté de `api.bundle.js` sur
 * le bureau, dans `dist/` sur le serveur web et en développement.
 */
export function findRenderFolder(): string | null {
  const folders =
    basename(__dirname) === 'render'
      ? [
          join(__dirname, '../../../..', FOLDER),
          join(__dirname, '../../../../dist', FOLDER),
        ]
      : [join(__dirname, FOLDER)];
  return (
    folders.find((folder) => existsSync(join(folder, RENDER_FILES.worker))) ??
    null
  );
}

/**
 * Un fil neuf par rendu : l'API ne charge jamais le moteur, et toute la
 * mémoire du rendu, wasm compris, est rendue à la fin.
 */
@Injectable()
export class RenderWorkerHost implements OnModuleDestroy {
  private active?: Worker;
  private closed = false;

  findFolder = findRenderFolder;

  async render(
    job: RenderJob,
    { timeoutMs, maxHeapMb, maxGrowthMb }: RenderLimits,
  ): Promise<RenderResult> {
    if (this.closed) throw unavailable('closing');
    const folder = this.findFolder();
    if (!folder) throw unavailable('missing files');
    let worker: Worker;
    try {
      const { Worker: Thread } = await import('node:worker_threads');
      worker = new Thread(join(folder, RENDER_FILES.worker), {
        workerData: job,
        resourceLimits: { maxOldGenerationSizeMb: maxHeapMb },
        // Le fil n'a pas à connaître les secrets du serveur.
        env: {},
        execArgv: [],
      });
    } catch (error) {
      throw unavailable(error);
    }
    this.active = worker;
    let timer: NodeJS.Timeout | undefined;
    let watch: NodeJS.Timeout | undefined;
    const maxRss = process.memoryUsage.rss() + maxGrowthMb * MB;
    try {
      const reply = await new Promise<RenderReply>((resolve, reject) => {
        timer = setTimeout(() => reject(tooHeavy('time')), timeoutMs);
        // `resourceLimits` ignore la mémoire du wasm, et cède devant un
        // `--max-old-space-size` donné au processus.
        watch = setInterval(() => {
          if (process.memoryUsage.rss() > maxRss) reject(tooHeavy('memory'));
        }, MEMORY_CHECK_MS);
        worker.once('message', resolve);
        worker.once('error', (error: NodeJS.ErrnoException) =>
          reject(
            error?.code === 'ERR_WORKER_OUT_OF_MEMORY'
              ? tooHeavy('memory')
              : unavailable(error),
          ),
        );
        worker.once('exit', () => reject(unavailable('stopped')));
      });
      if (reply.ok) return reply.result;
      if (reply.stage === 'load') throw unavailable(reply.errorName);
      // RangeError : pile ou texte trop grand ; RuntimeError : wasm à court.
      if (/^(RangeError|RuntimeError)$/.test(reply.errorName)) {
        throw tooHeavy(reply.errorName);
      }
      console.error(`MCP graph rendering failed: ${reply.errorName}`);
      throw new McpToolError(
        'RENDER_FAILED',
        'ActoGraph could not draw this chronicle. Its data was not changed. Tell the user to open the graph in ActoGraph; get_readings and get_statistics still work.',
      );
    } finally {
      clearTimeout(timer);
      clearInterval(watch);
      this.active = undefined;
      // L'arrêt demandé ici n'est plus une panne.
      worker.removeAllListeners();
      worker.on('error', () => undefined);
      // Attendu : le rendu suivant ne commence qu'une fois la mémoire rendue.
      await worker.terminate();
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    await this.active?.terminate();
  }
}

function tooHeavy(cause: string): McpToolError {
  console.error(`MCP graph rendering stopped: ${cause}`);
  return new McpToolError(
    'RENDER_TOO_HEAVY',
    'This graph takes too much time or memory to draw and was stopped. Nothing was changed. Ask for a shorter period with "from" and "to", or a smaller size.',
  );
}

function unavailable(cause: unknown): McpToolError {
  const reason =
    cause instanceof Error
      ? (cause as NodeJS.ErrnoException).code ?? cause.name
      : cause;
  console.error(`MCP graph rendering unavailable: ${reason}`);
  return new McpToolError(
    'RENDER_UNAVAILABLE',
    'Drawing graphs is unavailable in this ActoGraph installation. All the other tools work: use get_readings and get_statistics, and tell the user to open the graph in ActoGraph.',
  );
}
