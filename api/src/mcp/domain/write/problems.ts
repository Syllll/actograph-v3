import { McpToolError } from '../../contracts/errors';
import { closestNames } from '../read/names';

/** Un défaut de l'envoi, désigné par sa place dans les tableaux de l'IA. */
export interface Problem {
  /** Par exemple `readings[17].time`. */
  field: string;
  code: string;
  /** Cause, et ce qu'il faut envoyer à la place. */
  message: string;
  /** Rangs (base 0) des lignes touchées, quand il y en a plusieurs. */
  rows?: number[];
  suggestions?: string[];
}

const MAX_PROBLEMS = 50;
/** En comparaisons de caractères : une seconde au plus sur un poste lent. */
const MAX_SUGGESTION_EFFORT = 1_000_000;
export const MAX_ROWS = 50;

/**
 * Tous les défauts d'un envoi, refusés ensemble : une IA qui en corrige un par
 * appel renverrait soixante relevés à chaque fois.
 */
export class Problems {
  private readonly list: Problem[];

  private effort = MAX_SUGGESTION_EFFORT;

  /** `known` : défauts déjà trouvés, annoncés en premier. */
  constructor(known: readonly Problem[] = []) {
    this.list = [...known];
  }

  /**
   * Noms proches de `wanted`. Comparer des milliers de longs noms bloquerait le
   * serveur : passé un certain effort, ou une fois la liste montrée remplie,
   * plus rien n'est cherché.
   */
  suggest(wanted: string, names: readonly string[]): string[] {
    if (this.list.length >= MAX_PROBLEMS || this.effort <= 0) return [];
    const length = Math.min(wanted.length, 80);
    for (const name of names) this.effort -= length * Math.min(name.length, 80);
    return closestNames(wanted, names);
  }

  get count(): number {
    return this.list.length;
  }

  add(problem: Problem): void {
    this.list.push(problem);
  }

  /** Résultat de `read`, ou `undefined` si l'erreur a été notée. */
  try<T>(field: string, read: () => T): T | undefined {
    try {
      return read();
    } catch (error) {
      if (!(error instanceof McpToolError)) throw error;
      const { code, message, details } = error;
      this.add({
        field,
        code,
        message,
        ...(details?.suggestions?.length && {
          suggestions: details.suggestions,
        }),
      });
      return undefined;
    }
  }

  throwIfAny(): void {
    const { length } = this.list;
    if (!length) return;
    const shown = this.list.slice(0, MAX_PROBLEMS).map((problem) => ({
      ...problem,
      ...(problem.rows && {
        rows: problem.rows.slice(0, MAX_ROWS),
        rowCount: problem.rows.length,
      }),
    }));
    throw new McpToolError(
      'INVALID_INPUT',
      `${length} problem${
        length === 1 ? '' : 's'
      } in this call. Nothing was written. Fix everything listed in "details.problems", then send the whole call again. First: ${
        this.list[0].message
      }`,
      { problems: shown, problemCount: length },
    );
  }
}

/** « readings[3], readings[8] and 12 more ». */
export function listRows(rows: readonly number[], max = 5): string {
  const shown = rows
    .slice(0, max)
    .map((row) => `readings[${row}]`)
    .join(', ');
  return rows.length > max ? `${shown} and ${rows.length - max} more` : shown;
}
