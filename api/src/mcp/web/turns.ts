/** Demandes d'un même compte présentes à la fois, celle qui s'exécute comprise. */
const MAX_INSIDE = 6;
const MAX_WAIT = 10_000;

export interface Place {
  /** Attend son tour. Faux : trop d'attente, l'appel ne doit pas partir. */
  turn(): Promise<boolean>;
  /** Rend la place et, s'il était pris, le tour. Sans effet la seconde fois. */
  leave(): void;
}

interface Line {
  inside: number;
  busy: boolean;
  waiting: (() => void)[];
}

/**
 * Un seul appel d'outil à la fois par compte, dans l'ordre d'arrivée : l'API est
 * un processus unique, une rafale d'un compte ne doit pas arrêter les autres.
 * En mémoire, comme les compteurs de `limits.ts` : une seule instance d'API.
 */
export class AccountTurns {
  private readonly lines = new Map<number, Line>();

  constructor(private readonly maxWait = MAX_WAIT) {}

  /** Null : la file du compte est pleine. */
  enter(account: number): Place | null {
    const line = this.lines.get(account) ?? {
      inside: 0,
      busy: false,
      waiting: [],
    };
    if (line.inside >= MAX_INSIDE) return null;
    line.inside++;
    this.lines.set(account, line);
    let running = false;
    let gone = false;
    return {
      turn: () =>
        new Promise((resolve) => {
          const start = () => {
            clearTimeout(timer);
            line.busy = running = true;
            resolve(true);
          };
          const timer = setTimeout(() => {
            line.waiting.splice(line.waiting.indexOf(start), 1);
            resolve(false);
          }, this.maxWait);
          if (line.busy) line.waiting.push(start);
          else start();
        }),
      leave: () => {
        if (gone) return;
        gone = true;
        line.inside--;
        if (running) {
          line.busy = false;
          line.waiting.shift()?.();
        }
        if (!line.inside) this.lines.delete(account);
      },
    };
  }
}
