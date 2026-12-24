import { McpToolError } from '../../contracts/errors';
import { MAX_PER_ACCOUNT, MAX_WAITING } from './limits';

const MINUTE_MS = 60_000;

/**
 * Un rendu à la fois dans le processus, une attente courte, un débit par
 * compte. Un compte ne peut pas remplir la file à lui seul.
 */
export class RenderQueue {
  /** Compte de chaque rendu en cours ou en attente. */
  private readonly pending: number[] = [];
  private readonly recent = new Map<number, number[]>();
  private tail: Promise<unknown> = Promise.resolve();

  async run<T>(
    userId: number,
    rendersPerMinute: number,
    task: () => Promise<T>,
  ): Promise<T> {
    const mine = this.pending.filter((id) => id === userId).length;
    if (mine >= MAX_PER_ACCOUNT || this.pending.length > MAX_WAITING) {
      throw new McpToolError(
        'RENDER_BUSY',
        'ActoGraph is already drawing other graphs. Nothing is wrong with your arguments: wait for the graphs you asked for, then retry in about 15 seconds. Draw graphs one at a time.',
      );
    }
    this.takeTurn(userId, rendersPerMinute);
    this.pending.push(userId);
    const result = this.tail.then(task);
    this.tail = result.catch(() => undefined);
    try {
      return await result;
    } finally {
      this.pending.splice(this.pending.indexOf(userId), 1);
    }
  }

  private takeTurn(userId: number, rendersPerMinute: number): void {
    const now = Date.now();
    for (const [id, times] of this.recent) {
      const kept = times.filter((time) => now - time < MINUTE_MS);
      if (kept.length) this.recent.set(id, kept);
      else this.recent.delete(id);
    }
    const mine = this.recent.get(userId) ?? [];
    if (mine.length >= rendersPerMinute) {
      const seconds = Math.ceil((mine[0] + MINUTE_MS - now) / 1000);
      throw new McpToolError(
        'RENDER_RATE_LIMITED',
        `At most ${rendersPerMinute} graphs per minute can be drawn for one account. Retry in ${seconds} seconds.`,
      );
    }
    this.recent.set(userId, [...mine, now]);
  }
}
