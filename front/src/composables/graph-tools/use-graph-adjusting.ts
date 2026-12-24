/**
 * Outil Ajuster côté front, le même sur la page Graphe et dans l'Atelier :
 * réunit le moteur (`adjust-engine-binding`), les touchers (`adjust-tap`) et
 * l'écriture d'une action dans les relevés.
 */
import { computed, inject, toRaw, watch } from 'vue';
import { Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import {
  buildAdjustModel,
  planAdjust,
  type AdjustAction,
  type AdjustModel,
  type AdjustRefusal,
  type IProtocolItem,
  type IReading as ICoreReading,
} from '@actograph/core';
import type { AdjustDropEvent, PixiApp } from '@actograph/graph';
import { useEventPanel } from 'src/composables/use-event-panel';
import { useObservation } from 'src/composables/use-observation';
import {
  dialogRangeEditingPresenter,
  RANGE_EDITING_PRESENTER,
  useRangeEditing,
} from 'src/composables/use-range-editing';
import { currentReadingRef } from 'src/utils/reading-ref';
import { bindAdjustEngine, createAdjustSnap, type AdjustEngineOptions } from './adjust-engine-binding';
import { useAdjustTap, type AdjustTimeRange } from './adjust-tap';
import { useAdjustSummaryText } from './use-adjust-summary-text';
import { useGraphTools } from './use-graph-tools';
import { useReadingsBatch } from './use-readings-batch';

export interface GraphAdjustingOptions extends Pick<AdjustEngineOptions, 'onBeforeRedraw'> {
  timeRange: AdjustTimeRange;
}

const toAction = (drop: AdjustDropEvent, civilDays?: { timeZone: string }): AdjustAction => {
  if (drop.gesture === 'move-mark') return { kind: 'move-mark', markId: drop.id, toMs: drop.toMs };
  if (drop.gesture === 'move-segment') return { kind: 'move-segment', segmentId: drop.id, deltaMs: drop.deltaMs, civilDays };
  return { kind: 'change-observable', segmentId: drop.id, observableName: drop.observableName };
};

export function useGraphAdjusting(options: GraphAdjustingOptions) {
  const { t } = useI18n();
  const observation = useObservation();
  const { tool, availability, disabledTargetCount } = useGraphTools();
  const { commit } = useReadingsBatch();
  const { formatInstant } = useAdjustSummaryText();
  const rangeEditing = useRangeEditing();
  const presenter = inject(RANGE_EDITING_PRESENTER, dialogRangeEditingPresenter);
  const eventPanel = useEventPanel({
    confirmStartMove: (question) => (presenter.confirmStartMove ?? presenter.confirm)(question),
  });

  const active = computed(() => tool.value === 'adjust' && availability.enabled.value);
  const isActive = () => active.value;
  const protocol = () => toRaw(observation.protocol.sharedState.currentProtocol?._items ?? []) as unknown as IProtocolItem[];
  const readings = () => toRaw(observation.readings.sharedState.currentReadings) as unknown as ICoreReading[];
  /** Toujours recalculé : un relevé peut changer sur place (identifiant donné par l'API). */
  const currentModel = (): AdjustModel => buildAdjustModel(readings(), protocol());

  const notifyRefusal = (reason: AdjustRefusal) => {
    Notify.create({ type: 'warning', message: t(`graphTools.refused.${reason}`) });
  };

  /** L'action, ses relevés désignés par leur référence actuelle. */
  const withCurrentRefs = (action: AdjustAction): AdjustAction => {
    if ('markId' in action) return { ...action, markId: currentReadingRef(readings(), action.markId) };
    if ('segmentId' in action) return { ...action, segmentId: currentReadingRef(readings(), action.segmentId) };
    return action;
  };

  /** Écrit une action. Rend faux si rien n'a été écrit ; la raison est déjà affichée. */
  const apply = async (action: AdjustAction): Promise<boolean> => {
    const { ok } = await commit(() => {
      if (!active.value) return null;
      const plan = planAdjust(currentModel(), withCurrentRefs(action));
      if (plan.ok) return plan;
      notifyRefusal(plan.reason);
      return null;
    });
    return ok;
  };

  const snap = createAdjustSnap(() => ({
    timeKind: rangeEditing.timeKind.value,
    timeZone: rangeEditing.timeZone.value,
    durationOrigin: rangeEditing.durationOrigin.value,
  }));
  const { onTap } = useAdjustTap({
    isActive, currentModel, protocol, snap, apply, notifyRefusal, rangeEditing, eventPanel, timeRange: options.timeRange,
  });
  watch(() => observation.sharedState.currentObservation?.id, () => eventPanel.close());

  /** Branche un graphe prêt ; rend la fonction de débranchement. */
  const attach = (pixiApp: PixiApp): (() => void) => bindAdjustEngine(pixiApp, {
    isActive,
    currentModel,
    snap,
    formatTime: formatInstant,
    onBeforeRedraw: options.onBeforeRedraw,
    onDrop: (drop) => apply(toAction(
      drop,
      rangeEditing.timeKind.value === 'date' ? { timeZone: rangeEditing.timeZone.value } : undefined,
    )),
    onTap: (event) => { void onTap(pixiApp, event); },
    onDisabledCount: (count) => { disabledTargetCount.value = count; },
  });

  return { eventPanel, attach };
}
