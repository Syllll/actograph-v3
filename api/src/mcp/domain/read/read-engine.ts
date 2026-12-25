import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { isWebMode } from 'config/mode';
import { join } from 'node:path';
import type { McpContext } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import { parseChronicleId } from '../../contracts/ids';
import { McpDb } from '../../db/mcp-db';
import { OwnedChronicles } from '../owned-chronicles';
import { HeavyQueue } from '../render/heavy-queue';
import { findThreadFolder, Thread, ThreadErrors } from '../render/thread';
import { countRowsOf, loadView } from './chronicle-view';
import {
  CALCULATIONS_PER_ACCOUNT,
  MAX_WAITING_CALCULATIONS,
  READ_LIMITS,
} from './limits';
import { ReadTask, ResultOf, runReadTask } from './read-task';
import { breathe, readingChunks } from './readings-store';
import {
  ReadJob,
  ReadMessage,
  ReadReply,
  READ_WORKER_FILE,
} from './worker/protocol';

export interface ReadPlan {
  /** Lignes au-delà desquelles le calcul part dans un fil. */
  inlineRows: number;
  /** Refuse, à partir des seuls nombres de lignes. */
  assertSize?(rows: number[]): void;
}

/**
 * Exécute un calcul sur des chroniques entières sans bloquer l'API : sur place
 * si elles sont petites, sinon dans un fil, un travail lourd à la fois.
 */
@Injectable()
export class ReadEngine implements OnModuleDestroy {
  private active?: Thread;
  private closed = false;

  /** Sans fichier du fil (API lancée depuis ses sources) : tout sur place. */
  findFolder = () => findThreadFolder(READ_WORKER_FILE, { fromSources: false });

  constructor(
    readonly db: McpDb,
    readonly chronicles: OwnedChronicles,
    private readonly queue: HeavyQueue,
  ) {}

  /** `work` reçoit de quoi calculer une chronique à la fois. */
  async run<T extends ReadTask, R>(
    ctx: McpContext,
    ids: readonly string[],
    task: T,
    { inlineRows, assertSize }: ReadPlan,
    work: (compute: (id: string) => Promise<ResultOf<T>>) => Promise<R>,
  ): Promise<R> {
    const counts = await countRowsOf(ctx, this, ids);
    const rows = counts.map((count) => count.rows);
    assertSize?.(rows);
    const folder = this.findFolder();
    if (!folder || rows.reduce((sum, n) => sum + n, 0) <= inlineRows) {
      return work(async (id) => {
        const view = await loadView(ctx, this, id);
        await breathe();
        return runReadTask(task, view);
      });
    }
    return this.queue.run(
      {
        kind: 'calculation',
        userId: ctx.userId,
        perAccount: CALCULATIONS_PER_ACCOUNT,
        maxWaiting: MAX_WAITING_CALCULATIONS,
        busy,
      },
      async () => {
        if (this.closed) throw errors.unavailable('closing');
        const job: ReadJob = { door: ctx.door, task };
        const thread = await Thread.start(
          join(folder, READ_WORKER_FILE),
          job,
          READ_LIMITS[ctx.door],
          errors,
          // Seule variable lue par le code partagé : bureau ou web.
          isWebMode() ? {} : { DEV_ELECTRON: 'true' },
        );
        this.active = thread;
        try {
          return await work((id) => this.compute<T>(ctx, thread, id));
        } finally {
          this.active = undefined;
          await thread.close();
        }
      },
    );
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    await this.active?.close();
  }

  private async compute<T extends ReadTask>(
    ctx: McpContext,
    thread: Thread,
    publicId: string,
  ): Promise<ResultOf<T>> {
    const post = (message: ReadMessage) => thread.post(message);
    const id = parseChronicleId(ctx.door, publicId);
    await this.db.read(async (manager) => {
      const chronicle = await this.chronicles.load(manager, ctx.userId, id);
      post({ type: 'chronicle', chronicle });
      for await (const readings of readingChunks(manager, chronicle)) {
        post({ type: 'readings', readings });
      }
    });
    post({ type: 'end' });
    const reply = await thread.next<ReadReply>();
    if (reply.ok) return reply.result as ResultOf<T>;
    if ('error' in reply) {
      const { code, message, details } = reply.error;
      throw new McpToolError(code, message, details);
    }
    if (reply.errorName === 'RangeError') throw errors.tooHeavy('RangeError');
    console.error(`MCP calculation failed: ${reply.errorName}`);
    throw new Error('MCP calculation failed');
  }
}

const errors: ThreadErrors = {
  tooHeavy(cause) {
    console.error(`MCP calculation stopped: ${cause}`);
    return new McpToolError(
      'CALCULATION_TOO_HEAVY',
      'This calculation takes too much time or memory and was stopped. Nothing was changed. Ask for a shorter period with "from" and "to", for fewer chronicles, or for kind "category" instead of "conditional".',
    );
  },
  unavailable(cause) {
    const reason =
      cause instanceof Error
        ? (cause as NodeJS.ErrnoException).code ?? cause.name
        : cause;
    console.error(`MCP calculation unavailable: ${reason}`);
    return new McpToolError(
      'CALCULATION_UNAVAILABLE',
      'ActoGraph could not run this calculation on a chronicle this long. Nothing was changed. Retry once; get_readings still works, and the user can see the statistics in ActoGraph.',
    );
  },
};

const busy = () =>
  new McpToolError(
    'CALCULATION_BUSY',
    'ActoGraph is already busy with other long calculations. Nothing is wrong with your arguments: wait for the answers you asked for, then retry in about 15 seconds. Compute long chronicles one at a time.',
  );
