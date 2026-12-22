/**
 * Édition de plages d'états (vue Plages et clic sur le graphe).
 *
 * Enchaîne : éditeur de plage → plan (`planRangeEdit`) → si besoin, activation
 * de la fin explicite → aperçu de l'ajustement → écriture groupée. Rien n'est
 * écrit avant l'accord de l'utilisatrice.
 */
import { computed } from 'vue';
import { Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import {
  getLocalTimeZone,
  getObservationTimeZone,
  getReadingRef,
  planRangeDelete,
  planRangeEdit,
  readingsToRanges,
  TimeDisplayFormatEnum,
  type IProtocolItem,
  type IReading as ICoreReading,
  type RangeAdjustment,
  type RangeEdit,
  type RangeEditPlan,
  type StateRange,
  type StateRanges,
} from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { useChronicleStart } from 'src/composables/use-chronicle-start';
import { askDialog, confirmDialog } from 'src/utils/dialog-promise';
import { ProtocolItemTypeEnum } from '@services/observations/protocol.service';
import RangeEditDialog from 'src/pages/userspace/observation/_components/readings-side/RangeEditDialog.vue';
import type {
  RangeCategoryOption,
  RangeEditDialogResult,
  RangeEditInitial,
} from 'src/pages/userspace/observation/_components/readings-side/range-edit-types';
import RangeConflictDialog from 'src/pages/userspace/observation/_components/readings-side/RangeConflictDialog.vue';
import ReadingsConfirmDialog from 'src/pages/userspace/observation/_components/readings-side/ReadingsConfirmDialog.vue';
import type { RangeTimeKind } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';

const confirm = (componentProps: Record<string, unknown>) =>
  confirmDialog({ component: ReadingsConfirmDialog, componentProps });

export const useRangeEditing = () => {
  const { t } = useI18n();
  const observation = useObservation();
  const { proposeStartMove } = useChronicleStart();

  const protocolItems = computed(() =>
    (observation.protocol.sharedState.currentProtocol?._items ?? []) as IProtocolItem[]);

  const stateRanges = computed<StateRanges>(() => readingsToRanges(
    observation.readings.sharedState.currentReadings as unknown as ICoreReading[],
    protocolItems.value,
  ));

  const timeZone = computed(() =>
    getObservationTimeZone(observation.sharedState.currentObservation?.meta) ?? getLocalTimeZone());

  const timeKind = computed<RangeTimeKind>(() => {
    if (observation.isChronometerMode.value) return 'duration';
    return observation.sharedState.currentObservation?.meta?.timeDisplayFormat === TimeDisplayFormatEnum.DateOnly
      ? 'date'
      : 'calendar';
  });

  const durationOrigin = computed<Date | null>(() =>
    observation.isChronometerMode.value ? observation.chronometerMethods.getT0() : null);

  const categoryOptions = computed<RangeCategoryOption[]>(() => stateRanges.value.categories
    .filter((category) => category.observableNames.length > 0)
    .map((category) => ({
      categoryId: category.categoryId,
      categoryName: category.categoryName,
      group: category.group,
      observableNames: category.observableNames,
    })));

  const timeProps = () => ({
    timeKind: timeKind.value,
    timeZone: timeZone.value,
    durationOrigin: durationOrigin.value,
  });

  const notifyError = (error: unknown) => {
    console.error('Range edit failed:', error);
    Notify.create({ type: 'negative', message: t('rangesUi.saveFailed') });
  };

  /** Active la fin explicite d'une catégorie (crée son observable de fin côté API). */
  const enableExplicitEnd = async (categoryId: string): Promise<boolean> => {
    const category = protocolItems.value.find((item) => item.id === categoryId);
    const protocolId = observation.protocol.sharedState.currentProtocol?.id;
    if (!category || protocolId == null) return false;
    const confirmed = await confirm({
      title: t('rangesUi.explicitEndTitle'),
      message: t('rangesUi.explicitEndMessage', { category: category.name }),
      okLabel: t('rangesUi.explicitEndOk'),
      destructive: false,
    });
    if (!confirmed) return false;
    await observation.protocol.methods.editProtocolItem({
      id: category.id,
      protocolId: Number(protocolId),
      name: category.name,
      type: ProtocolItemTypeEnum.Category,
      meta: { ...(category.meta ?? {}), explicitEnd: true },
    });
    return true;
  };

  /** Applique un plan : direct sans conflit, après accord sinon. */
  const applyPlan = async (plan: RangeEditPlan): Promise<boolean> => {
    if (plan.ok) {
      await observation.readings.methods.applyRangeOperations(plan.operations);
      return true;
    }
    if (plan.kind === 'error') {
      Notify.create({ type: 'warning', message: t(`rangesUi.error_${plan.error.code}`) });
      return false;
    }
    const chosen = await askDialog<RangeAdjustment>({
      component: RangeConflictDialog,
      componentProps: {
        adjustment: plan.adjustment,
        alternative: plan.alternative ?? null,
        ...timeProps(),
      },
    });
    if (!chosen) return false;
    await observation.readings.methods.applyRangeOperations(chosen.operations);
    return true;
  };

  /** Planifie et applique une plage voulue, en proposant la fin explicite si elle manque. */
  const submitEdit = async (edit: RangeEdit): Promise<boolean> => {
    try {
      let plan = planRangeEdit(stateRanges.value, edit);
      if (!plan.ok && plan.kind === 'error' && plan.error.code === 'explicit-end-required') {
        if (!(await enableExplicitEnd(edit.categoryId))) return false;
        plan = planRangeEdit(stateRanges.value, edit);
      }
      if (!(await applyPlan(plan))) return false;
      await proposeStartMove(edit.start);
      return true;
    } catch (error) {
      notifyError(error);
      return false;
    }
  };

  const submitDelete = async (rangeId: string): Promise<boolean> => {
    try {
      const plan = planRangeDelete(stateRanges.value, rangeId);
      if (plan.ok) {
        const confirmed = await confirm({
          title: t('rangesUi.deleteTitle'),
          message: t('rangesUi.deleteMessage'),
          okLabel: t('rangesUi.delete'),
          destructive: true,
        });
        if (!confirmed) return false;
      }
      return await applyPlan(plan);
    } catch (error) {
      notifyError(error);
      return false;
    }
  };

  /** Ouvre l'éditeur (ajout si `initial` n'a pas de `rangeId`), puis planifie. */
  const openEditor = async (initial: RangeEditInitial | null = null): Promise<boolean> => {
    if (categoryOptions.value.length === 0) {
      Notify.create({ type: 'warning', message: t('rangesUi.noContinuousCategory') });
      return false;
    }
    const currentReadings = () =>
      observation.readings.sharedState.currentReadings as unknown as ICoreReading[];
    const source = initial?.rangeId
      ? currentReadings().find((reading, index) => getReadingRef(reading, index) === initial.rangeId)
      : undefined;
    const result = await askDialog<RangeEditDialogResult>({
      component: RangeEditDialog,
      componentProps: { categories: categoryOptions.value, initial, ...timeProps() },
    });
    if (!result) return false;
    // L'enregistrement automatique a pu donner son identifiant au relevé entre-temps.
    const index = source ? currentReadings().findIndex((reading) => reading === source ||
      (!!source.tempId && reading.tempId === source.tempId)) : -1;
    if (index >= 0) {
      const ref = getReadingRef(currentReadings()[index], index);
      if (result.action === 'delete') result.rangeId = ref;
      else result.edit.rangeId = ref;
    }
    return result.action === 'delete' ? submitDelete(result.rangeId) : submitEdit(result.edit);
  };

  const editRange = (range: StateRange) => openEditor({
    rangeId: range.id,
    categoryId: range.categoryId,
    observableName: range.observableName,
    start: range.start,
    // Une fin souple (état suivant, STOP) n'est pas proposée comme fin voulue.
    end: range.endKind === 'explicit' ? range.end : null,
  });

  return {
    stateRanges,
    categoryOptions,
    timeKind,
    timeZone,
    durationOrigin,
    openEditor,
    editRange,
    submitEdit,
    submitDelete,
  };
};
