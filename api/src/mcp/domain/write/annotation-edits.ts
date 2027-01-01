/** Annotations ajoutées, modifiées ou retirées par l'IA, vérifiées ensemble. */
import {
  addAnnotation,
  ANNOTATION_LEGEND_NAME_MAX_LENGTH,
  ANNOTATION_SHAPES,
  ANNOTATION_TEXT_MAX_LENGTH,
  ANNOTATIONS_MAX_ITEMS,
  ANNOTATIONS_SUMMARY_MAX_LENGTH,
  AnnotationColor,
  AnnotationItem,
  AnnotationKind,
  AnnotationRow,
  AnnotationShape,
  AnnotationShow,
  AnnotationsLegend,
  isAnnotationOffset,
  removeAnnotation,
  resolveAnnotationStyle,
  setAnnotationLegendName,
  setAnnotationsSummary,
  updateAnnotation,
} from '@actograph/core';
import { quote } from '../read/names';
import { Clock, formatTime } from '../read/times';
import type { AnnotationsDraft } from './annotations-draft';
import type { InstantReader } from './instants';
import type { Problems } from './problems';
import { findCategory, findObservable, ProtocolDraft } from './protocol-draft';
import { cleanName, cleanText } from './text';

interface AnnotationInput {
  at?: string;
  to?: string;
  text?: string;
  /** Null : l'annotation ne vise plus aucune ligne. */
  category?: string | null;
  observable?: string;
  /** Lignes que couvre une zone, à la place de `category` et `observable`. */
  rows?: Array<{ category: string; observable?: string }>;
  show?: AnnotationShow;
  shape?: AnnotationShape;
  color?: AnnotationColor;
  hidden?: boolean;
  /** Place du cadre d'une note, ou hauteur d'une flèche. Null : celle par défaut. */
  offset?: { dx?: number; dy?: number } | null;
}

export interface AnnotationsInput {
  add?: Array<AnnotationInput & { kind: AnnotationKind }>;
  update?: Array<AnnotationInput & { id: string }>;
  remove?: string[];
  /** Faux : aucune annotation n'est montrée. */
  visible?: boolean;
  summary?: string;
  legend?: Partial<AnnotationsLegend>;
}

/** Assez pour un protocole lisible. `@actograph/core` en garde plus, puis coupe. */
export const MAX_ZONE_ROWS = 50;

/** Place de la bulle au-dessus de sa pointe, celle de l'application. */
const NOTE_OFFSET = { dx: 0, dy: -56 };

export interface AnnotationEditing {
  annotations: AnnotationsDraft;
  protocol: ProtocolDraft;
  /** Bornes de la séance ; null sans relevé : rien ne limite les instants. */
  bounds: { startMs: number; endMs: number } | null;
  clock: Clock;
  /** Null : le fuseau manque, ce défaut est déjà noté. */
  read: InstantReader | null;
  problems: Problems;
}

export function editAnnotations(
  {
    add = [],
    update = [],
    remove = [],
    visible,
    summary,
    legend,
  }: AnnotationsInput,
  { annotations, protocol, bounds, clock, read, problems }: AnnotationEditing,
) {
  if (annotations.state.readOnly) {
    problems.add({
      field: 'annotations',
      code: 'ANNOTATIONS_READ_ONLY',
      message:
        'annotations: they were written by a newer version of ActoGraph, so they cannot be changed here.',
    });
    return undefined;
  }
  const instant = (text: string | undefined, field: string) => {
    if (text === undefined || !read) return undefined;
    const ms = problems.try(field, () => read(text, field));
    if (ms === undefined) return undefined;
    if (!bounds || (ms >= bounds.startMs && ms <= bounds.endMs)) return ms;
    problems.add({
      field,
      code: 'OUTSIDE_SESSION',
      message: `${field}: ${quote(
        text,
      )} is outside the session, where the graph shows nothing. Send a time from ${formatTime(
        bounds.startMs,
        clock,
      )} to ${formatTime(bounds.endMs, clock)}.`,
    });
    return undefined;
  };
  const textOf = (text: string | undefined, field: string) => {
    if (text === undefined) return undefined;
    const clean = cleanText(text);
    if (clean && clean.length <= ANNOTATION_TEXT_MAX_LENGTH) return clean;
    problems.add({
      field,
      code: 'INVALID_TEXT',
      message: `${field}: send 1 to ${ANNOTATION_TEXT_MAX_LENGTH} characters${
        clean ? `; this text has ${clean.length}` : ''
      }.`,
    });
    return undefined;
  };
  /** La forme doit être une de celles de la sorte. */
  const checkShape = (
    kind: AnnotationKind,
    shape: AnnotationShape | undefined,
    field: string,
  ): boolean => {
    const shapes: readonly AnnotationShape[] = ANNOTATION_SHAPES[kind];
    if (shape === undefined || shapes.includes(shape)) return true;
    problems.add({
      field: `${field}.shape`,
      code: 'INVALID_SHAPE',
      message: `${field}.shape: a ${kind} cannot be ${quote(
        shape,
      )}. Use one of: ${shapes.join(', ')}.`,
    });
    return false;
  };
  /** Synthèse ou nom de légende ; "" efface. Undefined : refusé. */
  const writtenText = (
    text: string,
    max: number,
    field: string,
  ): string | undefined => {
    if (text.length <= max) return text;
    problems.add({
      field,
      code: 'INVALID_TEXT',
      message: `${field}: send at most ${max} characters; this text has ${text.length}.`,
    });
    return undefined;
  };
  const rowOf = (
    { category, observable }: Pick<AnnotationInput, 'category' | 'observable'>,
    at: string,
  ): AnnotationRow | undefined => {
    const home = category
      ? findCategory(protocol, category, `${at}.category`, problems)
      : undefined;
    if (observable === undefined) {
      return home && { category: home.name, categoryId: home.id };
    }
    const known = findObservable(
      protocol,
      observable,
      `${at}.observable`,
      problems,
      !home,
    );
    if (!known || (category && !home)) return undefined;
    const target =
      !home || known.category === home
        ? known
        : protocol
            .observables()
            .find(
              ({ name, category: other }) =>
                other === home && name === known.name,
            );
    if (!target) {
      problems.add({
        field: `${at}.observable`,
        code: 'UNKNOWN_OBSERVABLE',
        message: `${at}.observable: ${quote(known.name)} is in ${quote(
          known.category.name,
        )}, not in ${quote(home?.name ?? '')}.`,
      });
      return undefined;
    }
    return {
      category: target.category.name,
      categoryId: target.category.id,
      observable: target.name,
      observableId: target.item.id,
    };
  };
  /** `kind` absent : l'annotation est inconnue, ce défaut est déjà noté. */
  const rowsOf = (
    { rows, category, observable }: AnnotationInput,
    kind: AnnotationKind | undefined,
    at: string,
  ): AnnotationRow[] | undefined => {
    if (rows === undefined) return undefined;
    const field = `${at}.rows`;
    const refuse = (message: string, where = field) => {
      problems.add({
        field: where,
        code: 'INVALID_ROWS',
        message: `${where}: ${message}`,
      });
      return undefined;
    };
    if (kind === 'note') {
      return refuse(
        'a note points at one row. Send "category" and "observable" instead.',
      );
    }
    if (category !== undefined || observable !== undefined) {
      return refuse(
        'send either "rows", or "category" with "observable", not both.',
      );
    }
    if (!rows.length || rows.length > MAX_ZONE_ROWS) {
      return refuse(
        `send 1 to ${MAX_ZONE_ROWS} rows, not ${rows.length}. A zone goes from its highest row to its lowest.`,
      );
    }
    const covered = new Map<string, number>();
    const found = rows.flatMap((sent, index) => {
      const where = `${field}[${index}]`;
      const row = rowOf(sent, where);
      if (!row) return [];
      const key = JSON.stringify([row.categoryId, row.observableId]);
      const first = covered.get(key);
      if (first !== undefined) {
        refuse(`it is the same row as rows[${first}]. Keep one.`, where);
        return [];
      }
      covered.set(key, index);
      return [row];
    });
    return found.length === rows.length ? found : undefined;
  };
  /**
   * Décalage à écrire : ce qui n'est pas envoyé garde sa valeur. Une flèche n'a
   * qu'une hauteur ; une bande a toujours celle de ses lignes.
   */
  const offsetOf = (
    { offset, rows }: AnnotationInput,
    item: Pick<AnnotationItem, 'kind' | 'shape' | 'offset'>,
    at: string,
  ): { offset?: AnnotationItem['offset'] } | undefined => {
    if (offset === undefined) return {};
    const isNote = item.kind === 'note';
    if (offset === null) return { offset: isNote ? NOTE_OFFSET : undefined };
    const refusal = isNote
      ? null
      : resolveAnnotationStyle(item).shape === 'band'
      ? 'a "band" always has the height of its rows. Send "rows" to change it, or the shape "arrow" or "span".'
      : rows
      ? '"rows" already gives the height of the zone. Send one or the other.'
      : offset.dx
      ? '"dx" only moves the frame of a note. To move a zone in time, send "at" and "to".'
      : null;
    if (refusal) {
      problems.add({
        field: `${at}.offset`,
        code: 'INVALID_OFFSET',
        message: `${at}.offset: ${refusal}`,
      });
      return undefined;
    }
    const { dx, dy } = isAnnotationOffset(item.offset)
      ? item.offset
      : { dx: 0, dy: 0 };
    return {
      offset: {
        dx: isNote ? Math.round(offset.dx ?? dx) : 0,
        dy: Math.round(offset.dy ?? dy),
      },
    };
  };
  const checkZone = (
    { kind, at, to }: Pick<AnnotationItem, 'kind'> & Partial<AnnotationItem>,
    sentTo: boolean,
    field: string,
  ): boolean => {
    const problem =
      kind === 'note' && sentTo
        ? 'a note has one instant. Send a "zone" for a period, or remove "to".'
        : kind === 'zone' && to === undefined
        ? 'a zone needs "to", its end.'
        : kind === 'zone' && at !== undefined && to !== undefined && to <= at
        ? 'the end of a zone must be after its start.'
        : null;
    if (!problem) return true;
    problems.add({
      field: `${field}.to`,
      code: 'INVALID_ZONE',
      message: `${field}.to: ${problem}`,
    });
    return false;
  };

  const seen = new Set<string>();
  const known = (id: string, field: string): AnnotationItem | undefined => {
    const item = annotations.state.items.find((other) => other.id === id);
    if (item && !seen.has(id)) {
      seen.add(id);
      return item;
    }
    problems.add({
      field,
      code: item || seen.has(id) ? 'DUPLICATE_ID' : 'UNKNOWN_ANNOTATION',
      message:
        item || seen.has(id)
          ? `${field}: annotation ${quote(id)} is listed more than once.`
          : `${field}: this chronicle has no annotation ${quote(
              id,
            )}. Annotation ids come from get_chronicle.`,
    });
    return undefined;
  };

  remove.forEach((id, index) => {
    if (!known(id, `annotations.remove[${index}]`)) return;
    const result = removeAnnotation(annotations.state, id);
    if (result.ok) annotations.state = result.state;
  });

  update.forEach((input, index) => {
    const field = `annotations.update[${index}]`;
    const item = known(input.id, `${field}.id`);
    const at = instant(input.at, `${field}.at`);
    const to = instant(input.to, `${field}.to`);
    const text = textOf(input.text, `${field}.text`);
    const { category, observable, show, shape, color, hidden } = input;
    const rows = rowsOf(input, item?.kind, field);
    const row = input.rows ? undefined : rowOf(input, field);
    if (!item) return;
    const moved = offsetOf(input, { ...item, ...(shape && { shape }) }, field);
    const patch = {
      ...(at !== undefined && { at }),
      ...(to !== undefined && { to }),
      ...(text !== undefined && { text }),
      ...(show !== undefined && { show }),
      ...(shape !== undefined && { shape }),
      ...(color !== undefined && { color }),
      // Une clé à undefined est retirée : rien n'est écrit pour « visible ».
      ...(hidden !== undefined && { hidden: hidden || undefined }),
      ...((row ||
        (category === null && observable === undefined && !input.rows)) && {
        row,
      }),
      ...(rows && { rows }),
      ...moved,
    };
    if (Object.keys(input).length === 1) {
      problems.add({
        field,
        code: 'NOTHING_TO_CHANGE',
        message: `${field}: send what to change, such as "text" or "at".`,
      });
      return;
    }
    const shapeFits = checkShape(item.kind, shape, field);
    if (!checkZone({ ...item, ...patch }, input.to !== undefined, field)) {
      return;
    }
    if (!shapeFits || !moved) return;
    const result = updateAnnotation(annotations.state, item.id, patch);
    if (result.ok) annotations.state = result.state;
  });

  const addedIds: string[] = [];
  add.forEach((input, index) => {
    const field = `annotations.add[${index}]`;
    const { kind, show, shape, color, hidden } = input;
    const at = instant(input.at, `${field}.at`);
    const to = instant(input.to, `${field}.to`);
    const text = textOf(input.text, `${field}.text`);
    const rows = rowsOf(input, kind, field);
    const row = input.rows ? undefined : rowOf(input, field);
    const shapeFits = checkShape(kind, shape, field);
    const placed = offsetOf(
      input,
      { kind, shape, ...(kind === 'note' && { offset: NOTE_OFFSET }) },
      field,
    );
    // Une fin refusée est déjà signalée : ne pas la dire aussi manquante.
    const missing = input.to !== undefined && to === undefined;
    if (missing && kind === 'zone') return;
    if (!checkZone({ kind, at, to }, input.to !== undefined, field)) return;
    if (at === undefined || text === undefined || !shapeFits || !placed) {
      return;
    }
    const result = addAnnotation(annotations.state, {
      kind,
      at,
      ...(to !== undefined && { to }),
      ...(row && { row }),
      ...(rows && { rows }),
      text,
      ...(shape !== undefined && { shape }),
      ...(color !== undefined && { color }),
      ...(hidden && { hidden }),
      ...(kind === 'note' && { show: show ?? 'always', offset: NOTE_OFFSET }),
      ...placed,
    });
    if (result.ok) {
      annotations.state = result.state;
      addedIds.push(result.state.items[result.state.items.length - 1].id);
      return;
    }
    problems.add({
      field,
      code: 'TOO_MANY_ANNOTATIONS',
      message: `${field}: a chronicle can hold at most ${ANNOTATIONS_MAX_ITEMS} annotations. Remove some first.`,
    });
  });
  if (visible !== undefined) {
    annotations.state = { ...annotations.state, visible };
  }
  if (summary !== undefined) {
    const text = writtenText(
      cleanText(summary) ?? '',
      ANNOTATIONS_SUMMARY_MAX_LENGTH,
      'annotations.summary',
    );
    if (text !== undefined) {
      const result = setAnnotationsSummary(annotations.state, text);
      if (result.ok) annotations.state = result.state;
    }
  }
  for (const part of ['shapes', 'colors'] as const) {
    for (const [id, sent] of Object.entries(legend?.[part] ?? {})) {
      const name = writtenText(
        cleanName(sent),
        ANNOTATION_LEGEND_NAME_MAX_LENGTH,
        `annotations.legend.${part}.${id}`,
      );
      if (name === undefined) continue;
      const result = setAnnotationLegendName(annotations.state, part, id, name);
      if (result.ok) annotations.state = result.state;
    }
  }
  return { addedIds, updated: update.length, removed: remove.length };
}
