import { McpToolError } from '../../contracts/errors';

/**
 * Comparaison des noms envoyés par l'IA à ceux d'une chronique. ActoGraph les
 * compare au caractère près : un nom mal écrit n'y donne pas d'erreur, il donne
 * zéro minute. La casse, les accents et les espaces superflus sont pardonnés ;
 * une faute de frappe est refusée, avec les noms proches.
 */

/** Forme de comparaison d'un nom. Ne jamais l'enregistrer ni l'afficher. */
export function foldName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export type NameMatch =
  | { kind: 'found'; name: string }
  | { kind: 'ambiguous'; names: string[] }
  | { kind: 'unknown'; suggestions: string[] };

/** L'orthographe exacte l'emporte ; sinon il faut un seul nom équivalent. */
export function matchName(
  wanted: string,
  candidates: Iterable<string>,
): NameMatch {
  const names = [...new Set(candidates)];
  if (names.includes(wanted)) return { kind: 'found', name: wanted };
  const folded = foldName(wanted);
  const same = names.filter((name) => foldName(name) === folded);
  if (same.length === 1) return { kind: 'found', name: same[0] };
  if (same.length > 1) {
    const clean = (name: string) => name.normalize('NFC').trim();
    const exact = same.filter((name) => clean(name) === clean(wanted));
    return exact.length === 1
      ? { kind: 'found', name: exact[0] }
      : { kind: 'ambiguous', names: same };
  }
  return { kind: 'unknown', suggestions: closestNames(wanted, names) };
}

/** Les trois noms les plus proches, du plus proche au plus lointain. */
export function closestNames(
  wanted: string,
  candidates: Iterable<string>,
): string[] {
  const target = foldName(wanted).slice(0, 80);
  if (!target) return [];
  return [...new Set(candidates)]
    .map((name) => {
      const folded = foldName(name).slice(0, 80);
      const contains =
        folded.length > 2 &&
        target.length > 2 &&
        (folded.includes(target) || target.includes(folded));
      return {
        name,
        distance: contains ? 1 : editDistance(target, folded),
        limit: Math.max(1, Math.floor(target.length / 3)),
      };
    })
    .filter(({ distance, limit }) => distance <= limit)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3)
    .map(({ name }) => name);
}

/** Texte venu d'ailleurs, cité dans un message : guillemets fermés, longueur bornée. */
export function quote(text: string): string {
  return JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}…` : text);
}

export function quoteList(names: readonly string[], max = 12): string {
  const shown = names.slice(0, max).map(quote).join(', ');
  return names.length > max
    ? `${shown}, and ${names.length - max} more`
    : shown;
}

export interface ResolveNameOptions {
  what: 'category' | 'observable' | 'category or observable';
  candidates: Iterable<string>;
  /** Identifiant public de la chronique, pour le message. */
  chronicleId: string;
  /** Argument fautif, par exemple `conditions[0].observable`. */
  field: string;
}

/** Nom tel qu'il est écrit dans la chronique, ou une erreur qui aide à corriger. */
export function resolveName(
  wanted: string,
  { what, candidates, chronicleId, field }: ResolveNameOptions,
): string {
  const names = [...new Set(candidates)];
  const match = matchName(wanted, names);
  if (match.kind === 'found') return match.name;
  if (match.kind === 'ambiguous') {
    throw new McpToolError(
      'AMBIGUOUS_NAME',
      `${quote(wanted)} matches several names in ${chronicleId}: ${quoteList(
        match.names,
      )}. Send the exact spelling of the one you mean.`,
      { field, suggestions: match.names.slice(0, 12) },
    );
  }
  const { suggestions } = match;
  const help = suggestions.length
    ? `Did you mean ${quoteList(suggestions)}?`
    : names.length
    ? `Existing names: ${quoteList(names)}.`
    : 'There are none in this chronicle.';
  throw new McpToolError(
    'UNKNOWN_NAME',
    `${chronicleId} has no ${what} named ${quote(wanted)}. ${help}`,
    { field, suggestions },
  );
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        next[j - 1] + 1,
        row[j] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length];
}
