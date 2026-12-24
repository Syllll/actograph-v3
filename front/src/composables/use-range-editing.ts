/**
 * Édition de plages d'états (vue Plages et clic sur le graphe).
 *
 * Enchaîne : éditeur de plage → plan (`planRangeEdit`) → si besoin, activation
 * de la fin explicite → aperçu de l'ajustement → écriture groupée. Rien n'est
 * écrit avant l'accord de l'utilisatrice : l'intitulé nouveau et sa couleur,
 * demandés par l'éditeur (`RangeSaveIntent`), sont écrits juste avant les
 * relevés. Un seul enchaînement à la fois ; aucun sur une chronique dont
 * l'édition n'est pas disponible (`usePlotEditingAvailability`). L'écriture
 * passe par `useReadingsBatch` : une plage enregistrée est une action de
 * l'historique du graphe. Le plan montré est refait au moment d'écrire ; si
 * l'ajustement accepté n'est plus celui qu'il faudrait, rien n'est écrit.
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
  planRangeDelete,
  planRangeEdit,
  rangeOperationsToBatch,
  readingsToRanges,
  summarizeBatch,
  TimeDisplayFormatEnum,
  type IProtocolItem,
  type IReading as ICoreReading,
  type RangeAdjustment,
  type RangeEdit,
  type RangeEditErrorCode,
  type RangeEditPlan,
  type RangeOperation,
  type StateRange,
  type StateRanges,
} from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { useChronicleStart } from 'src/composables/use-chronicle-start';
import { useProtocolEditing } from 'src/composables/use-protocol-editing';
import { useObservableColor } from 'src/composables/use-observable-color';
import { usePlotEditingAvailability } from 'src/composables/use-plot-editing-availability';
import { useReadingsBatch, type CommitResult } from 'src/composables/graph-tools/use-readings-batch';
import { askDialog, confirmDialog } from 'src/utils/dialog-promise';
import { holdEditorOpen } from 'src/utils/open-editors';
import { currentReadingRef } from 'src/utils/reading-ref';
import { ProtocolItemTypeEnum } from '@services/observations/protocol.service';
import RangeEditDialog from 'src/pages/userspace/observation/_components/readings-side/RangeEditDialog.vue';
import type {
  RangeCategoryOption,
  RangeEditDialogResult,
  RangeEditInitial,
  RangeSaveIntent,
} from 'src/pages/userspace/observation/_components/readings-side/range-edit-types';
import RangeConflictDialog from 'src/pages/userspace/observation/_components/readings-side/RangeConflictDialog.vue';
import ReadingsConfirmDialog from 'src/pages/userspace/observation/_components/readings-side/ReadingsConfirmDialog.vue';
import {
  formatRangeTime,
  type RangeTimeKind,
} from 'src/pages/userspace/observation/_components/readings-side/range-time-text';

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
  /**
   * Intitulés de tout le protocole (un nom d'observable est unique dans le
   * protocole) : un éditeur qui accepte un intitulé nouveau refuse ceux d'une
   * autre ligne.
   */
  protocolObservableNames?: string[];
  initial: RangeEditInitial | null;
  /** Position du geste qui a ouvert l'éditeur, s'il y en a une. */
  anchor: RangeEditAnchor | null;
}

/** Ajustement proposé et sa variante (mêmes valeurs que `RangeConflictDialog`). */
export interface RangeAdjustmentRequest extends RangeTimeProps {
  adjustment: RangeAdjustment;
  alternative: RangeAdjustment | null;
  /** Plage voulue qui cause l'ajustement (absente pour une suppression). */
  edit?: RangeEdit | null;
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
   * La présentation accepte un intitulé qui n'existe pas encore (elle le
   * signale par `createObservable` dans sa réponse, l'observable est créé
   * après l'accord) : les catégories sans observable sont alors proposées.
   */
  createsObservables?: boolean;
  editRange: (request: RangeEditorRequest) => Promise<RangeEditDialogResult | null>;
  chooseAdjustment: (request: RangeAdjustmentRequest) => Promise<RangeAdjustment | null>;
  confirm: (request: RangeConfirmRequest) => Promise<boolean>;
  /**
   * Question « reculer le début ? » après une date antérieure ; par défaut
   * `confirm`. Un écran peut y répondre sans demander.
   */
  confirmStartMove?: (request: RangeConfirmRequest) => Promise<boolean>;
  /** Fin d'un enchaînement ouvert par `editRange`, écrit ou abandonné. */
  close?: () => void;
}

/** Présentation par défaut : les dialogues de la vue Plages. */
export const dialogRangeEditingPresenter: RangeEditingPresenter = {
  editRange: ({ anchor: _anchor, protocolObservableNames: _names, ...componentProps }) =>
    askDialog<RangeEditDialogResult>({ component: RangeEditDialog, componentProps }),
  chooseAdjustment: ({ edit: _edit, ...componentProps }) =>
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

/** Effet d'un ajustement, sans les identifiants : sert à reconnaître celui qui a été accepté. */
const describeAdjustment = ({ kind, before, after }: RangeAdjustment): string => JSON.stringify(
  [kind, ...[before, after].map((ranges) => ranges.map(({ observableName, start, end }) => [observableName, start, end]))]);

/** Un seul enchaînement d'édition à la fois, tous écrans confondus. */
let editorOpen = false;

export const useRangeEditing = (options: RangeEditingOptions = {}) => {
  const inComponent = !!getCurrentInstance();
  const presenter = options.presenter
    ?? (inComponent ? inject(RANGE_EDITING_PRESENTER, dialogRangeEditingPresenter) : dialogRangeEditingPresenter);
  // Écritures demandées par l'éditeur (intitulé nouveau, couleur), faites après l'accord.
  // L'intitulé fait partie de la plage enregistrée : pas de notification de succès à part.
  const protocolEditing = inComponent ? useProtocolEditing({ notifySuccess: false }) : null;
  const palette = inComponent ? useObservableColor() : null;
  const availability = usePlotEditingAvailability();
  const { commit, withStartMove } = useReadingsBatch();
  const confirm = (request: RangeConfirmRequest) => presenter.confirm(request);
  const { t } = useI18n();
  const observation = useObservation();
  // La question « reculer le début ? » passe par la même présentation.
  const { proposeStartMove } = useChronicleStart({
    confirm: (question) => (presenter.confirmStartMove ?? presenter.confirm)(question),
  });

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
      ranges: category.ranges.map((range) => ({
        rangeId: range.id,
        observableName: range.observableName,
        start: range.start,
      })),
    })));

  const protocolObservableNames = (): string[] => protocolItems.value
    .flatMap((item) => (item.type === 'category' ? (item.children ?? []) : []))
    .map((child) => child.name);

  /** Plages vues avec l'intitulé à créer déjà présent dans sa catégorie : le plan en tient compte. */
  const rangesFor = (edit: RangeEdit, intent: RangeSaveIntent): StateRanges => {
    const ranges = stateRanges.value;
    if (!intent.createObservable) return ranges;
    return {
      ...ranges,
      categories: ranges.categories.map((category) => (
        category.categoryId === edit.categoryId && !category.observableNames.includes(edit.observableName)
          ? { ...category, observableNames: [...category.observableNames, edit.observableName] }
          : category)),
    };
  };

  /** Exécute l'intention de l'éditeur (intitulé nouveau, couleur) ; faux si rien ne peut suivre. */
  const runIntent = async (edit: RangeEdit, intent: RangeSaveIntent): Promise<boolean> => {
    const observableIn = () => (protocolItems.value.find((item) => item.id === edit.categoryId)?.children ?? [])
      .find((child) => child.name === edit.observableName) ?? null;
    if (intent.createObservable && !observableIn()) {
      if (!protocolEditing || !(await protocolEditing.addObservable(edit.categoryId, { name: edit.observableName }))) {
        return false;
      }
    }
    if (intent.observableColor && palette) {
      const observable = observableIn();
      if (observable) await palette.setObservableColor(observable.id, intent.observableColor);
    }
    return true;
  };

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

  /** Rend un test : vrai tant que la chronique ouverte est celle de l'appel. */
  const chronicleGuard = () => {
    const id = observation.sharedState.currentObservation?.id;
    return () => observation.sharedState.currentObservation?.id === id;
  };

  /** Référence actuelle d'un relevé : il a pu recevoir son identifiant pendant la saisie. */
  const currentRef = (ref: string): string =>
    currentReadingRef(observation.readings.sharedState.currentReadings, ref);

  const notifyPlanError = (code: RangeEditErrorCode) => {
    Notify.create({ type: 'warning', message: t(`rangesUi.error_${code}`) });
  };

  /**
   * Opérations du plan refait au moment d'écrire, `null` s'il est refusé (la
   * raison est affichée). `accepted` : ajustement montré et accepté.
   */
  const operationsToWrite = (plan: RangeEditPlan, accepted: RangeAdjustment | null): RangeOperation[] | null => {
    if (plan.ok) return plan.operations;
    if (plan.kind === 'error') {
      notifyPlanError(plan.error.code);
      return null;
    }
    const same = [plan.adjustment, plan.alternative].find((adjustment) =>
      adjustment && accepted && describeAdjustment(adjustment) === describeAdjustment(accepted));
    if (!same) Notify.create({ type: 'warning', message: t('rangesUi.changedMeanwhile') });
    return same?.operations ?? null;
  };

  /**
   * Présente un plan (`makePlan`), direct sans conflit, après accord sinon,
   * puis l'écrit en une action ; l'éditeur montre le résultat, l'échec est
   * notifié. `beforeWrite` (intention de l'éditeur) s'exécute après l'accord,
   * juste avant les relevés.
   */
  const applyPlan = async (
    makePlan: () => RangeEditPlan,
    label: { code: 'range-save' | 'range-delete'; observable: string },
    beforeWrite?: () => Promise<boolean>,
    edit: RangeEdit | null = null,
  ): Promise<CommitResult | null> => {
    const write = (accepted: RangeAdjustment | null) => commit(() => {
      const operations = operationsToWrite(makePlan(), accepted);
      if (!operations) return null;
      const batch = rangeOperationsToBatch(operations);
      return {
        operations: batch, summary: summarizeBatch(label.code, batch, { observable: label.observable }), silent: true,
      };
    });
    const sameChronicle = chronicleGuard();
    const ready = async () => sameChronicle() && (!beforeWrite || await beforeWrite()) && sameChronicle();
    const plan = makePlan();
    if (plan.ok) return (await ready()) ? write(null) : null;
    if (plan.kind === 'error') {
      notifyPlanError(plan.error.code);
      return null;
    }
    const chosen = await presenter.chooseAdjustment({
      adjustment: plan.adjustment,
      alternative: plan.alternative ?? null,
      edit,
      ...timeProps(),
    });
    return chosen && (await ready()) ? write(chosen) : null;
  };

  /**
   * Planifie et applique une plage voulue, en proposant la fin explicite si
   * elle manque. `intent` : intitulé à créer, couleur, écrits après l'accord.
   */
  const submitEdit = async (edit: RangeEdit, intent: RangeSaveIntent = {}): Promise<boolean> =>
    (await writeEdit(edit, intent)) === 'written';

  /** `intent-failed` : l'intitulé ou sa couleur n'a pas pu être écrit, rien d'autre ne l'a été. */
  const writeEdit = async (edit: RangeEdit, intent: RangeSaveIntent): Promise<'written' | 'failed' | 'intent-failed'> => {
    if (!availability.enabled.value) return 'failed';
    let intentFailed = false;
    const beforeWrite = async () => {
      const done = await runIntent(edit, intent);
      intentFailed = !done;
      return done;
    };
    try {
      const makePlan = () => planRangeEdit(
        rangesFor(edit, intent), { ...edit, ...(edit.rangeId ? { rangeId: currentRef(edit.rangeId) } : {}) });
      const plan = makePlan();
      if (!plan.ok && plan.kind === 'error' && plan.error.code === 'explicit-end-required') {
        const sameChronicle = chronicleGuard();
        if (!(await enableExplicitEnd(edit.categoryId)) || !sameChronicle()) return 'failed';
      }
      const hasIntent = !!intent.createObservable || !!intent.observableColor;
      const label = { code: 'range-save' as const, observable: edit.observableName };
      const result = await applyPlan(makePlan, label, hasIntent ? beforeWrite : undefined, edit);
      if (!result?.ok) return intentFailed ? 'intent-failed' : 'failed';
      await proposeStartMove(edit.start, (move) => withStartMove(result.entryId, move));
      return 'written';
    } catch (error) {
      notifyError(error);
      return 'failed';
    }
  };

  /** « Rennes (du 01/01/2010 au 31/12/2012) sera supprimée. », ou la phrase générale. */
  const describeDeleted = (range: StateRange | undefined): string => {
    if (!range) return t('rangesUi.deleteMessage');
    const options = { kind: timeKind.value, timeZone: timeZone.value, durationOrigin: durationOrigin.value };
    const period = range.end && range.endKind === 'explicit'
      ? t('rangesUi.period', { start: formatRangeTime(range.start, options), end: formatRangeTime(range.end, options) })
      : t('rangesUi.periodFrom', { start: formatRangeTime(range.start, options) });
    return t('rangesUi.deleteMessageNamed', { name: range.observableName, period });
  };

  const submitDelete = async (rangeId: string): Promise<boolean> => {
    if (!availability.enabled.value) return false;
    try {
      const makePlan = () => planRangeDelete(stateRanges.value, currentRef(rangeId));
      const range = stateRanges.value.categories.flatMap((category) => category.ranges)
        .find((candidate) => candidate.id === currentRef(rangeId));
      if (makePlan().ok) {
        const sameChronicle = chronicleGuard();
        const confirmed = await confirm({
          title: t('rangesUi.deleteTitle'),
          message: describeDeleted(range),
          okLabel: t('rangesUi.delete'),
          destructive: true,
        });
        if (!confirmed || !sameChronicle()) return false;
      }
      return (await applyPlan(makePlan, { code: 'range-delete', observable: range?.observableName ?? '' }))?.ok ?? false;
    } catch (error) {
      notifyError(error);
      return false;
    }
  };

  /**
   * Ouvre l'éditeur (ajout si `initial` n'a pas de `rangeId`), puis planifie.
   * `anchor` : position du geste, pour une présentation qui s'y ancre.
   * Faux sans rien ouvrir si l'édition n'est pas disponible ou si un autre
   * enchaînement est en cours.
   */
  const openEditor = async (
    initial: RangeEditInitial | null = null,
    openOptions: { anchor?: RangeEditAnchor | null } = {},
  ): Promise<boolean> => {
    if (!availability.enabled.value || editorOpen) return false;
    editorOpen = true;
    const release = holdEditorOpen();
    try {
      return await runEditor(initial, openOptions.anchor ?? null);
    } finally {
      editorOpen = false;
      release();
      presenter.close?.();
    }
  };

  const runEditor = async (initial: RangeEditInitial | null, anchor: RangeEditAnchor | null): Promise<boolean> => {
    if (categoryOptions.value.length === 0) {
      Notify.create({ type: 'warning', message: t('rangesUi.noContinuousCategory') });
      return false;
    }
    // L'intitulé nouveau n'a pas pu être créé : retour à l'édition, saisie gardée.
    let current = initial;
    for (;;) {
      const outcome = await editOnce(current, anchor);
      if (outcome.kind !== 'retry') return outcome.written;
      current = outcome.initial;
    }
  };

  type EditOutcome = { kind: 'done'; written: boolean } | { kind: 'retry'; initial: RangeEditInitial };

  const editOnce = async (initial: RangeEditInitial | null, anchor: RangeEditAnchor | null): Promise<EditOutcome> => {
    const sameChronicle = chronicleGuard();
    const result = await presenter.editRange({
      categories: categoryOptions.value,
      protocolObservableNames: protocolObservableNames(),
      initial,
      anchor,
      ...timeProps(),
    });
    if (!result || !sameChronicle()) return { kind: 'done', written: false };
    if (result.action === 'delete') return { kind: 'done', written: await submitDelete(result.rangeId) };
    const outcome = await writeEdit(result.edit, {
      createObservable: result.createObservable,
      observableColor: result.observableColor,
    });
    if (outcome !== 'intent-failed') return { kind: 'done', written: outcome === 'written' };
    return {
      kind: 'retry',
      initial: {
        rangeId: result.edit.rangeId ?? initial?.rangeId ?? null,
        categoryId: result.edit.categoryId,
        observableName: result.edit.observableName,
        start: result.edit.start,
        end: result.edit.end,
      },
    };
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
    /** Édition possible (`usePlotEditingAvailability`). */
    available: availability.enabled,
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
