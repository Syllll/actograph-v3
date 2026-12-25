/**
 * Relevés d'origine de la chronique ouverte : la copie prise avant le premier
 * ajustement (`meta.originalReadings`), ce qui a changé depuis, le tracé
 * superposé au graphe et le rétablissement.
 */
import { computed, effectScope, ref, toRaw, watch } from 'vue';
import {
  diffWithOriginal,
  ORIGINAL_READINGS_META_KEY,
  planRestoreOriginal,
  readOriginalReadings,
  resolveGraphEditingPolicy,
  summarizeBatch,
  type IProtocolItem,
  type IReading as ICoreReading,
  type OriginalDiff,
} from '@actograph/core';
import type { PixiApp } from '@actograph/graph';
import { useObservation } from 'src/composables/use-observation';
import { usePlotEditingAvailability } from 'src/composables/use-plot-editing-availability';
import { useReadingsBatch } from './use-readings-batch';

const EMPTY_DIFF: OriginalDiff = { kept: 0, missing: [], extra: [], reordered: false };

/** Interrupteur « Superposer au graphe ». */
const showGhost = ref(false);

let watching = false;
function resetOnChronicleChange(observation: ReturnType<typeof useObservation>): void {
  if (watching) return;
  watching = true;
  effectScope(true).run(() => {
    watch(() => observation.sharedState.currentObservation?.id, () => { showGhost.value = false; }, { flush: 'sync' });
  });
}

export function useOriginalReadings() {
  const observation = useObservation();
  const availability = usePlotEditingAvailability();
  const { commit } = useReadingsBatch();
  resetOnChronicleChange(observation);

  // À part : `meta` change à chaque réglage du graphe, la copie jamais.
  const stored = computed(() => toRaw(
    observation.sharedState.currentObservation?.meta?.[ORIGINAL_READINGS_META_KEY] as unknown));
  const hasOriginal = computed(() => stored.value != null);
  /** Le type de la chronique garde ses relevés d'origine : la copie existe ou viendra au premier ajustement. */
  const keepsOriginal = computed(() =>
    resolveGraphEditingPolicy(observation.sharedState.currentObservation).keepOriginal);
  /** La copie, `null` si elle est absente ou illisible. */
  const snapshot = computed(() => readOriginalReadings({ [ORIGINAL_READINGS_META_KEY]: stored.value }));

  const currentReadings = () => observation.readings.sharedState.currentReadings as unknown as ICoreReading[];
  const protocol = () => (observation.protocol.sharedState.currentProtocol?._items ?? []) as unknown as IProtocolItem[];
  const diff = computed<OriginalDiff>(() => (snapshot.value
    ? diffWithOriginal(snapshot.value.readings, currentReadings(), protocol())
    : EMPTY_DIFF));

  /** Les relevés ne donnent plus le même graphe que la copie. */
  const changed = computed(() =>
    diff.value.missing.length > 0 || diff.value.extra.length > 0 || diff.value.reordered);

  /** Les relevés peuvent être écrits ici (l'avertissement ne concerne que les ajustements). */
  const canRestore = computed(() => snapshot.value !== null
    && !!observation.sharedState.currentObservation?.id
    && availability.block.value !== 'locked' && availability.block.value !== 'recording');

  /** Remet les relevés d'origine, en une seule action annulable. Faux si ce n'est pas possible. */
  const restore = async (): Promise<boolean> => {
    if (!snapshot.value || !canRestore.value) return false;
    const { ok } = await commit(() => {
      if (!snapshot.value) return null;
      const operations = planRestoreOriginal(snapshot.value.readings, currentReadings());
      return { operations, summary: summarizeBatch('restore-original', operations) };
    });
    return ok;
  };

  const ghostReadings = computed<ICoreReading[] | null>(() => (showGhost.value && snapshot.value
    ? snapshot.value.readings.map((reading, index) => ({
      tempId: `original:${index}`,
      type: reading.type as ICoreReading['type'],
      name: reading.name,
      description: reading.description,
      dateTime: new Date(reading.ms),
      sortOrder: reading.sortOrder,
    }))
    : null));

  /** Envoie le tracé d'origine à un moteur prêt ; rend le débranchement. */
  const attach = (pixiApp: PixiApp): (() => void) => {
    const scope = effectScope(true);
    scope.run(() => {
      watch(ghostReadings, (readings) => pixiApp.setGhostReadings(readings), { immediate: true });
    });
    return () => scope.stop();
  };

  return { hasOriginal, keepsOriginal, snapshot, diff, changed, showGhost, canRestore, restore, attach };
}
