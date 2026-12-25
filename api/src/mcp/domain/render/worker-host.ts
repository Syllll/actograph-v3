import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { join } from 'node:path';
import { McpToolError } from '../../contracts/errors';
import type { RenderLimits } from './limits';
import { findThreadFolder, Thread } from './thread';
import {
  RENDER_FILES,
  RenderJob,
  RenderReply,
  RenderResult,
} from './worker/protocol';

/** L'API ne charge jamais le moteur du graphe : il vit dans un fil par rendu. */
@Injectable()
export class RenderWorkerHost implements OnModuleDestroy {
  private active?: Thread;
  private closed = false;

  findFolder = () =>
    findThreadFolder(RENDER_FILES.worker, { fromSources: true });

  async render(job: RenderJob, limits: RenderLimits): Promise<RenderResult> {
    if (this.closed) throw unavailable('closing');
    const folder = this.findFolder();
    if (!folder) throw unavailable('missing files');
    const thread = await Thread.start(
      join(folder, RENDER_FILES.worker),
      job,
      limits,
      { tooHeavy, unavailable },
    );
    this.active = thread;
    try {
      const reply = await thread.next<RenderReply>();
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
      this.active = undefined;
      await thread.close();
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    await this.active?.close();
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
