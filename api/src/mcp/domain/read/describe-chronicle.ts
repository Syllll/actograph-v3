import {
  diagnoseProtocolCorrespondence,
  getActiveRecordingElapsedMs,
  getCategoryGroup,
  hasMissingStopReading,
  hasOnlyAutomaticStart,
  isManualEntry,
  isRecordingActiveFromReadings,
  isRecordingPausedFromReadings,
  mergeGraphPreferences,
  ORIGINAL_READINGS_META_KEY,
  ReadingTypeEnum,
  resolveGraphColor,
  type IProtocolItem,
} from '@actograph/core';
import { describeGroups, GROUPS_KEY } from '../category-groups';
import { describeAnnotations, describeAnnotationTexts } from './annotations';
import {
  CategoryView,
  chronicleContentHash,
  ChronicleView,
  isComment,
} from './chronicle-view';
import {
  describeDrawing,
  describeGraphSettings,
  describeTarget,
} from './graph-settings';
import { assertFits, jsonSize, MAX_RESULT_BYTES } from './limits';
import { describeClock, formatDuration, timeFields } from './times';

const MAX_TEXT = 4_000;
const MAX_UNKNOWN_NAMES = 50;

/** Réponse de `get_chronicle`. */
export function describeChronicle(
  view: ChronicleView,
  now: Date,
): Record<string, unknown> {
  const { chronicle, clock } = view;
  const counts = countByName(view);
  const result: Record<string, unknown> = {
    id: view.id,
    name: chronicle.name,
    description: null,
    ...cutText('description', chronicle.description),
    type: chronicle.chronicleType,
    ...describeClock(clock),
    // Le chemin d'une vidéo décrit le poste de l'utilisateur : il n'est pas donné.
    hasVideo: chronicle.hasVideo,
    hasOriginalReadings: Boolean(chronicle.meta?.[ORIGINAL_READINGS_META_KEY]),
    createdAt: chronicle.createdAt.toISOString(),
    updatedAt: chronicle.updatedAt.toISOString(),
    recording: describeRecording(view, now),
    session: describeSession(view),
    readings: describeReadings(view),
    protocol: view.protocolReadable
      ? describeProtocol(view, counts, true)
      : { unreadable: true, categories: [] },
    contentHash: chronicleContentHash(chronicle),
    now: {
      instant: now.toISOString(),
      ...(clock.mode === 'calendar' && {
        local: timeFields(now.getTime(), clock).local,
      }),
    },
  };
  const graph = describeGraphSettings(chronicle.meta, clock);
  if (Object.keys(graph).length) result.graph = graph;
  const annotations = describeAnnotations(chronicle.meta, clock);
  // La synthèse et la légende sont comptées avant la liste.
  const texts = describeAnnotationTexts(chronicle.meta);
  const empty = { total: annotations.length, ...texts, items: [] };
  // Le protocole passe avant les textes : sans lui, l'IA ne peut rien écrire.
  if (
    view.protocolReadable &&
    jsonSize({ ...result, annotations: empty }) > MAX_RESULT_BYTES
  ) {
    result.protocol = {
      ...describeProtocol(view, counts, false),
      descriptionsOmitted: true,
      drawingOmitted: true,
    };
  }
  assertFits(
    { ...result, annotations: empty },
    'The protocol of this chronicle is too long to be returned whole. Use get_readings and get_statistics with the names the user gives you.',
  );
  // Marge pour la note ajoutée quand la liste est coupée.
  let room =
    MAX_RESULT_BYTES - 200 - jsonSize({ ...result, annotations: empty });
  const items: typeof annotations = [];
  for (const item of annotations) {
    room -= jsonSize(item) + 1;
    if (room < 0) break;
    items.push(item);
  }
  return {
    ...result,
    annotations: {
      total: annotations.length,
      ...texts,
      items,
      ...(items.length < annotations.length && {
        note: 'Only the first annotations are listed: the answer would be too large otherwise.',
      }),
    },
  };
}

function cutText(key: string, text: string | null | undefined) {
  if (!text) return {};
  return text.length <= MAX_TEXT
    ? { [key]: text }
    : { [key]: text.slice(0, MAX_TEXT), [`${key}Truncated`]: true };
}

function countByName({ readings }: ChronicleView): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { type, name } of readings) {
    if (type !== ReadingTypeEnum.DATA) continue;
    counts.set(name ?? '', (counts.get(name ?? '') ?? 0) + 1);
  }
  return counts;
}

function describeProtocol(
  view: ChronicleView,
  counts: ReadonlyMap<string, number>,
  /** Faux : ni descriptions ni réglages de tracé, pour tenir dans la réponse. */
  whole: boolean,
) {
  const text = (value: string | null | undefined) =>
    whole ? cutText('description', value) : {};
  const drawing = (item: IProtocolItem) => (whole ? describeDrawing(item) : {});
  // L'ordre du tableau est celui de l'écran ; le champ `order` enregistré peut
  // être périmé.
  const observables = ({ item: category, observables }: CategoryView) =>
    observables.map(({ item, name, stateEnd }, order) => ({
      id: item.id ?? null,
      name,
      order,
      color: resolveGraphColor(
        mergeGraphPreferences(category.graphPreferences, item.graphPreferences),
      ),
      ...drawing(item),
      ...text(item.description),
      readingCount: counts.get(name) ?? 0,
      ...(stateEnd && { marksStateEnd: true }),
    }));
  const groups = describeGroups(
    view.chronicle.meta?.[GROUPS_KEY],
    view.categories.map(({ item }) => item),
  );
  return {
    ...(groups.length && { groups }),
    categories: view.categories.map((category, order) => {
      const { item, name, kind } = category;
      const group = getCategoryGroup(item);
      return {
        id: item.id ?? null,
        name,
        kind,
        order,
        color: resolveGraphColor(item.graphPreferences),
        ...text(item.description),
        ...(group && { group }),
        ...(item.graphPreferences?.displayMode && {
          displayMode: item.graphPreferences.displayMode,
        }),
        ...drawing(item),
        ...(whole && describeTarget(item, view.items)),
        ...(item.graphPreferences?.visible === false && { hidden: true }),
        observables: observables(category),
      };
    }),
  };
}

function describeSession(view: ChronicleView) {
  const { bounds, clock, readings } = view;
  if (!bounds) return null;
  const started = readings.some(({ type }) => type === ReadingTypeEnum.START);
  const durationMs = bounds.endMs - bounds.startMs;
  return {
    start: timeFields(bounds.startMs, clock),
    end: timeFields(bounds.endMs, clock),
    // Sans marqueur, la borne est le premier ou le dernier relevé.
    startMarked: started,
    endMarked: !hasMissingStopReading(readings),
    sessionCount: readings.filter(({ type }) => type === ReadingTypeEnum.START)
      .length,
    durationMs,
    duration: formatDuration(durationMs),
  };
}

/**
 * Une saisie manuelle sans fin n'est pas un enregistrement en cours : il lui
 * manque seulement son relevé de fin.
 */
function describeRecording(view: ChronicleView, now: Date) {
  const { chronicle, readings } = view;
  if (!readings.length || hasOnlyAutomaticStart(chronicle, readings)) {
    return { state: 'not_started' };
  }
  if (!hasMissingStopReading(readings)) return { state: 'finished' };
  if (isManualEntry(chronicle) || !isRecordingActiveFromReadings(readings)) {
    return { state: 'end_missing' };
  }
  return {
    state: isRecordingPausedFromReadings(readings) ? 'paused' : 'recording',
    note: 'No end reading yet: either it is being recorded now, or it was left open.',
    ...(chronicle.mode === 'calendar' && {
      elapsedMs: getActiveRecordingElapsedMs(readings, now.getTime()),
    }),
  };
}

function describeReadings(view: ChronicleView) {
  const { readings, outside, clock } = view;
  const reasons: Record<string, number> = {};
  for (const reason of outside.values()) {
    reasons[reason] = (reasons[reason] ?? 0) + 1;
  }
  const byType: Record<string, number> = {};
  for (const { type } of readings) byType[type] = (byType[type] ?? 0) + 1;
  const observed = new Map<string, number>();
  const known = new Set(
    view.categories.flatMap(({ observables }) =>
      observables.map(({ name }) => name),
    ),
  );
  for (const [name, count] of countByName(view)) {
    if (!known.has(name) && !name.startsWith('#')) observed.set(name, count);
  }
  const unknown = [...observed].sort((a, b) => b[1] - a[1]);
  const { duplicateObservableNames } = diagnoseProtocolCorrespondence(
    [],
    view.items,
  );
  const time = (index: number) =>
    timeFields(readings[index].dateTime.getTime(), clock);
  const dataReadings = byType[ReadingTypeEnum.DATA] ?? 0;
  return {
    // Ce que l'utilisateur a noté, commentaires compris ; les marqueurs à part.
    dataReadings,
    markers: readings.length - dataReadings,
    byType,
    comments: readings.filter(isComment).length,
    first: readings.length ? time(0) : null,
    last: readings.length ? time(readings.length - 1) : null,
    excludedFromAnalysis: {
      count: outside.size,
      ...(outside.size && {
        reasons,
        note: 'These readings are outside the session (before its start, after its end or between two sessions): they appear neither in the graph nor in the statistics.',
      }),
    },
    ...(unknown.length && {
      unknownObservables: {
        count: unknown.reduce((sum, [, count]) => sum + count, 0),
        names: unknown
          .slice(0, MAX_UNKNOWN_NAMES)
          .map(([name, count]) => ({ name: name.slice(0, 200), count })),
        note: 'These names are not in the protocol: their readings are not counted in the statistics.',
      },
    }),
    ...(duplicateObservableNames.length && {
      duplicateObservableNames: duplicateObservableNames.slice(
        0,
        MAX_UNKNOWN_NAMES,
      ),
    }),
  };
}
