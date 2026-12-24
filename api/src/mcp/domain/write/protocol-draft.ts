/**
 * Protocole en mémoire : les éléments tels que l'application les enregistre.
 *
 * L'application répartit ces règles entre le service (`Items.addCategory`,
 * `addObservable` : identifiants, place, observable de fin) et l'interface
 * (`use-protocol.ts` : couleurs, réglages des nouvelles catégories). Une
 * création directe les perdrait : elles sont donc réunies ici, sans base de
 * données. Les futurs outils de modification du protocole s'en servent aussi.
 */
import {
  buildStateEndObservableName,
  collectProtocolColors,
  colorsForObservables,
  DEFAULT_GRAPH_PALETTE_ID,
  getNewCategoryDefaults,
  getGraphPalette,
  getStateEndObservable,
  hasExplicitStateEnd,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  STATE_END_OBSERVABLE_ROLE,
  type IProtocolItem,
} from '@actograph/core';
import { randomUUID } from 'node:crypto';
import { foldName, quote } from '../read/names';
import { NameIndex } from './name-index';
import type { Problems } from './problems';
import { cleanName, cleanText, TEXT_LIMITS } from './text';

export type CategoryKind = 'state' | 'event';

export interface ObservableInput {
  name: string;
  description?: string;
}

export interface CategoryInput {
  category: string;
  kind: CategoryKind;
  description?: string;
  observables?: Array<string | ObservableInput>;
}

export const MAX_CATEGORIES = 100;
export const MAX_OBSERVABLES = 500;

/** Un observable et la catégorie qui le contient. */
export interface KnownObservable {
  name: string;
  category: IProtocolItem;
}

export class ProtocolDraft {
  readonly items: IProtocolItem[];

  /** `meta` : celle de la chronique, qui porte les réglages d'une nouvelle catégorie. */
  constructor(items: readonly IProtocolItem[], private readonly meta: unknown) {
    this.items = JSON.parse(JSON.stringify(items));
  }

  categoryNames(): string[] {
    return this.items.map(({ name }) => name ?? '');
  }

  observables(): KnownObservable[] {
    return this.items.flatMap((category) =>
      (category.children ?? []).map(({ name }) => ({
        name: name ?? '',
        category,
      })),
    );
  }

  addCategory(input: {
    name: string;
    kind: CategoryKind;
    description?: string | null;
  }): IProtocolItem {
    const action =
      input.kind === 'state'
        ? ProtocolItemActionEnum.Continuous
        : ProtocolItemActionEnum.Discrete;
    const defaults = getNewCategoryDefaults(this.meta, { action });
    const category: IProtocolItem = {
      id: randomUUID(),
      name: input.name,
      action,
      ...(input.description && { description: input.description }),
      ...defaults,
      graphPreferences: {
        ...defaults.graphPreferences,
        ...colorFor(this.items),
      },
      type: ProtocolItemTypeEnum.Category,
    };
    if (hasExplicitStateEnd(category)) {
      category.children = [
        {
          id: randomUUID(),
          name: buildStateEndObservableName(
            input.name,
            this.observables().map(({ name }) => name),
          ),
          type: ProtocolItemTypeEnum.Observable,
          meta: { role: STATE_END_OBSERVABLE_ROLE },
        },
      ];
    }
    this.items.push(category);
    return category;
  }

  addObservable(
    category: IProtocolItem,
    input: { name: string; description?: string | null },
  ): void {
    const observable: IProtocolItem = {
      id: randomUUID(),
      name: input.name,
      ...(input.description && { description: input.description }),
      graphPreferences: colorFor(this.items),
      type: ProtocolItemTypeEnum.Observable,
    };
    category.children = [...(category.children ?? []), observable];
  }

  /** Observables réservés qui terminent un état, à faire connaître à l'IA. */
  endMarkers(): Array<{ category: string; observable: string }> {
    return this.items.flatMap((category) => {
      const end = getStateEndObservable(category);
      return end && hasExplicitStateEnd(category)
        ? [{ category: category.name, observable: end.name }]
        : [];
    });
  }
}

let palette: string[] | undefined;

/**
 * Même couleur que `getNewItemColor` de `@actograph/core`, qui recalcule toute
 * la palette à chaque appel : plus de deux minutes pour 500 observables.
 */
export function colorFor(items: readonly IProtocolItem[]): { color: string } {
  if (!palette) {
    const base = getGraphPalette(DEFAULT_GRAPH_PALETTE_ID);
    palette = colorsForObservables(base, base.colors.length * 40);
  }
  const taken = new Set(collectProtocolColors(items));
  return { color: palette.find((color) => !taken.has(color)) ?? palette[0] };
}

/** Construit un protocole d'après l'envoi. Tout défaut est noté dans `problems`. */
export function draftProtocol(
  categories: readonly CategoryInput[],
  meta: unknown,
  problems: Problems,
  warnings: string[],
): ProtocolDraft {
  const draft = new ProtocolDraft([], meta);
  addCategories(draft, categories, 'protocol', problems, warnings);
  return draft;
}

export function addCategories(
  draft: ProtocolDraft,
  categories: readonly CategoryInput[],
  field: string,
  problems: Problems,
  warnings: string[],
): void {
  const total = categories.reduce(
    (sum, { observables }) => sum + (observables?.length ?? 0),
    0,
  );
  if (categories.length > MAX_CATEGORIES || total > MAX_OBSERVABLES) {
    problems.add({
      field,
      code: 'PROTOCOL_TOO_LARGE',
      message: `A protocol can have at most ${MAX_CATEGORIES} categories and ${MAX_OBSERVABLES} observables; this one has ${categories.length} and ${total}.`,
    });
    return;
  }
  categories.forEach((input, index) => {
    const at = `${field}[${index}]`;
    const name = checkName(input.category, `${at}.category`, problems);
    const twin = draft
      .categoryNames()
      .find((other) => name && foldName(other) === foldName(name));
    if (twin !== undefined) {
      problems.add({
        field: `${at}.category`,
        code: 'DUPLICATE_CATEGORY',
        message: `${at}.category: there is already a category named ${quote(
          twin,
        )}. Put all its observables together, or choose another name.`,
      });
    }
    // Ajoutée même fautive : les défauts de ses observables sont dits aussi.
    const category = draft.addCategory({
      name,
      kind: input.kind,
      description: checkDescription(
        input.description,
        `${at}.description`,
        problems,
      ),
    });
    (input.observables ?? []).forEach((entry, rank) => {
      const { name, description } =
        typeof entry === 'string' ? { name: entry, description: '' } : entry;
      addCheckedObservable(
        draft,
        category,
        { name, description },
        `${at}.observables[${rank}]`,
        problems,
        warnings,
      );
    });
  });
}

/** Rend l'élément ajouté, ou `false` si un défaut a été noté. */
export function addCheckedObservable(
  draft: ProtocolDraft,
  category: IProtocolItem,
  input: ObservableInput,
  field: string,
  problems: Problems,
  warnings: string[],
): boolean {
  const name = checkName(input.name, field, problems);
  if (!name) return false;
  if (name.startsWith('#')) {
    problems.add({
      field,
      code: 'INVALID_NAME',
      message: `${field}: an observable name cannot start with "#", which marks comments. Send ${quote(
        name.replace(/^[#\s]+/, '') || 'another name',
      )} instead.`,
    });
    return false;
  }
  const known = draft.observables();
  if (known.length >= MAX_OBSERVABLES) {
    problems.add({
      field,
      code: 'PROTOCOL_TOO_LARGE',
      message: `${field}: the protocol already has ${
        known.length
      } observables, the maximum is ${MAX_OBSERVABLES}. ${quote(
        name,
      )} cannot be added.`,
    });
    return false;
  }
  const twin = known.find((other) => other.name === name);
  if (twin) {
    const reserved = getStateEndObservable(twin.category)?.name === name;
    problems.add({
      field,
      code: 'DUPLICATE_OBSERVABLE',
      message: reserved
        ? `${field}: ActoGraph adds the end marker ${quote(
            name,
          )} by itself in this category. Remove it from the list; readings can use it.`
        : twin.category === category
        ? `${field}: ${quote(name)} is listed twice in ${quote(
            category.name,
          )}. Keep one.`
        : `${field}: ${quote(name)} is already in ${quote(
            twin.category.name,
          )}. Readings refer to observables by name, so a name is unique in the whole protocol. Rename one, for example ${quote(
            `${name} (${category.name.toLowerCase()})`,
          )}, here and in the readings.`,
    });
    return false;
  }
  const lookalike = known.find(
    (other) => foldName(other.name) === foldName(name),
  );
  if (lookalike) {
    warnings.push(
      `The observables ${quote(lookalike.name)} (${quote(
        lookalike.category.name,
      )}) and ${quote(name)} (${quote(
        category.name,
      )}) differ only by case, accents or spaces. ActoGraph treats them as two observables: check that this is intended.`,
    );
  }
  draft.addObservable(category, {
    name,
    description: checkDescription(
      input.description,
      `${field}.description`,
      problems,
    ),
  });
  return true;
}

/**
 * Copie d'un protocole existant : identifiants neufs, références entre
 * catégories suivies, couleurs et réglages gardés.
 */
export function copyItems(items: readonly IProtocolItem[]): IProtocolItem[] {
  const copies: IProtocolItem[] = JSON.parse(JSON.stringify(items));
  const ids = new Map<string, string>();
  const visit = (
    item: IProtocolItem,
    change: (item: IProtocolItem) => void,
  ) => {
    change(item);
    for (const child of item.children ?? []) visit(child, change);
  };
  for (const copy of copies) {
    visit(copy, (item) => {
      const id = randomUUID();
      ids.set(item.id, id);
      item.id = id;
    });
  }
  for (const copy of copies) {
    visit(copy, ({ graphPreferences }) => {
      if (!graphPreferences?.supportCategoryId) return;
      graphPreferences.supportCategoryId =
        ids.get(graphPreferences.supportCategoryId) ?? null;
    });
  }
  return copies;
}

/** Catégorie désignée par l'IA, ou `undefined` si un défaut a été noté. */
export function findCategory(
  draft: ProtocolDraft,
  wanted: string,
  field: string,
  problems: Problems,
): IProtocolItem | undefined {
  const names = draft.categoryNames();
  const match = new NameIndex(names).find(wanted);
  if (match.kind === 'found') {
    return draft.items[names.indexOf(match.name)];
  }
  const near =
    match.kind === 'ambiguous' ? match.names : problems.suggest(wanted, names);
  problems.add({
    field,
    code: match.kind === 'ambiguous' ? 'AMBIGUOUS_NAME' : 'UNKNOWN_CATEGORY',
    message: `${field}: there is no category named ${quote(wanted)}. ${
      near.length
        ? `Did you mean ${near.map(quote).join(', ')}?`
        : `Categories: ${names.slice(0, 12).map(quote).join(', ') || 'none'}.`
    }`,
    ...(near.length && { suggestions: near }),
  });
  return undefined;
}

function checkName(
  text: string,
  field: string,
  problems: Problems,
  max: number = TEXT_LIMITS.itemName,
): string {
  const name = cleanName(text);
  if (!name || name.length > max) {
    problems.add({
      field,
      code: 'INVALID_NAME',
      message: name
        ? `${field}: this name has ${name.length} characters, the maximum is ${max}. Shorten it and move the rest to "description".`
        : `${field}: the name is empty. Send a name.`,
    });
  }
  return name;
}

export function checkDescription(
  text: string | undefined,
  field: string,
  problems: Problems,
): string | null {
  const clean = cleanText(text);
  if (clean && clean.length > TEXT_LIMITS.description) {
    problems.add({
      field,
      code: 'TEXT_TOO_LONG',
      message: `${field}: this text has ${clean.length} characters, the maximum is ${TEXT_LIMITS.description}. Shorten it.`,
    });
  }
  return clean;
}
