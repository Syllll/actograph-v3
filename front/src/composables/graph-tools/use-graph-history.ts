/**
 * Historique des actions faites sur le graphe de la chronique ouverte :
 * enveloppe réactive des fonctions pures de `@actograph/core`
 * (`graph-adjust/history.ts`). En mémoire, propre à cette fenêtre, vidé au
 * changement de chronique.
 *
 * Une seule écriture à la fois : les actions, les annulations et les
 * rétablissements passent par `runGraphWrite`, dans l'ordre des demandes.
 */
import { computed, effectScope, ref, shallowRef, toRaw, watch } from 'vue';
import { Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import {
  ANNOTATIONS_META_KEY,
  canRedo as coreCanRedo,
  canUndo as coreCanUndo,
  commitHistoryStep,
  createHistory,
  planHistoryStep,
  pushHistory,
  readAnnotations,
  reconcileAnnotationRows,
  type HistoryDirection,
  type HistoryEntry,
  type HistoryState,
  type IProtocolItem,
  type IReading as ICoreReading,
} from '@actograph/core';
import { v4 as uuidv4 } from 'uuid';
import { useObservation } from 'src/composables/use-observation';
import { usePlotEditingAvailability } from 'src/composables/use-plot-editing-availability';
import { applyObservationMetaPatch, bindObservationMeta } from './meta-patch';

export type HistoryRecord = Pick<HistoryEntry, 'label' | 'readings' | 'meta'>;
type ReadingsChange = NonNullable<HistoryEntry['readings']>;

const state = shallowRef<HistoryState>(createHistory());
const busy = ref(false);

let chain: Promise<unknown> = Promise.resolve();
let running = 0;

/** Exécute une écriture à son tour, après celles déjà demandées. Ne pas imbriquer. */
export function runGraphWrite<T>(task: () => Promise<T>): Promise<T> {
  running += 1;
  busy.value = true;
  const run = chain.then(task).finally(() => {
    running -= 1;
    busy.value = running > 0;
  });
  chain = run.catch(() => undefined);
  return run;
}

/** Ferme le message de la dernière action : il propose de l'annuler. */
let dismissFeedback: (() => void) | null = null;
export function setHistoryFeedback(dismiss: (() => void) | null): void {
  dismissFeedback?.();
  dismissFeedback = dismiss;
}

/** Enregistre tout de suite une action ; rend son identifiant. Réservé à une tâche de `runGraphWrite`. */
export function pushHistoryEntry(record: HistoryRecord): string {
  const id = uuidv4();
  setHistoryFeedback(null);
  state.value = pushHistory(state.value, { id, at: Date.now(), ...record });
  return id;
}

/** Identifiant de la prochaine action à annuler. */
export const lastHistoryEntryId = (): string | null =>
  state.value.entries[state.value.cursor - 1]?.id ?? null;

/** Rattache d'autres relevés à la dernière action, si c'est toujours `entryId`. */
export function amendHistoryEntry(entryId: string, change: ReadingsChange): void {
  const { entries, cursor, aliases } = state.value;
  if (lastHistoryEntryId() !== entryId) return;
  const amended = entries.map((entry): HistoryEntry => {
    if (entry.id !== entryId) return entry;
    const { before, after } = entry.readings ?? { before: [], after: [] };
    return { ...entry, readings: { before: [...before, ...change.before], after: [...after, ...change.after] } };
  });
  state.value = { entries: amended, cursor, aliases };
}

function reset(): void {
  setHistoryFeedback(null);
  state.value = createHistory();
}

let watching = false;
function resetOnChronicleChange(observation: ReturnType<typeof useObservation>): void {
  if (watching) return;
  watching = true;
  effectScope(true).run(() => {
    watch(() => observation.sharedState.currentObservation?.id, reset, { flush: 'sync' });
  });
}

/** Égalité de deux valeurs JSON, sans tenir compte de l'ordre des clés. */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => sameJson(left[key], right[key]));
}

export function useGraphHistory() {
  const { t } = useI18n();
  const observation = useObservation();
  const availability = usePlotEditingAvailability();
  bindObservationMeta(observation);
  resetOnChronicleChange(observation);

  const currentId = () => observation.sharedState.currentObservation?.id ?? null;
  const currentReadings = () => observation.readings.sharedState.currentReadings as unknown as ICoreReading[];
  const currentMeta = () => toRaw(observation.sharedState.currentObservation?.meta ?? {}) as Record<string, unknown>;
  const protocol = () =>
    (observation.protocol.sharedState.currentProtocol?._items ?? []) as unknown as IProtocolItem[];

  const writable = computed(() => availability.block.value !== 'locked');
  const canUndo = computed(() => writable.value && coreCanUndo(state.value));
  const canRedo = computed(() => writable.value && coreCanRedo(state.value));

  /** Contenu comparable des annotations : ni l'affichage, ni un simple renommage ne comptent. */
  const annotationsContent = (value: unknown) => {
    const { items, opaque } = reconcileAnnotationRows(
      readAnnotations({ [ANNOTATIONS_META_KEY]: value }), protocol()).state;
    return { items, opaque };
  };

  /** Vrai si une clé de `meta` n'a plus la valeur laissée par l'historique. */
  const isMetaStale = (entry: HistoryEntry, direction: HistoryDirection): boolean => {
    if (!entry.meta) return false;
    const expected = direction === 'undo' ? entry.meta.after : entry.meta.before;
    const meta = currentMeta();
    return Object.keys(expected).some((key) => (key === ANNOTATIONS_META_KEY
      ? !sameJson(annotationsContent(expected[key]), annotationsContent(meta[key]))
      : !sameJson(expected[key] ?? null, meta[key] ?? null)));
  };

  /** Masquer ou afficher les annotations n'est pas une action : l'affichage courant est gardé. */
  const keepVisibility = (patch: Record<string, unknown>): Record<string, unknown> => {
    const stored = currentMeta()[ANNOTATIONS_META_KEY];
    if (!(ANNOTATIONS_META_KEY in patch) || stored == null) return patch;
    const { visible } = readAnnotations(currentMeta());
    const value = patch[ANNOTATIONS_META_KEY] as Record<string, unknown> | null;
    if (value === null && visible) return patch;
    return { ...patch, [ANNOTATIONS_META_KEY]: { ...(value ?? { v: 1, items: [] }), visible } };
  };

  const step = async (direction: HistoryDirection, id: number): Promise<boolean> => {
    if (currentId() !== id || !writable.value) return false;
    const plan = planHistoryStep(state.value, direction, currentReadings());
    if (!plan.ok && plan.reason === 'empty') return false;
    if (!plan.ok || isMetaStale(plan.entry, direction)) {
      reset();
      Notify.create({ type: 'warning', message: t('graphTools.history.stale') });
      return false;
    }
    const { operations } = plan;
    // Le minuteur d'un enregistrement écrit dans les mêmes relevés.
    if (operations.length > 0 && availability.block.value === 'recording') {
      Notify.create({ type: 'warning', message: t('graphTools.blocked.recording') });
      return false;
    }
    const writeMeta = async () => {
      if (plan.metaPatch) await applyObservationMetaPatch(keepVisibility(plan.metaPatch));
    };
    try {
      if (operations.length === 0) await writeMeta();
      const { createdRefs } = operations.length > 0
        ? await observation.readings.methods.applyReadingsBatch(operations)
        : { createdRefs: {} };
      if (currentId() !== id) return false;
      setHistoryFeedback(null);
      // Relevés écrits : l'action est faite, même si `meta` échoue ensuite.
      state.value = commitHistoryStep(state.value, direction, createdRefs);
      if (operations.length > 0) await writeMeta();
      return true;
    } catch (error) {
      console.error('Graph history step failed:', error);
      Notify.create({ type: 'negative', message: t('graphTools.history.failed') });
      return false;
    }
  };

  const request = (direction: HistoryDirection): Promise<boolean> => {
    const id = currentId();
    if (id === null) return Promise.resolve(false);
    return runGraphWrite(() => step(direction, id));
  };

  const undoTo = async (cursor: number): Promise<void> => {
    const id = currentId();
    if (id === null) return;
    await runGraphWrite(async () => {
      while (state.value.cursor > Math.max(0, cursor)) {
        if (!(await step('undo', id))) return;
      }
    });
  };

  /**
   * Enregistre une action déjà appliquée. Pendant une annulation, elle attend
   * son tour : le curseur désigne encore l'action en cours d'annulation.
   */
  const record = (entry: HistoryRecord): void => {
    const id = currentId();
    if (running === 0) {
      pushHistoryEntry(entry);
      return;
    }
    void runGraphWrite(async () => {
      if (currentId() === id) pushHistoryEntry(entry);
    });
  };

  return {
    canUndo,
    canRedo,
    entries: computed(() => state.value.entries),
    cursor: computed(() => state.value.cursor),
    /** Une écriture est en cours ou en attente. */
    busy: computed(() => busy.value),
    record,
    undo: () => request('undo'),
    redo: () => request('redo'),
    /** Annule jusqu'à revenir à ce curseur (nombre d'actions encore faites). */
    undoTo,
    undoAll: () => undoTo(0),
    clear: reset,
  };
}
