/**
 * Lecture, écriture et modification des annotations. Voir `types.ts`.
 */
import { isRecord } from '../utils/is-record';
import { ANNOTATION_COLORS, ANNOTATION_SHAPES, type AnnotationColor, type AnnotationShape } from './style';
import {
  ANNOTATION_KINDS,
  ANNOTATION_ROWS_MAX,
  ANNOTATION_TEXT_MAX_LENGTH,
  ANNOTATIONS_MAX_ITEMS,
  ANNOTATIONS_META_KEY,
  ANNOTATIONS_VERSION,
  type AnnotationItem,
  type AnnotationKind,
  type AnnotationRow,
  type AnnotationShow,
  type AnnotationsLegend,
  type AnnotationsResult,
  type AnnotationsState,
} from './types';

/** Annotation à ajouter : sans identifiant, il est généré. */
export interface AnnotationDraft {
  id?: string;
  kind: AnnotationKind;
  at: number;
  to?: number;
  row?: AnnotationRow;
  rows?: AnnotationRow[];
  y?: number;
  text: string;
  show?: AnnotationShow;
  offset?: { dx: number; dy: number };
  shape?: AnnotationShape;
  color?: AnnotationColor;
  hidden?: boolean;
  [extra: string]: unknown;
}

const ID_PREFIX = 'a_';
const ID_LENGTH = 6;
const KNOWN_SHAPES: readonly unknown[] = Object.values(ANNOTATION_SHAPES).flat();
const KNOWN_COLORS: readonly unknown[] = ANNOTATION_COLORS;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

export function isAnnotationRow(value: unknown): value is AnnotationRow {
  return (
    isRecord(value) &&
    typeof value.category === 'string' &&
    isOptionalString(value.categoryId) &&
    isOptionalString(value.observable) &&
    isOptionalString(value.observableId)
  );
}

/**
 * Lignes que l'annotation vise : celles que couvre une zone, sinon sa ligne.
 * Une zone sans `rows` couvre toute la catégorie, même si `row` nomme un
 * observable. Ce qui n'est pas compris dans `rows` est ignoré.
 */
export function coveredRows({ kind, row, rows }: Pick<AnnotationItem, 'kind' | 'row' | 'rows'>): AnnotationRow[] {
  if (kind !== 'zone') return row ? [row] : [];
  const covered: AnnotationRow[] = Array.isArray(rows) ? (rows as unknown[]).filter(isAnnotationRow) : [];
  if (covered.length) return covered;
  if (!row) return [];
  const { observable: _observable, observableId: _observableId, ...category } = row;
  return [category];
}

/** Texte ramené à la longueur permise. */
export function truncateAnnotationText(text: string): string {
  if (text.length <= ANNOTATION_TEXT_MAX_LENGTH) return text;
  // Ne pas couper une paire de substitution (emoji) en deux.
  return text.slice(0, ANNOTATION_TEXT_MAX_LENGTH).replace(/[\uD800-\uDBFF]$/, '');
}

/** Affichage d'une note : toujours visible, sauf demande explicite. */
export function resolveAnnotationShow(show: unknown): AnnotationShow {
  return show === 'hover' ? 'hover' : 'always';
}

export function isAnnotationOffset(value: unknown): value is { dx: number; dy: number } {
  return isRecord(value) && isFiniteNumber(value.dx) && isFiniteNumber(value.dy);
}

/**
 * Élément compris, ou `null`. Seul le nécessaire est exigé : une valeur
 * facultative non comprise reste telle quelle. Un texte absent se lit vide.
 */
function understandItem(value: unknown): AnnotationItem | null {
  if (!isRecord(value)) return null;
  const { id, kind, at, to, row, text = '' } = value;
  if (typeof id !== 'string' || !id) return null;
  if (!(ANNOTATION_KINDS as readonly unknown[]).includes(kind)) return null;
  if (!isFiniteNumber(at) || typeof text !== 'string') return null;
  if (kind === 'zone' && !(isFiniteNumber(to) && to > at)) return null;
  if (row !== undefined && !isAnnotationRow(row)) return null;
  return { ...value, text } as AnnotationItem;
}

/**
 * Valeurs saisies, avant écriture : texte coupé à la longueur permise, affichage
 * inconnu ramené à « toujours », hauteur, décalage, forme et couleur invalides ignorés.
 * Des lignes couvertes donnent aussi `row`, la première.
 */
function sanitizeDraft<T extends Partial<AnnotationDraft>>(draft: T): T {
  const clean = { ...draft };
  if (typeof clean.text === 'string') clean.text = truncateAnnotationText(clean.text);
  if (clean.show !== undefined) clean.show = resolveAnnotationShow(clean.show);
  if (clean.y !== undefined && !isFiniteNumber(clean.y)) delete clean.y;
  if (clean.offset !== undefined && !isAnnotationOffset(clean.offset)) delete clean.offset;
  if (clean.shape !== undefined && !KNOWN_SHAPES.includes(clean.shape)) delete clean.shape;
  if (clean.color !== undefined && !KNOWN_COLORS.includes(clean.color)) delete clean.color;
  if (clean.rows !== undefined) {
    const given: AnnotationRow[] = Array.isArray(clean.rows) ? (clean.rows as unknown[]).filter(isAnnotationRow) : [];
    // La première et la dernière donnent la hauteur : une liste trop longue perd son milieu.
    const rows = given.length > ANNOTATION_ROWS_MAX
      ? [...given.slice(0, ANNOTATION_ROWS_MAX - 1), given[given.length - 1]!] : given;
    if (rows.length) Object.assign(clean, { rows, row: rows[0] });
    else delete clean.rows;
  }
  return clean;
}

/** `id`, suivi de « -2 », « -3 »… s'il est déjà pris : la même liste donne toujours les mêmes identifiants. */
function uniqueId(id: string, taken: ReadonlySet<string>): string {
  let index = 2;
  while (taken.has(`${id}-${index}`)) index += 1;
  return `${id}-${index}`;
}

/** Noms lisibles d'une partie de la légende ; le reste est ignoré. */
function readNames(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''));
}

function readLegend(value: unknown): AnnotationsLegend {
  const legend = isRecord(value) ? value : {};
  return { ...legend, shapes: readNames(legend.shapes), colors: readNames(legend.colors) };
}

/** Vrai s'il y a un nom, ou un champ non compris à garder. */
const hasLegend = ({ shapes, colors, ...extra }: AnnotationsLegend): boolean =>
  [shapes, colors, extra].some((part) => Object.keys(part).length > 0);

/**
 * Ne lève jamais d'exception : une valeur absente ou invalide donne l'état vide.
 * Une annotation dont l'identifiant est déjà pris en reçoit un autre, stable d'une
 * lecture à l'autre.
 */
export function readAnnotations(meta: unknown): AnnotationsState {
  const stored = isRecord(meta) ? meta[ANNOTATIONS_META_KEY] : undefined;
  const container = isRecord(stored) ? stored : {};
  const { v, visible, items: list, summary, legend, ...extra } = container;
  const version = isFiniteNumber(v) ? v : ANNOTATIONS_VERSION;
  const elements: unknown[] = Array.isArray(list) ? list : [];

  const items: AnnotationItem[] = [];
  const opaque: unknown[] = [];
  const taken = new Set(elements.flatMap((element) =>
    (isRecord(element) && typeof element.id === 'string' ? [element.id] : [])));
  const read = new Set<string>();
  for (const element of elements) {
    const item = understandItem(element);
    if (!item) {
      opaque.push(element);
      continue;
    }
    if (read.has(item.id)) {
      item.id = uniqueId(item.id, taken);
      taken.add(item.id);
    }
    read.add(item.id);
    items.push(item);
  }

  return {
    v: version,
    visible: typeof visible === 'boolean' ? visible : true,
    items,
    summary: typeof summary === 'string' ? summary : '',
    legend: readLegend(legend),
    opaque,
    extra,
    readOnly: version > ANNOTATIONS_VERSION,
  };
}

/** Valeur à écrire dans `meta.annotations`. Synthèse et légende vides ne sont pas écrites. */
export function writeAnnotations(state: AnnotationsState): Record<string, unknown> {
  return {
    ...state.extra,
    v: state.v,
    visible: state.visible,
    items: [...state.items, ...state.opaque],
    ...(state.summary ? { summary: state.summary } : {}),
    ...(hasLegend(state.legend) ? { legend: state.legend } : {}),
  };
}

/** Identifiants déjà pris, y compris par les éléments non compris. */
function usedIds(state: AnnotationsState): Set<string> {
  const ids = new Set(state.items.map((item) => item.id));
  for (const element of state.opaque) {
    if (isRecord(element) && typeof element.id === 'string') ids.add(element.id);
  }
  return ids;
}

/** Identifiant court (`a_` et base 36) absent de `existing`. */
export function generateAnnotationId(
  existing: ReadonlySet<string>,
  random: () => number = Math.random,
): string {
  let id: string;
  do {
    const value = Math.floor(random() * 36 ** ID_LENGTH);
    id = ID_PREFIX + value.toString(36).padStart(ID_LENGTH, '0');
  } while (existing.has(id));
  return id;
}

/** Ajoute l'annotation à la fin de `items`. */
export function addAnnotation(
  state: AnnotationsState,
  draft: AnnotationDraft,
  options: { random?: () => number } = {},
): AnnotationsResult {
  if (state.readOnly) return { ok: false, error: 'read-only' };
  if (state.items.length >= ANNOTATIONS_MAX_ITEMS) return { ok: false, error: 'limit-reached' };
  const ids = usedIds(state);
  if (draft.id !== undefined && ids.has(draft.id)) return { ok: false, error: 'invalid' };
  const item = understandItem({ ...sanitizeDraft(draft), id: draft.id ?? generateAnnotationId(ids, options.random) });
  if (!item) return { ok: false, error: 'invalid' };
  return { ok: true, state: { ...state, items: [...state.items, item] } };
}

/**
 * Modifie une annotation. Une clé de `patch` à `undefined` est retirée ; les
 * valeurs que `patch` ne donne pas sont gardées telles quelles, même non comprises.
 * Donner `row` seule remplace les lignes couvertes ; donner `rows` met la zone à
 * leur hauteur, donc retire sa hauteur libre (`offset`, `y`).
 */
export function updateAnnotation(
  state: AnnotationsState,
  id: string,
  patch: Partial<AnnotationDraft>,
): AnnotationsResult {
  if (state.readOnly) return { ok: false, error: 'read-only' };
  const current = state.items.find((item) => item.id === id);
  if (!current) return { ok: false, error: 'unknown-annotation' };
  const { rows: _rows, ...withoutRows } = current;
  const { offset: _offset, y: _y, ...withoutHeight } = current;
  const clean = sanitizeDraft(patch);
  const base = clean.rows ? withoutHeight : 'row' in patch ? withoutRows : current;
  const merged: Record<string, unknown> = { ...base, ...clean, id };
  for (const key of Object.keys(patch)) {
    if (merged[key] === undefined) delete merged[key];
  }
  const next = understandItem(merged);
  if (!next) return { ok: false, error: 'invalid' };
  return { ok: true, state: { ...state, items: state.items.map((item) => (item === current ? next : item)) } };
}

export function removeAnnotation(state: AnnotationsState, id: string): AnnotationsResult {
  if (state.readOnly) return { ok: false, error: 'read-only' };
  const items = state.items.filter((item) => item.id !== id);
  if (items.length === state.items.length) return { ok: false, error: 'unknown-annotation' };
  return { ok: true, state: { ...state, items } };
}

/**
 * Annotations d'une chronique fusionnée : toutes celles des sources, même au-delà
 * du plafond d'ajout. `itemIds` donne, pour les catégories et les observables de
 * la source, leur identifiant dans le protocole fusionné ; un identifiant sans
 * correspondance est retiré, et `reconcileAnnotationRows` retrouve la ligne par
 * son nom. Les synthèses se suivent ; deux noms différents pour une même forme
 * ou couleur : le premier l'emporte.
 */
export function mergeAnnotations(
  sources: ReadonlyArray<{ state: AnnotationsState; itemIds?: ReadonlyMap<string, string> }>,
  options: { random?: () => number } = {},
): AnnotationsState {
  const states = sources.map((source) => source.state);
  const annotated = states.filter((state) => state.items.length || state.opaque.length);
  const version = Math.max(ANNOTATIONS_VERSION, ...states.map((state) => state.v));
  const reserved = new Set(states.flatMap((state) => [...usedIds(state)]));
  const taken = new Set<string>();
  const items: AnnotationItem[] = [];

  for (const { state, itemIds } of sources) {
    for (const source of state.items) {
      const item: AnnotationItem = { ...source };
      if (item.row) item.row = mapRowIds(item.row, itemIds);
      if (Array.isArray(item.rows)) {
        item.rows = item.rows.map((row: unknown) => (isAnnotationRow(row) ? mapRowIds(row, itemIds) : row) as AnnotationRow);
      }
      if (taken.has(item.id)) item.id = generateAnnotationId(reserved, options.random);
      taken.add(item.id);
      reserved.add(item.id);
      items.push(item);
    }
  }

  return {
    v: version,
    visible: !annotated.length || annotated.some((state) => state.visible),
    items,
    summary: [...new Set(states.map((state) => state.summary).filter(Boolean))].join('\n\n'),
    legend: {
      ...Object.assign({}, ...states.map((state) => state.legend).reverse()),
      shapes: Object.assign({}, ...states.map((state) => state.legend.shapes).reverse()),
      colors: Object.assign({}, ...states.map((state) => state.legend.colors).reverse()),
    },
    opaque: states.flatMap((state) => state.opaque),
    // En cas de clé commune, la première source l'emporte.
    extra: Object.assign({}, ...states.map((state) => state.extra).reverse()),
    readOnly: version > ANNOTATIONS_VERSION,
  };
}

function mapRowIds(row: AnnotationRow, itemIds: ReadonlyMap<string, string> | undefined): AnnotationRow {
  const mapped = { ...row };
  for (const key of ['categoryId', 'observableId'] as const) {
    const id = row[key];
    const target = id === undefined ? undefined : itemIds?.get(id);
    if (target === undefined) delete mapped[key];
    else mapped[key] = target;
  }
  return mapped;
}
