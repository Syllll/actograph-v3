/**
 * Historique des actions faites sur le graphe de la chronique ouverte :
 * enveloppe réactive des fonctions pures de `@actograph/core`
 * (`graph-adjust/history.ts`). En mémoire, propre à cette fenêtre, vidé au
 * changement de chronique.
 *
 * Une seule écriture à la fois : les actions, les annulations et les
 * rétablissements passent par `runGraphWrite`, dans l'ordre des demandes.
 *
 * Un pas écrit les relevés, puis les annotations. Si la seconde écriture
 * échoue, elle est gardée et rejouée (`settlePendingMeta`) : aucune autre
 * écriture du graphe ne part avant qu'elle ait réussi.
 */
import { computed, effectScope, shallowRef, toRaw, watch } from 'vue';
import { Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import {
  aliasHistoryRefs,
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

type HistoryRecord = Pick<HistoryEntry, 'label' | 'readings' | 'meta'>;
type ReadingsChange = NonNullable<HistoryEntry['readings']>;

/** Délai avant de rejouer une écriture d'annotations en attente. */
const META_RETRY_MS = 5000;

const state = shallowRef<HistoryState>(createHistory());

let chain: Promise<unknown> = Promise.resolve();

/** Exécute une écriture à son tour, après celles déjà demandées. Ne pas imbriquer. */
export function runGraphWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task);
  chain = run.catch(() => undefined);
  return run;
}

/** Écriture d'annotations qu'un pas déjà fait n'a pas pu enregistrer. */
let pendingMeta: (() => Promise<void>) | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

const retryPendingMeta = () => { void runGraphWrite(settlePendingMeta); };

function setPendingMeta(write: (() => Promise<void>) | null): void {
  if (retryTimer !== null) clearTimeout(retryTimer);
  window.removeEventListener('online', retryPendingMeta);
  pendingMeta = write;
  retryTimer = write && setTimeout(retryPendingMeta, META_RETRY_MS);
  if (write) window.addEventListener('online', retryPendingMeta);
}

/**
 * Rejoue l'écriture d'annotations en attente. Faux si elle échoue encore :
 * rien d'autre ne doit être écrit. Réservé à une tâche de `runGraphWrite`.
 */
export async function settlePendingMeta(): Promise<boolean> {
  const write = pendingMeta;
  if (!write) return true;
  try {
    await write();
    if (pendingMeta === write) setPendingMeta(null);
    return true;
  } catch (error) {
    console.error('Annotations are still waiting to be saved:', error);
    // `null` : chronique fermée entre-temps.
    if (pendingMeta === write) setPendingMeta(write);
    return false;
  }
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

/**
 * Un relevé inscrit sous `tmp:` a pu recevoir son identifiant : l'historique
 * doit le savoir avant qu'une écriture ne le supprime.
 */
export function followSavedReadings(readings: readonly ICoreReading[]): void {
  const { entries, aliases } = state.value;
  const local = new Set(entries
    .flatMap((entry) => [...(entry.readings?.before ?? []), ...(entry.readings?.after ?? [])])
    .map(({ ref }) => ref)
    .filter((ref) => ref.startsWith('tmp:') && !(ref in aliases)));
  if (local.size === 0) return;
  state.value = aliasHistoryRefs(state.value, Object.fromEntries(readings
    .filter(({ id, tempId }) => id != null && local.has(`tmp:${tempId}`))
    .map(({ id, tempId }) => [`tmp:${tempId}`, `id:${id}`])));
}

/** Identifiant de la prochaine action à annuler. */
export const lastHistoryEntryId = (): string | null =>
  state.value.entries[state.value.cursor - 1]?.id ?? null;

/** Rattache d'autres relevés à la dernière action. Faux, sans rien changer, si ce n'est plus `entryId`. */
export function amendHistoryEntry(entryId: string, change: ReadingsChange): boolean {
  if (lastHistoryEntryId() !== entryId) return false;
  const entries = state.value.entries.map((entry): HistoryEntry => {
    if (entry.id !== entryId) return entry;
    const { before, after } = entry.readings ?? { before: [], after: [] };
    return { ...entry, readings: { before: [...before, ...change.before], after: [...after, ...change.after] } };
  });
  state.value = { ...state.value, entries };
  return true;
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
    watch(() => observation.sharedState.currentObservation?.id, () => {
      reset();
      setPendingMeta(null);
    }, { flush: 'sync' });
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
    const { items, opaque, summary, legend } = reconcileAnnotationRows(
      readAnnotations({ [ANNOTATIONS_META_KEY]: value }), protocol()).state;
    return { items, opaque, summary, legend };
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
    if (!(await settlePendingMeta())) {
      if (currentId() === id) Notify.create({ type: 'warning', message: t('graphTools.history.annotationsPending') });
      return false;
    }
    if (currentId() !== id || !writable.value) return false;
    followSavedReadings(currentReadings());
    const plan = planHistoryStep(state.value, direction, currentReadings());
    if (!plan.ok && plan.reason === 'empty') return false;
    if (!plan.ok || isMetaStale(plan.entry, direction)) {
      reset();
      Notify.create({ type: 'warning', message: t('graphTools.history.stale') });
      return false;
    }
    const { operations, metaPatch } = plan;
    // Le minuteur d'un enregistrement écrit dans les mêmes relevés.
    if (operations.length > 0 && availability.block.value === 'recording') {
      Notify.create({ type: 'warning', message: t('graphTools.blocked.recording') });
      return false;
    }
    const writeMeta = async () => {
      if (metaPatch) await applyObservationMetaPatch(keepVisibility(metaPatch));
    };
    let createdRefs: Record<string, string> = {};
    try {
      if (operations.length > 0) {
        ({ createdRefs } = await observation.readings.methods.applyReadingsBatch(operations));
      } else await writeMeta();
    } catch (error) {
      console.error('Graph history step failed:', error);
      if (currentId() === id) Notify.create({ type: 'negative', message: t('graphTools.history.failed') });
      return false;
    }
    if (currentId() !== id) return false;
    setHistoryFeedback(null);
    state.value = commitHistoryStep(state.value, direction, createdRefs);
    if (operations.length === 0) return true;
    try {
      await writeMeta();
    } catch (error) {
      console.error('Annotations could not follow a history step:', error);
      if (currentId() !== id) return true;
      setPendingMeta(writeMeta);
      Notify.create({ type: 'warning', message: t(`graphTools.history.annotationsDelayed.${direction}`) });
    }
    return true;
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

  return {
    canUndo,
    canRedo,
    entries: computed(() => state.value.entries),
    cursor: computed(() => state.value.cursor),
    undo: () => request('undo'),
    redo: () => request('redo'),
    /** Annule jusqu'à revenir à ce curseur (nombre d'actions encore faites). */
    undoTo,
    undoAll: () => undoTo(0),
  };
}
