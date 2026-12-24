/**
 * Lecture, écriture et modification des annotations. Voir `types.ts`.
 */
import {
  ANNOTATION_KINDS,
  ANNOTATION_TEXT_MAX_LENGTH,
  ANNOTATIONS_MAX_ITEMS,
  ANNOTATIONS_META_KEY,
  ANNOTATIONS_VERSION,
  type AnnotationItem,
  type AnnotationKind,
  type AnnotationRow,
  type AnnotationShow,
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
  y?: number;
  text: string;
  show?: AnnotationShow;
  offset?: { dx: number; dy: number };
  [extra: string]: unknown;
}

const ID_PREFIX = 'a_';
const ID_LENGTH = 6;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function isRow(value: unknown): value is AnnotationRow {
  return (
    isRecord(value) &&
    typeof value.category === 'string' &&
    isOptionalString(value.categoryId) &&
    isOptionalString(value.observable) &&
    isOptionalString(value.observableId)
  );
}

function truncateText(text: string): string {
  if (text.length <= ANNOTATION_TEXT_MAX_LENGTH) return text;
  // Ne pas couper une paire de substitution (emoji) en deux.
  return text.slice(0, ANNOTATION_TEXT_MAX_LENGTH).replace(/[\uD800-\uDBFF]$/, '');
}

/**
 * Élément normalisé, ou `null` s'il n'est pas compris. Les valeurs par défaut
 * ne sont pas écrites : un élément valide ressort tel qu'il est entré.
 */
function normalizeItem(value: unknown): AnnotationItem | null {
  if (!isRecord(value)) return null;
  const { id, kind, at, to, row, text = '' } = value;
  if (typeof id !== 'string' || !id) return null;
  if (!(ANNOTATION_KINDS as readonly unknown[]).includes(kind)) return null;
  if (!isFiniteNumber(at) || typeof text !== 'string') return null;
  if (kind === 'zone' && !(isFiniteNumber(to) && to > at)) return null;
  if (row !== undefined && !isRow(row)) return null;

  const item = { ...value, text: truncateText(text) } as AnnotationItem;
  if (item.show !== undefined && item.show !== 'hover') item.show = 'always';
  if (item.y !== undefined && !isFiniteNumber(item.y)) delete item.y;
  const offset: unknown = item.offset;
  if (offset !== undefined && !(isRecord(offset) && isFiniteNumber(offset.dx) && isFiniteNumber(offset.dy))) {
    delete item.offset;
  }
  return item;
}

/** Ne lève jamais d'exception : une valeur absente ou invalide donne l'état vide. */
export function readAnnotations(meta: unknown): AnnotationsState {
  const stored = isRecord(meta) ? meta[ANNOTATIONS_META_KEY] : undefined;
  const container = isRecord(stored) ? stored : {};
  const { v, visible, items: elements, ...extra } = container;
  const version = isFiniteNumber(v) ? v : ANNOTATIONS_VERSION;

  const items: AnnotationItem[] = [];
  const opaque: unknown[] = [];
  const ids = new Set<string>();
  for (const element of Array.isArray(elements) ? elements : []) {
    const item = normalizeItem(element);
    // Un identifiant en double rendrait la modification ambiguë.
    if (item && !ids.has(item.id)) {
      ids.add(item.id);
      items.push(item);
    } else {
      opaque.push(element);
    }
  }

  return {
    v: version,
    visible: typeof visible === 'boolean' ? visible : true,
    items,
    opaque,
    extra,
    readOnly: version > ANNOTATIONS_VERSION,
  };
}

/** Valeur à écrire dans `meta.annotations`. */
export function writeAnnotations(state: AnnotationsState): Record<string, unknown> {
  return {
    ...state.extra,
    v: state.v,
    visible: state.visible,
    items: [...state.items, ...state.opaque],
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
  const item = normalizeItem({ ...draft, id: draft.id ?? generateAnnotationId(ids, options.random) });
  if (!item) return { ok: false, error: 'invalid' };
  return { ok: true, state: { ...state, items: [...state.items, item] } };
}

/** Modifie une annotation. Une clé de `patch` à `undefined` est retirée. */
export function updateAnnotation(
  state: AnnotationsState,
  id: string,
  patch: Partial<AnnotationDraft>,
): AnnotationsResult {
  if (state.readOnly) return { ok: false, error: 'read-only' };
  const current = state.items.find((item) => item.id === id);
  if (!current) return { ok: false, error: 'unknown-annotation' };
  const merged: Record<string, unknown> = { ...current, ...patch, id };
  for (const key of Object.keys(patch)) {
    if (merged[key] === undefined) delete merged[key];
  }
  const next = normalizeItem(merged);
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
 * Annotations d'une chronique fusionnée. Les identifiants de ligne sont retirés
 * (le protocole fusionné en a d'autres) : réconcilier ensuite par nom. Au-delà
 * du plafond, les premières sont gardées.
 */
export function mergeAnnotations(
  sources: ReadonlyArray<{ state: AnnotationsState; shiftMs?: number }>,
  options: { random?: () => number } = {},
): AnnotationsState {
  const states = sources.map((source) => source.state);
  const annotated = states.filter((state) => state.items.length || state.opaque.length);
  const version = Math.max(ANNOTATIONS_VERSION, ...states.map((state) => state.v));
  const reserved = new Set(states.flatMap((state) => [...usedIds(state)]));
  const taken = new Set<string>();
  const items: AnnotationItem[] = [];

  for (const { state, shiftMs = 0 } of sources) {
    for (const source of state.items) {
      if (items.length >= ANNOTATIONS_MAX_ITEMS) break;
      const item: AnnotationItem = { ...source, at: source.at + shiftMs };
      if (item.to !== undefined) item.to += shiftMs;
      if (item.row) {
        const row = { ...item.row };
        delete row.categoryId;
        delete row.observableId;
        item.row = row;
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
    opaque: states.flatMap((state) => state.opaque),
    // En cas de clé commune, la première source l'emporte.
    extra: Object.assign({}, ...states.map((state) => state.extra).reverse()),
    readOnly: version > ANNOTATIONS_VERSION,
  };
}
