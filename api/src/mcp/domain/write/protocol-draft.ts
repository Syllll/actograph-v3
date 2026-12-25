/**
 * Protocole en mémoire : les éléments tels que l'application les enregistre.
 *
 * L'application répartit ces règles entre le service (`Items.addCategory`,
 * `addObservable` : identifiants, place, observable de fin) et l'interface
 * (`use-protocol.ts` : couleurs, réglages des nouvelles catégories). Une
 * création directe les perdrait : elles sont donc réunies ici, sans base de
 * données. La modification du protocole (`edit-protocol.ts`) s'en sert aussi.
 */
import {
  buildStateEndObservableName,
  collectProtocolColors,
  colorsForObservables,
  DEFAULT_GRAPH_PALETTE_ID,
  getCategoryGroup,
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
import { foldName, quote, quoteList } from '../read/names';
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
  /** Groupe de catégories, créé s'il n'existe pas encore. */
  group?: string;
  observables?: Array<string | ObservableInput>;
}

export const MAX_CATEGORIES = 100;
export const MAX_OBSERVABLES = 500;

/** Un observable et la catégorie qui le contient. */
export interface KnownObservable {
  name: string;
  item: IProtocolItem;
  category: IProtocolItem;
}

export class ProtocolDraft {
  readonly items: IProtocolItem[];

  private readonly folded = new Map<string, string>();

  /** `meta` : celle de la chronique, qui porte les réglages d'une nouvelle catégorie. */
  constructor(items: readonly IProtocolItem[], private readonly meta: unknown) {
    this.items = JSON.parse(JSON.stringify(items));
  }

  /** `foldName`, retenu : chaque ajout compare son nom à tous les autres. */
  fold(name: string): string {
    let folded = this.folded.get(name);
    if (folded === undefined) {
      folded = foldName(name);
      this.folded.set(name, folded);
    }
    return folded;
  }

  categoryNames(): string[] {
    return this.items.map(({ name }) => name ?? '');
  }

  observables(): KnownObservable[] {
    return this.items.flatMap((category) =>
      (category.children ?? []).map((item) => ({
        name: item.name ?? '',
        item,
        category,
      })),
    );
  }

  addCategory(input: {
    name: string;
    kind: CategoryKind;
    description?: string | null;
    group?: string | null;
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
      ...(input.group && { meta: { ...defaults.meta, group: input.group } }),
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
  categories.forEach((input, index) =>
    addCheckedCategory(
      draft,
      input,
      `${field}[${index}]`,
      'category',
      problems,
      warnings,
    ),
  );
}

/** `nameField` : argument qui porte le nom de la catégorie dans cet envoi. */
export function addCheckedCategory(
  draft: ProtocolDraft,
  input: CategoryInput,
  at: string,
  nameField: string,
  problems: Problems,
  warnings: string[],
): IProtocolItem {
  const name = checkCategoryName(
    draft,
    input.category,
    `${at}.${nameField}`,
    problems,
  );
  // Ajoutée même fautive : les défauts de ses observables sont dits aussi.
  const category = draft.addCategory({
    name,
    kind: input.kind,
    description: checkDescription(
      input.description,
      `${at}.description`,
      problems,
    ),
    ...(input.group !== undefined && {
      group: checkGroupName(
        draft,
        input.group,
        `${at}.group`,
        problems,
        warnings,
      ),
    }),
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
  return category;
}

/** `renamed` : la catégorie qui change de nom, à ne pas comparer à elle-même. */
export function checkCategoryName(
  draft: ProtocolDraft,
  text: string,
  field: string,
  problems: Problems,
  renamed?: IProtocolItem,
): string {
  const name = checkName(text, field, problems);
  const twin = draft.items.find(
    (other) =>
      name &&
      other !== renamed &&
      draft.fold(other.name ?? '') === draft.fold(name),
  );
  if (twin) {
    problems.add({
      field,
      code: 'DUPLICATE_CATEGORY',
      message: `${field}: there is already a category named ${quote(
        twin.name,
      )}. Put all its observables together, or choose another name.`,
    });
  }
  return name;
}

/**
 * Nom de groupe à écrire, ou `null` si un défaut a été noté. Comme dans
 * l'application, seul le nom exact, après `trim`, désigne un groupe existant.
 */
export function checkGroupName(
  draft: ProtocolDraft,
  text: string,
  field: string,
  problems: Problems,
  warnings: string[],
  renamed?: string,
): string | null {
  const known = [
    ...new Set(draft.items.map(getCategoryGroup).filter(Boolean)),
  ] as string[];
  if (known.includes(text.trim())) return text.trim();
  const name = cleanName(text);
  if (!name || name.length > TEXT_LIMITS.itemName) {
    problems.add({
      field,
      code: 'INVALID_NAME',
      message: name
        ? `${field}: this name has ${name.length} characters, the maximum is ${TEXT_LIMITS.itemName}. Shorten it.`
        : `${field}: the name of the group is empty. Send a name.`,
    });
    return null;
  }
  const lookalike = known.find(
    (other) => other !== renamed && draft.fold(other) === draft.fold(name),
  );
  if (lookalike && lookalike !== name) {
    warnings.push(
      `The groups ${quote(lookalike)} and ${quote(
        name,
      )} differ only by case, accents or spaces. ActoGraph treats them as two groups: check that this is intended.`,
    );
  }
  return name;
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
  // Avant de comparer les noms : des milliers de lignes peuvent être de trop.
  const { length } = draft.observables();
  if (length >= MAX_OBSERVABLES) {
    problems.add({
      field,
      code: 'PROTOCOL_TOO_LARGE',
      message: `${field}: the protocol already has ${length} observables, the maximum is ${MAX_OBSERVABLES}. ${quote(
        cleanName(input.name),
      )} cannot be added.`,
    });
    return false;
  }
  const name = checkObservableName(
    draft,
    category,
    input.name,
    field,
    problems,
    warnings,
  );
  if (!name) return false;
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

/** Nom libre dans tout le protocole, ou `null` si un défaut a été noté. */
export function checkObservableName(
  draft: ProtocolDraft,
  category: IProtocolItem,
  text: string,
  field: string,
  problems: Problems,
  warnings: string[],
  renamed?: IProtocolItem,
): string | null {
  const name = checkName(text, field, problems);
  if (!name) return null;
  if (name.startsWith('#')) {
    problems.add({
      field,
      code: 'INVALID_NAME',
      message: `${field}: an observable name cannot start with "#", which marks comments. Send ${quote(
        name.replace(/^[#\s]+/, '') || 'another name',
      )} instead.`,
    });
    return null;
  }
  const known = draft.observables().filter(({ item }) => item !== renamed);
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
    return null;
  }
  const folded = draft.fold(name);
  const lookalike = known.find((other) => draft.fold(other.name) === folded);
  if (lookalike) {
    warnings.push(
      `The observables ${quote(lookalike.name)} (${quote(
        lookalike.category.name,
      )}) and ${quote(name)} (${quote(
        category.name,
      )}) differ only by case, accents or spaces. ActoGraph treats them as two observables: check that this is intended.`,
    );
  }
  return name;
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

/**
 * Catégorie désignée par l'IA, par son nom ou son identifiant (le seul moyen de
 * viser l'une de deux homonymes), ou `undefined` si un défaut a été noté.
 */
export function findCategory(
  draft: ProtocolDraft,
  wanted: string,
  field: string,
  problems: Problems,
): IProtocolItem | undefined {
  const byId = draft.items.find(({ id }) => id === wanted);
  if (byId) return byId;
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

/**
 * Observable désigné par l'IA, comme `findCategory`. `unique` : refuse un nom
 * porté par plusieurs observables, ce que les vieux protocoles permettaient.
 */
export function findObservable(
  draft: ProtocolDraft,
  wanted: string,
  field: string,
  problems: Problems,
  unique = false,
): KnownObservable | undefined {
  const known = draft.observables();
  const byId = known.find(({ item }) => item.id === wanted);
  if (byId) return byId;
  const names = known.map(({ name }) => name);
  const match = new NameIndex(names).find(wanted);
  if (match.kind === 'found') {
    const twins = known.filter(({ name }) => name === match.name);
    if (twins.length === 1 || !unique) return twins[0];
    problems.add({
      field,
      code: 'AMBIGUOUS_NAME',
      message: `${field}: several categories have an observable named ${quote(
        match.name,
      )}. Send the id of the one you mean, from get_chronicle: ${twins
        .map(
          ({ item, category }) =>
            `${quote(item.id)} in ${quote(category.name)}`,
        )
        .join(', ')}.`,
    });
    return undefined;
  }
  const ambiguous = match.kind === 'ambiguous';
  const near = ambiguous ? match.names : problems.suggest(wanted, names);
  problems.add({
    field,
    code: ambiguous ? 'AMBIGUOUS_NAME' : 'UNKNOWN_OBSERVABLE',
    message: `${field}: ${
      ambiguous
        ? `${quote(wanted)} matches several observables.`
        : `there is no observable named ${quote(wanted)} in the protocol.`
    } ${
      near.length
        ? `Did you mean ${quoteList(near)}?`
        : `Observables: ${quoteList(names) || 'none'}.`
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
