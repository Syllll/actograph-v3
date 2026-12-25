import { Injectable } from '@nestjs/common';
import { McpToolError } from '../../contracts/errors';

const MINUTE_MS = 60_000;

export interface HeavyWork {
  kind: 'render' | 'calculation';
  userId: number;
  /** Travaux de cette sorte, en cours ou en attente, pour un même compte. */
  perAccount: number;
  /** Travaux acceptés derrière celui en cours, tous comptes confondus. */
  maxWaiting: number;
  busy(): McpToolError;
}

/**
 * Un seul travail lourd à la fois dans le processus, rendu ou calcul : leurs
 * mémoires ne s'additionnent pas. L'attente est courte, et un compte ne peut
 * pas remplir la file à lui seul.
 */
@Injectable()
export class HeavyQueue {
  private readonly pending: Array<Pick<HeavyWork, 'kind' | 'userId'>> = [];
  private readonly recentRenders = new Map<number, number[]>();
  private tail: Promise<unknown> = Promise.resolve();

  async run<T>(work: HeavyWork, task: () => Promise<T>): Promise<T> {
    this.assertRoom(work);
    this.pending.push(work);
    const result = this.tail.then(task);
    this.tail = result.catch(() => undefined);
    try {
      return await result;
    } finally {
      this.pending.splice(this.pending.indexOf(work), 1);
    }
  }

  /** `run`, avec un débit : une place refusée ne compte pas dans le débit. */
  async runRender<T>(
    work: HeavyWork,
    rendersPerMinute: number,
    task: () => Promise<T>,
  ): Promise<T> {
    this.assertRoom(work);
    this.takeTurn(work.userId, rendersPerMinute);
    return this.run(work, task);
  }

  private assertRoom({
    kind,
    userId,
    perAccount,
    maxWaiting,
    busy,
  }: HeavyWork): void {
    const mine = this.pending.filter(
      (other) => other.userId === userId && other.kind === kind,
    ).length;
    if (mine >= perAccount || this.pending.length > maxWaiting) throw busy();
  }

  private takeTurn(userId: number, rendersPerMinute: number): void {
    const now = Date.now();
    for (const [id, times] of this.recentRenders) {
      const kept = times.filter((time) => now - time < MINUTE_MS);
      if (kept.length) this.recentRenders.set(id, kept);
      else this.recentRenders.delete(id);
    }
    const mine = this.recentRenders.get(userId) ?? [];
    if (mine.length >= rendersPerMinute) {
      const seconds = Math.ceil((mine[0] + MINUTE_MS - now) / 1000);
      throw new McpToolError(
        'RENDER_RATE_LIMITED',
        `At most ${rendersPerMinute} graphs per minute can be drawn for one account. Retry in ${seconds} seconds.`,
      );
    }
    this.recentRenders.set(userId, [...mine, now]);
  }
}
