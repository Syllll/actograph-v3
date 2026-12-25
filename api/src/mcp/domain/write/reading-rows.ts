/** Relevés envoyés par l'IA, lus et vérifiés contre un protocole. */
import { isStateEndObservable, type IProtocolItem } from '@actograph/core';
import { quote, quoteList } from '../read/names';
import type { InstantReader } from './instants';
import { NameIndex } from './name-index';
import { listRows, MAX_ROWS, Problems } from './problems';
import {
  addCheckedObservable,
  checkDescription,
  findCategory,
  ProtocolDraft,
} from './protocol-draft';
import { cleanName, TEXT_LIMITS } from './text';

export interface ReadingInput {
  time: string;
  observable?: string;
  category?: string;
  comment?: string;
  description?: string;
}

export interface PlannedReading {
  /** Rang dans l'envoi de l'IA. */
  index: number;
  ms: number;
  name: string;
  description: string | null;
  /** Null : un commentaire. */
  category: IProtocolItem | null;
}

export interface PlannedReadings {
  readings: PlannedReading[];
  /** Noms écrits autrement que dans le protocole, et le nom retenu. */
  matchedNames: Array<{ sent: string; used: string; count: number }>;
  addedObservables: Array<{ category: string; observable: string }>;
}

interface Resolution {
  name: string;
  /** Null : aucun observable ne convient, ou plusieurs (`ambiguous`). */
  categories: IProtocolItem[] | null;
  ambiguous: boolean;
}

/**
 * `readInstant` absent : le fuseau est inconnu, seuls les noms sont vérifiés.
 * `addUnknown` : un observable inconnu est ajouté au protocole, dans la
 * catégorie donnée par la ligne.
 */
export function planReadings(
  rows: readonly ReadingInput[],
  draft: ProtocolDraft,
  readInstant: InstantReader | null,
  addUnknown: boolean,
  problems: Problems,
  warnings: string[],
): PlannedReadings {
  const readings: PlannedReading[] = [];
  const matched = new Map<string, { used: string; count: number }>();
  const unknown = new Map<string, number[]>();
  const addedObservables: PlannedReadings['addedObservables'] = [];
  const categoriesByName = new Map<string, IProtocolItem[]>();
  for (const { name, category } of draft.observables()) {
    categoriesByName.set(name, [
      ...(categoriesByName.get(name) ?? []),
      category,
    ]);
  }
  const index = new NameIndex(categoriesByName.keys());
  const resolved = new Map<string, Resolution>();
  const resolve = (sent: string): Resolution => {
    let resolution = resolved.get(sent);
    if (!resolution) {
      const match = index.find(sent);
      resolution =
        match.kind === 'found'
          ? {
              name: match.name,
              categories: categoriesByName.get(match.name) ?? [],
              ambiguous: false,
            }
          : {
              name: cleanName(sent),
              categories: null,
              ambiguous: match.kind === 'ambiguous',
            };
      resolved.set(sent, resolution);
    }
    return resolution;
  };

  rows.forEach((row, rank) => {
    const at = `readings[${rank}]`;
    const ms = readInstant
      ? problems.try(`${at}.time`, () => readInstant(row.time, `${at}.time`))
      : undefined;
    const description = checkDescription(
      row.description,
      `${at}.description`,
      problems,
    );
    const plan = (name: string, category: IProtocolItem | null) => {
      if (ms !== undefined) {
        readings.push({ index: rank, ms, name, description, category });
      }
    };

    if ((row.observable === undefined) === (row.comment === undefined)) {
      problems.add({
        field: at,
        code: 'INVALID_READING',
        message: `${at}: send either "observable" (a name of the protocol) or "comment" (free text that is not counted), not both and not neither.`,
      });
      return;
    }
    if (row.comment !== undefined) {
      const name = commentName(row, at, problems);
      if (name) plan(name, null);
      return;
    }

    const sent = row.observable as string;
    if (!cleanName(sent) || cleanName(sent).startsWith('#')) {
      problems.add({
        field: `${at}.observable`,
        code: 'INVALID_NAME',
        message: `${at}.observable: ${quote(
          sent,
        )} is not an observable name. For free text, use "comment" instead of "observable".`,
      });
      return;
    }
    const resolution = resolve(sent);
    const { name } = resolution;
    let { categories } = resolution;
    if (!categories && !resolution.ambiguous && addUnknown) {
      const added = addObservable(
        draft,
        row,
        name,
        at,
        problems,
        warnings,
        addedObservables.length < MAX_ROWS,
      );
      if (!added) return;
      categories = [added];
      categoriesByName.set(name, categories);
      index.add(name);
      // Une autre graphie du même nom, plus loin, doit trouver celui-ci.
      resolved.clear();
      addedObservables.push({ category: added.name, observable: name });
    }
    if (!categories) {
      unknown.set(sent, [...(unknown.get(sent) ?? []), rank]);
      return;
    }
    let category = categories[0];
    if (row.category !== undefined) {
      const wanted = findCategory(
        draft,
        row.category,
        `${at}.category`,
        problems,
      );
      if (!wanted) return;
      if (!categories.includes(wanted)) {
        problems.add({
          field: `${at}.category`,
          code: 'WRONG_CATEGORY',
          message: `${at}: the observable ${quote(
            name,
          )} is in the category ${quote(category.name)}, not in ${quote(
            wanted.name,
          )}. Correct "category" or leave it out.`,
        });
        return;
      }
      category = wanted;
    }
    if (name !== sent) {
      const entry = matched.get(sent) ?? { used: name, count: 0 };
      entry.count += 1;
      matched.set(sent, entry);
    }
    plan(name, category);
  });

  reportUnknown(unknown, index, problems);
  return {
    readings,
    matchedNames: [...matched]
      .slice(0, MAX_ROWS)
      .map(([sent, entry]) => ({ sent, ...entry })),
    addedObservables,
  };
}

export function commentName(
  { comment, category }: ReadingInput,
  at: string,
  problems: Problems,
): string | null {
  if (category !== undefined) {
    problems.add({
      field: `${at}.category`,
      code: 'INVALID_READING',
      message: `${at}: a comment has no category. Remove "category".`,
    });
    return null;
  }
  const body = cleanName(comment).replace(/^[#\s]+/, '');
  if (!body || body.length > TEXT_LIMITS.comment) {
    problems.add({
      field: `${at}.comment`,
      code: 'INVALID_COMMENT',
      message: body
        ? `${at}.comment: this text has ${body.length} characters, the maximum is ${TEXT_LIMITS.comment}. Shorten it and put the rest in "description".`
        : `${at}.comment: the comment is empty. Send its text, or remove the row.`,
    });
    return null;
  }
  // Même forme que dans l'application : « # texte ».
  return `# ${body}`;
}

function addObservable(
  draft: ProtocolDraft,
  row: ReadingInput,
  name: string,
  at: string,
  problems: Problems,
  warnings: string[],
  checkSpelling: boolean,
): IProtocolItem | undefined {
  if (row.category === undefined) {
    problems.add({
      field: `${at}.category`,
      code: 'CATEGORY_REQUIRED',
      message: `${at}: ${quote(
        name,
      )} is not in the protocol. To add it, say in which category with "category". Categories: ${
        quoteList(draft.categoryNames()) || 'none'
      }. Describe a new category in "newCategories".`,
    });
    return undefined;
  }
  const category = findCategory(
    draft,
    row.category,
    `${at}.category`,
    problems,
  );
  if (!category) return undefined;
  const close = checkSpelling
    ? problems.suggest(
        name,
        draft.observables().map((known) => known.name),
      )
    : [];
  if (
    !addCheckedObservable(
      draft,
      category,
      { name },
      `${at}.observable`,
      problems,
      warnings,
    )
  ) {
    return undefined;
  }
  if (close.length) {
    warnings.push(
      `${quote(
        name,
      )} was added as a new observable, but the protocol already has ${quoteList(
        close,
      )}. If it was a misspelling, undo this call and send the existing name.`,
    );
  }
  return category;
}

/** Un seul défaut par nom : « 12 relevés » se corrige d'un coup. */
function reportUnknown(
  unknown: ReadonlyMap<string, number[]>,
  index: NameIndex,
  problems: Problems,
): void {
  const names = index.names();
  // Une fois suffit : répétée, la liste noierait les défauts.
  let listed = false;
  const listNames = () => {
    if (listed) return 'It is close to none of its names.';
    listed = true;
    return `Observables: ${quoteList(names) || 'none'}.`;
  };
  for (const [sent, rows] of unknown) {
    const match = index.find(sent);
    const ambiguous = match.kind === 'ambiguous';
    const suggestions = ambiguous ? match.names : problems.suggest(sent, names);
    problems.add({
      field: `readings[${rows[0]}].observable`,
      code: ambiguous ? 'AMBIGUOUS_NAME' : 'UNKNOWN_OBSERVABLE',
      message: `${quote(sent)} (${listRows(rows)}) ${
        ambiguous
          ? 'matches several observables that differ only by case, accents or spaces'
          : 'is not in the protocol'
      }. ${
        suggestions.length
          ? `Did you mean ${quoteList(suggestions, 3)}?`
          : listNames()
      }`,
      rows,
      ...(suggestions.length && { suggestions: suggestions.slice(0, 12) }),
    });
  }
}

const HALF_DAY_MS = 12 * 3_600_000;

/** Ce qui est accepté mais mérite d'être relu. `known` : relevés déjà présents. */
export function reviewReadings(
  readings: readonly PlannedReading[],
  known: ReadonlySet<string>,
  calendar: boolean,
): string[] {
  const warnings: string[] = [];
  const seen = new Set(known);
  const duplicates: number[] = [];
  const states = new Map<string, string>();
  const replaced: number[] = [];
  const backwards: number[] = [];
  let previous: PlannedReading | undefined;
  for (const reading of readings) {
    const { ms, name, category, index } = reading;
    const key = readingKey(ms, name);
    if (seen.has(key)) duplicates.push(index);
    seen.add(key);
    if (
      category &&
      (category.action ?? 'continuous') === 'continuous' &&
      !isEndMarker(category, name)
    ) {
      const slot = `${ms} ${category.id}`;
      const other = states.get(slot);
      if (other !== undefined && other !== name) replaced.push(index);
      states.set(slot, name);
    }
    if (calendar && previous && previous.ms - ms > HALF_DAY_MS) {
      backwards.push(index);
    }
    previous = reading;
  }
  if (duplicates.length) {
    warnings.push(
      `Possible duplicates, kept: ${listRows(
        duplicates,
      )}. The same observable is already there at the same instant.`,
    );
  }
  if (replaced.length) {
    warnings.push(
      `Several states of the same category at the same instant: ${listRows(
        replaced,
      )}. The last one sent stays active; the earlier ones last 0 seconds.`,
    );
  }
  if (backwards.length) {
    warnings.push(
      `Times go back by more than 12 hours at ${listRows(
        backwards,
      )}. If the observation went past midnight, these readings need the next date.`,
    );
  }
  return warnings;
}

export const readingKey = (ms: number, name: string | null | undefined) =>
  `${ms} ${name ?? ''}`;

const isEndMarker = (category: IProtocolItem, name: string): boolean =>
  !!category.children?.some(
    (child) => child.name === name && isStateEndObservable(child),
  );

/** Combien de relevés de chaque observable viennent d'être écrits. */
export function tally(readings: readonly PlannedReading[]) {
  const counts = new Map<
    string,
    { category: string; observable: string; count: number }
  >();
  let comments = 0;
  for (const { name, category } of readings) {
    if (!category) {
      comments += 1;
      continue;
    }
    const key = `${category.id} ${name}`;
    const entry = counts.get(key) ?? {
      category: category.name,
      observable: name,
      count: 0,
    };
    entry.count += 1;
    counts.set(key, entry);
  }
  const byObservable = [...counts.values()].sort((a, b) => b.count - a.count);
  const shown = byObservable.slice(0, 100);
  return {
    added: readings.length,
    comments,
    byObservable: shown,
    ...(shown.length < byObservable.length && {
      otherObservables: byObservable.length - shown.length,
    }),
  };
}
