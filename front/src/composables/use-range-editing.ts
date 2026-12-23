/**
 * Édition de plages d'états (vue Plages et clic sur le graphe).
 *
 * Enchaîne : éditeur de plage → plan (`planRangeEdit`) → si besoin, activation
 * de la fin explicite → aperçu de l'ajustement → écriture groupée. Rien n'est
 * écrit avant l'accord de l'utilisatrice.
 *
 * La présentation (éditeur, aperçu de l'ajustement, confirmations) est
 * fournie par un `RangeEditingPresenter` : par défaut les dialogues
 * (`dialogRangeEditingPresenter`). Un écran peut en fournir une autre, en
 * option ou par `provide(RANGE_EDITING_PRESENTER, …)` ; l'enchaînement, les
 * plans et l'écriture restent ceux-ci.
 */
import { computed, getCurrentInstance, inject, type InjectionKey } from 'vue';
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

/** Point de l'écran (coordonnées client) près duquel présenter l'éditeur. */
export interface RangeEditAnchor {
  clientX: number;
  clientY: number;
}

interface RangeTimeProps {
  timeKind: RangeTimeKind;
  timeZone: string;
  durationOrigin: Date | null;
}

/** Demande d'édition d'une plage (mêmes valeurs que les props de `RangeEditDialog`). */
export interface RangeEditorRequest extends RangeTimeProps {
  categories: RangeCategoryOption[];
  initial: RangeEditInitial | null;
  /** Position du geste qui a ouvert l'éditeur, s'il y en a une. */
  anchor: RangeEditAnchor | null;
}

/** Ajustement proposé et sa variante (mêmes valeurs que `RangeConflictDialog`). */
export interface RangeAdjustmentRequest extends RangeTimeProps {
  adjustment: RangeAdjustment;
  alternative: RangeAdjustment | null;
}

export interface RangeConfirmRequest {
  title: string;
  message: string;
  okLabel: string;
  /** Libellé du refus ; par défaut « Annuler ». */
  cancelLabel?: string;
  destructive: boolean;
}

/**
 * Présentation de l'édition des plages. Chaque fonction renvoie le choix de
 * l'utilisatrice, `null` pour un abandon.
 */
export interface RangeEditingPresenter {
  /**
   * La présentation accepte un intitulé qui n'existe pas encore (elle crée
   * l'observable avant de répondre) : les catégories sans observable sont
   * alors proposées.
   */
  createsObservables?: boolean;
  editRange: (request: RangeEditorRequest) => Promise<RangeEditDialogResult | null>;
  chooseAdjustment: (request: RangeAdjustmentRequest) => Promise<RangeAdjustment | null>;
  confirm: (request: RangeConfirmRequest) => Promise<boolean>;
  /** Fin d'un enchaînement ouvert par `editRange`, écrit ou abandonné. */
  close?: () => void;
}

/** Présentation par défaut : les dialogues de la vue Plages. */
export const dialogRangeEditingPresenter: RangeEditingPresenter = {
  editRange: ({ anchor: _anchor, ...componentProps }) =>
    askDialog<RangeEditDialogResult>({ component: RangeEditDialog, componentProps }),
  chooseAdjustment: (componentProps) =>
    askDialog<RangeAdjustment>({ component: RangeConflictDialog, componentProps }),
  confirm: (componentProps) =>
    confirmDialog({ component: ReadingsConfirmDialog, componentProps: { ...componentProps } }),
};

/** Présentation fournie par un écran à ses descendants (`provide`). */
export const RANGE_EDITING_PRESENTER: InjectionKey<RangeEditingPresenter> = Symbol('rangeEditingPresenter');

export interface RangeEditingOptions {
  /** Présentation à utiliser ; sinon celle fournie par l'écran, sinon les dialogues. */
  presenter?: RangeEditingPresenter;
}

export const useRangeEditing = (options: RangeEditingOptions = {}) => {
  const presenter = options.presenter
    ?? (getCurrentInstance() ? inject(RANGE_EDITING_PRESENTER, dialogRangeEditingPresenter) : dialogRangeEditingPresenter);
  const confirm = (request: RangeConfirmRequest) => presenter.confirm(request);
  const { t } = useI18n();
  const observation = useObservation();
  // La question « reculer le début ? » passe par la même présentation.
  const { proposeStartMove } = useChronicleStart({ confirm: (question) => presenter.confirm(question) });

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
    .filter((category) => presenter.createsObservables || category.observableNames.length > 0)
    .map((category) => ({
      categoryId: category.categoryId,
      categoryName: category.categoryName,
      group: category.group,
      observableNames: category.observableNames,
    })));

  const timeProps = (): RangeTimeProps => ({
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
    const chosen = await presenter.chooseAdjustment({
      adjustment: plan.adjustment,
      alternative: plan.alternative ?? null,
      ...timeProps(),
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

  /**
   * Ouvre l'éditeur (ajout si `initial` n'a pas de `rangeId`), puis planifie.
   * `anchor` : position du geste, pour une présentation qui s'y ancre.
   */
  const openEditor = async (
    initial: RangeEditInitial | null = null,
    openOptions: { anchor?: RangeEditAnchor | null } = {},
  ): Promise<boolean> => {
    try {
      return await runEditor(initial, openOptions.anchor ?? null);
    } finally {
      presenter.close?.();
    }
  };

  const runEditor = async (initial: RangeEditInitial | null, anchor: RangeEditAnchor | null): Promise<boolean> => {
    if (categoryOptions.value.length === 0) {
      Notify.create({ type: 'warning', message: t('rangesUi.noContinuousCategory') });
      return false;
    }
    const currentReadings = () =>
      observation.readings.sharedState.currentReadings as unknown as ICoreReading[];
    const source = initial?.rangeId
      ? currentReadings().find((reading, index) => getReadingRef(reading, index) === initial.rangeId)
      : undefined;
    const result = await presenter.editRange({
      categories: categoryOptions.value, initial, anchor, ...timeProps(),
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

  const editRange = (range: StateRange, openOptions: { anchor?: RangeEditAnchor | null } = {}) => openEditor({
    rangeId: range.id,
    categoryId: range.categoryId,
    observableName: range.observableName,
    start: range.start,
    // Une fin souple (état suivant, STOP) n'est pas proposée comme fin voulue.
    end: range.endKind === 'explicit' ? range.end : null,
  }, openOptions);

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
