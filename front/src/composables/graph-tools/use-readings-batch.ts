/**
 * Le seul chemin d'écriture des ajustements faits sur le graphe et dans les
 * éditeurs de plage et d'événement. Un appel à `commit` est une action : un lot
 * de relevés, les annotations qui le suivent, une entrée d'historique, un
 * message avec « Annuler ».
 *
 * Le lot est planifié à son tour dans la file des écritures, sur les relevés
 * du moment, tous enregistrés : un geste fait pendant une écriture lente part
 * de son résultat.
 *
 * Pour un type dont l'origine est gardée, la copie des relevés est enregistrée
 * avant le premier lot ; si elle échoue, rien n'est écrit.
 */
import { toRaw } from 'vue';
import { Notify, type QNotifyAction } from 'quasar';
import { useI18n } from 'vue-i18n';
import {
  ANNOTATIONS_META_KEY,
  buildReadingsChange,
  followObservableChange,
  followReadingMove,
  freezeOriginalReadings,
  getReadingRef,
  ORIGINAL_READINGS_META_KEY,
  readAnnotations,
  ReadingTypeEnum,
  reconcileAnnotationRows,
  resolveGraphEditingPolicy,
  summarizeBatch,
  writeAnnotations,
  type AdjustFollow,
  type AdjustSummary,
  type HistoryEntry,
  type IProtocolItem,
  type IReading as ICoreReading,
  type ReadingBatchOperation,
} from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { usePlotEditingAvailability } from 'src/composables/use-plot-editing-availability';
import { adoptServerMetaKey, applyObservationMetaPatch } from './meta-patch';
import { useAdjustSummaryText } from './use-adjust-summary-text';
import {
  amendHistoryEntry,
  followSavedReadings,
  lastHistoryEntryId,
  pushHistoryEntry,
  runGraphWrite,
  setHistoryFeedback,
  settlePendingMeta,
  useGraphHistory,
} from './use-graph-history';

const FEEDBACK_TIMEOUT_MS = 6000;

export interface ReadingsBatchAction {
  operations: ReadingBatchOperation[];
  summary: AdjustSummary;
  /** Ce que les annotations doivent suivre, dans l'ordre d'application. */
  follow?: AdjustFollow[];
  /** Sans message de réussite : l'éditeur qui écrit montre déjà le résultat. */
  silent?: boolean;
}

/**
 * Lot à écrire, calculé sur les relevés du moment ; `null` s'il est refusé (la
 * raison est alors déjà affichée). Peut être appelé deux fois pour une action.
 */
export type ReadingsBatchPlanner = () => ReadingsBatchAction | null;

export interface CommitResult {
  /** Les relevés sont dans l'état voulu. Faux : rien n'a été écrit, l'erreur est affichée. */
  ok: boolean;
  /** Entrée d'historique créée, `null` si rien n'a été écrit ou ne peut être annulé. */
  entryId: string | null;
}
const REFUSED: CommitResult = { ok: false, entryId: null };
const DONE: CommitResult = { ok: true, entryId: null };

/** Chroniques dont l'écriture de la copie d'origine a échoué : le serveur l'a peut-être reçue. */
const uncertainOriginals = new Set<number>();

export function useReadingsBatch() {
  const { t } = useI18n();
  const observation = useObservation();
  const availability = usePlotEditingAvailability();
  const history = useGraphHistory();
  const { summaryText } = useAdjustSummaryText();

  const currentId = () => observation.sharedState.currentObservation?.id ?? null;
  const currentMeta = () => toRaw(observation.sharedState.currentObservation?.meta ?? {}) as Record<string, unknown>;
  /** Copie des relevés courants : les objets affichés peuvent changer pendant l'écriture. */
  const snapshotReadings = (): ICoreReading[] => observation.readings.sharedState.currentReadings
    .map((reading) => ({ ...toRaw(reading), dateTime: new Date(reading.dateTime) }) as unknown as ICoreReading);

  /** La copie d'origine est attendue et n'existe pas. */
  const lacksOriginal = (): boolean =>
    resolveGraphEditingPolicy(observation.sharedState.currentObservation).keepOriginal
    // Présence de la clé, pas sa lecture : une copie abîmée ne doit pas être remplacée.
    && currentMeta()[ORIGINAL_READINGS_META_KEY] == null;

  /** Enregistre la copie d'origine. Faux si ce n'est pas possible. */
  const keepOriginal = async (id: number): Promise<boolean> => {
    try {
      if (uncertainOriginals.has(id)) {
        const kept = await adoptServerMetaKey(ORIGINAL_READINGS_META_KEY);
        uncertainOriginals.delete(id);
        if (kept) return true;
        if (currentId() !== id) return false;
      }
      uncertainOriginals.add(id);
      await applyObservationMetaPatch({
        [ORIGINAL_READINGS_META_KEY]: freezeOriginalReadings(snapshotReadings(), new Date()),
      });
      uncertainOriginals.delete(id);
      return true;
    } catch (error) {
      console.error('Failed to keep the original readings:', error);
      if (currentId() === id) Notify.create({ type: 'negative', message: t('graphTools.original.keepFailed') });
      return false;
    }
  };

  /** Fait suivre les annotations. Rend les valeurs avant et après, `undefined` si rien ne change. */
  const followWithAnnotations = async (follow: readonly AdjustFollow[]): Promise<HistoryEntry['meta']> => {
    if (follow.length === 0) return undefined;
    const before = toRaw(currentMeta()[ANNOTATIONS_META_KEY]);
    const protocol = (observation.protocol.sharedState.currentProtocol?._items ?? []) as unknown as IProtocolItem[];
    let { state } = reconcileAnnotationRows(readAnnotations(currentMeta()), protocol);
    let changed = false;
    for (const change of follow) {
      const next = change.kind === 'move' ? followReadingMove(state, change) : followObservableChange(state, change);
      state = next.state;
      changed ||= next.changed;
    }
    if (!changed) return undefined;
    const after = writeAnnotations(reconcileAnnotationRows(state, protocol).state);
    try {
      await applyObservationMetaPatch({ [ANNOTATIONS_META_KEY]: after });
    } catch (error) {
      console.error('Failed to move annotations with their readings:', error);
      Notify.create({ type: 'warning', message: t('graphTools.feedback.annotationsFailed') });
      return undefined;
    }
    return { before: { [ANNOTATIONS_META_KEY]: before ?? undefined }, after: { [ANNOTATIONS_META_KEY]: after } };
  };

  const showFeedback = (entryId: string, summary: AdjustSummary) => {
    const dismiss = Notify.create({
      message: summaryText(summary),
      color: 'grey-9',
      textColor: 'white',
      timeout: FEEDBACK_TIMEOUT_MS,
      // En bas, il couvrirait la réglette de temps.
      position: 'top',
      classes: 'graph-adjust-feedback',
      attrs: { 'data-testid': 'graph-adjust-feedback' },
      actions: [{
        label: t('graphTools.undo'),
        color: 'white',
        noCaps: true,
        'data-testid': 'graph-adjust-feedback-undo',
        // Le message ne propose que sa propre action.
        handler: () => { if (lastHistoryEntryId() === entryId) void history.undo(); },
      } as QNotifyAction],
    });
    setHistoryFeedback(dismiss);
  };

  const write = async (plan: ReadingsBatchPlanner, id: number): Promise<CommitResult> => {
    const blocked = () => currentId() !== id
      || availability.block.value === 'locked' || availability.block.value === 'recording';
    if (blocked()) return REFUSED;
    if (!(await settlePendingMeta())) {
      if (currentId() === id) Notify.create({ type: 'warning', message: t('graphTools.history.annotationsPending') });
      return REFUSED;
    }
    const failed = (error: unknown): CommitResult => {
      console.error('Readings batch failed:', error);
      if (currentId() === id) Notify.create({ type: 'negative', message: t('graphTools.feedback.saveFailed') });
      return REFUSED;
    };
    try {
      await observation.readings.methods.settleReadings();
    } catch (error) {
      return failed(error);
    }
    if (blocked()) return REFUSED;

    let action = plan();
    if (!action) return REFUSED;
    if (action.operations.length === 0) return DONE;
    if (lacksOriginal()) {
      if (!(await keepOriginal(id)) || blocked()) return REFUSED;
      // Les relevés ont pu changer pendant l'enregistrement de la copie.
      action = plan();
      if (!action) return REFUSED;
    }
    const { operations, summary, follow = [], silent = false } = action;

    const before = snapshotReadings();
    followSavedReadings(before);
    let createdRefs: Record<string, string>;
    try {
      ({ createdRefs } = await observation.readings.methods.applyReadingsBatch(operations));
    } catch (error) {
      return failed(error);
    }
    // Chronique fermée pendant l'écriture : le lot est écrit, il n'y a plus d'historique.
    if (currentId() !== id) return DONE;

    const meta = await followWithAnnotations(follow);
    if (currentId() !== id) return DONE;
    let readings: HistoryEntry['readings'];
    try {
      readings = buildReadingsChange(before, operations, createdRefs, snapshotReadings());
    } catch (error) {
      // Le lot est écrit ; sans état d'avant complet, il ne peut pas être annulé.
      console.error('Readings batch cannot be recorded in the history:', error);
      return DONE;
    }
    const entryId = pushHistoryEntry({ label: summary, readings, ...(meta ? { meta } : {}) });
    if (!silent) showFeedback(entryId, summary);
    return { ok: true, entryId };
  };

  /** Planifie puis écrit un lot, à son tour parmi les écritures du graphe. */
  const commit = (plan: ReadingsBatchPlanner): Promise<CommitResult> => {
    const id = currentId();
    if (id === null) return Promise.resolve(REFUSED);
    return runGraphWrite(() => write(plan, id));
  };

  /**
   * Exécute `move`, qui peut reculer le Début à la suite d'un lot
   * (`useChronicleStart`), et rattache ce recul à l'action `entryId` : une
   * seule annulation défait les deux. Sans action, ou si une autre a suivi, le
   * recul est une action à part.
   */
  const withStartMove = (entryId: string | null, move: () => void): Promise<void> => {
    const id = currentId();
    return runGraphWrite(async () => {
      if (id === null || currentId() !== id) return;
      const before = snapshotReadings();
      move();
      const after = snapshotReadings();
      before.forEach((start, index) => {
        if (start.type !== ReadingTypeEnum.START) return;
        const moved = after.find((reading) => (start.id != null
          ? reading.id === start.id
          : !!start.tempId && reading.tempId === start.tempId));
        if (!moved || moved.dateTime.getTime() === start.dateTime.getTime()) return;
        const operations: ReadingBatchOperation[] = [
          { type: 'update', readingId: getReadingRef(start, index), patch: { dateTime: moved.dateTime } },
        ];
        const readings = buildReadingsChange(before, operations, {}, after);
        if (entryId !== null && amendHistoryEntry(entryId, readings)) return;
        pushHistoryEntry({
          label: summarizeBatch('start-move', operations, {
            fromMs: start.dateTime.getTime(), toMs: moved.dateTime.getTime(),
          }),
          readings,
        });
      });
    });
  };

  return { commit, withStartMove };
}
