import { foldName, matchName } from '../read/names';
import { dropHalfCharacters } from './text';

export type IndexedMatch =
  | { kind: 'found'; name: string }
  | { kind: 'ambiguous'; names: string[] }
  | { kind: 'unknown' };

/**
 * `matchName`, pour des milliers de lignes : mêmes règles, sans comparer chaque
 * nom à tous les autres ni chercher les plus proches, ce qui bloquerait le
 * serveur quand toutes les lignes sont fausses.
 */
export class NameIndex {
  private readonly exact = new Set<string>();
  private readonly folded = new Map<string, string[]>();

  constructor(names: Iterable<string>) {
    for (const name of names) this.add(name);
  }

  add(name: string): void {
    if (this.exact.has(name)) return;
    this.exact.add(name);
    const key = foldName(name);
    this.folded.set(key, [...(this.folded.get(key) ?? []), name]);
  }

  names(): string[] {
    return [...this.exact];
  }

  find(sent: string): IndexedMatch {
    if (this.exact.has(sent)) return { kind: 'found', name: sent };
    // Les noms du protocole en ont été débarrassés aussi (`cleanName`).
    const wanted = dropHalfCharacters(sent);
    const same = this.folded.get(foldName(wanted));
    if (!same) return { kind: 'unknown' };
    const match = matchName(wanted, same);
    return match.kind === 'unknown' ? { kind: 'unknown' } : match;
  }
}
