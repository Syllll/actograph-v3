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
  removeAnnotation,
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
  show?: AnnotationShow;
  shape?: AnnotationShape;
  color?: AnnotationColor;
  hidden?: boolean;
}

export interface AnnotationsInput {
  add?: Array<AnnotationInput & { kind: AnnotationKind }>;
  update?: Array<AnnotationInput & { id: string }>;
  remove?: string[];
  summary?: string;
  legend?: Partial<AnnotationsLegend>;
}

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
  { add = [], update = [], remove = [], summary, legend }: AnnotationsInput,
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
    { category, observable }: AnnotationInput,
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
    const row = rowOf(input, field);
    if (!item) return;
    const patch = {
      ...(at !== undefined && { at }),
      ...(to !== undefined && { to }),
      ...(text !== undefined && { text }),
      ...(show !== undefined && { show }),
      ...(shape !== undefined && { shape }),
      ...(color !== undefined && { color }),
      // Une clé à undefined est retirée : rien n'est écrit pour « visible ».
      ...(hidden !== undefined && { hidden: hidden || undefined }),
      ...((row || (category === null && observable === undefined)) && { row }),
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
    if (!shapeFits) return;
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
    const row = rowOf(input, field);
    const shapeFits = checkShape(kind, shape, field);
    // Une fin refusée est déjà signalée : ne pas la dire aussi manquante.
    const missing = input.to !== undefined && to === undefined;
    if (missing && kind === 'zone') return;
    if (!checkZone({ kind, at, to }, input.to !== undefined, field)) return;
    if (at === undefined || text === undefined || !shapeFits) return;
    const result = addAnnotation(annotations.state, {
      kind,
      at,
      ...(to !== undefined && { to }),
      ...(row && { row }),
      text,
      ...(shape !== undefined && { shape }),
      ...(color !== undefined && { color }),
      ...(hidden && { hidden }),
      ...(kind === 'note' && { show: show ?? 'always', offset: NOTE_OFFSET }),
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
