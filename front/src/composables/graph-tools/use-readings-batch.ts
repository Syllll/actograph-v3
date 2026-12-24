/**
 * Le seul chemin d'écriture des ajustements faits sur le graphe et dans les
 * éditeurs de plage et d'événement. Un appel à `commit` est une action : un lot
 * de relevés, les annotations qui le suivent, une entrée d'historique, un
 * message avec « Annuler ».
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
import { applyObservationMetaPatch } from './meta-patch';
import { useAdjustSummaryText } from './use-adjust-summary-text';
import {
  amendHistoryEntry,
  lastHistoryEntryId,
  pushHistoryEntry,
  runGraphWrite,
  setHistoryFeedback,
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

/** Résumé d'un lot : ses comptes sont ceux des opérations. */
export function summarizeBatch(
  code: string,
  operations: readonly ReadingBatchOperation[],
  params: AdjustSummary['params'] = {},
): AdjustSummary {
  const count = (type: ReadingBatchOperation['type']) =>
    operations.filter((operation) => operation.type === type).length;
  return { code, counts: { created: count('create'), updated: count('update'), deleted: count('delete') }, params };
}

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

  /** Copie d'origine, si le type la garde et qu'elle n'existe pas. Faux si elle n'a pas pu être enregistrée. */
  const ensureOriginal = async (): Promise<boolean> => {
    if (!resolveGraphEditingPolicy(observation.sharedState.currentObservation).keepOriginal) return true;
    // Présence de la clé, pas sa lecture : une copie abîmée ne doit pas être remplacée.
    if (currentMeta()[ORIGINAL_READINGS_META_KEY] != null) return true;
    try {
      await applyObservationMetaPatch({
        [ORIGINAL_READINGS_META_KEY]: freezeOriginalReadings(snapshotReadings(), new Date()),
      });
      return true;
    } catch (error) {
      console.error('Failed to keep the original readings:', error);
      Notify.create({ type: 'negative', message: t('graphTools.original.keepFailed') });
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

  const write = async (action: ReadingsBatchAction, id: number): Promise<boolean> => {
    const { operations, summary, follow = [], silent = false } = action;
    const blocked = () => currentId() !== id
      || availability.block.value === 'locked' || availability.block.value === 'recording';
    if (blocked() || !(await ensureOriginal()) || blocked()) return false;

    const before = snapshotReadings();
    let createdRefs: Record<string, string>;
    try {
      ({ createdRefs } = await observation.readings.methods.applyReadingsBatch(operations));
    } catch (error) {
      console.error('Readings batch failed:', error);
      Notify.create({ type: 'negative', message: t('rangesUi.saveFailed') });
      return false;
    }
    // Chronique fermée pendant l'écriture : le lot est écrit, il n'y a plus d'historique.
    if (currentId() !== id) return true;

    const meta = await followWithAnnotations(follow);
    if (currentId() !== id) return true;
    let readings: HistoryEntry['readings'];
    try {
      readings = buildReadingsChange(before, operations, createdRefs);
    } catch (error) {
      // Le lot est écrit ; sans état d'avant complet, il ne peut pas être annulé.
      console.error('Readings batch cannot be recorded in the history:', error);
      return true;
    }
    const entryId = pushHistoryEntry({ label: summary, readings, ...(meta ? { meta } : {}) });
    if (!silent) showFeedback(entryId, summary);
    return true;
  };

  /** Applique un lot. Rend faux si rien n'a été écrit ; l'erreur est déjà affichée. */
  const commit = (action: ReadingsBatchAction): Promise<boolean> => {
    const id = currentId();
    if (id === null || action.operations.length === 0) return Promise.resolve(false);
    return runGraphWrite(() => write(action, id));
  };

  /**
   * Exécute `task`, qui peut reculer le Début à la suite de la dernière action
   * (`useChronicleStart`), et rattache ce recul à cette action : une seule
   * annulation défait les deux.
   */
  const withStartMove = async (task: () => Promise<void>): Promise<void> => {
    const entryId = lastHistoryEntryId();
    const before = snapshotReadings();
    await task();
    if (!entryId) return;
    const after = snapshotReadings();
    const operations = before.flatMap((reading, index): ReadingBatchOperation[] => {
      if (reading.type !== ReadingTypeEnum.START) return [];
      const moved = after.find((candidate) => (reading.id != null && candidate.id === reading.id)
        || (!!reading.tempId && candidate.tempId === reading.tempId));
      return moved && moved.dateTime.getTime() !== reading.dateTime.getTime()
        ? [{ type: 'update', readingId: getReadingRef(reading, index), patch: { dateTime: moved.dateTime } }]
        : [];
    });
    if (operations.length > 0) amendHistoryEntry(entryId, buildReadingsChange(before, operations, {}));
  };

  return { commit, withStartMove };
}
