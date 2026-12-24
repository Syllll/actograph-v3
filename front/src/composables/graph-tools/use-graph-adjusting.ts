/**
 * Outil Ajuster côté front, le même sur la page Graphe et dans l'Atelier :
 * donne au moteur les cibles et l'accrochage, écrit ce qu'un glisser a changé,
 * et ouvre ce qu'un toucher demande (menu ou éditeur, selon le type de la
 * chronique). Un toucher seul n'écrit jamais.
 */
import { computed, effectScope, inject, ref, toRaw, watch } from 'vue';
import { Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import {
  buildAdjustModel,
  planAdjust,
  resolveGraphEditingPolicy,
  snapAdjustTime,
  type AdjustAction,
  type AdjustMark,
  type AdjustModel,
  type AdjustRefusal,
  type IProtocolItem,
  type IReading as ICoreReading,
  type StateRange,
} from '@actograph/core';
import {
  DENSE_ZOOM_FACTOR,
  type AdjustDensityEvent,
  type AdjustDropEvent,
  type AdjustTapEvent,
  type PixiApp,
} from '@actograph/graph';
import { resolveObservableChartColor } from '@services/observations/protocol-graph-preferences.utils';
import type { IProtocol } from '@services/observations/interface';
import { useEventPanel } from 'src/composables/use-event-panel';
import { useObservation } from 'src/composables/use-observation';
import { useRangeDuration } from 'src/composables/use-range-duration';
import {
  dialogRangeEditingPresenter,
  RANGE_EDITING_PRESENTER,
  useRangeEditing,
} from 'src/composables/use-range-editing';
import { askDialog } from 'src/utils/dialog-promise';
import { resolvePlotEditTarget, roundPlotClickTime } from 'src/utils/graph-plot-edit';
import { zoomedVisibleRange, type TimeBoundsMs } from 'src/utils/graph-time-range';
import AdjustSegmentMenu, {
  type AdjustMenuAction,
  type AdjustMenuChoice,
  type AdjustMenuSection,
} from '@components/graph-tools/AdjustSegmentMenu.vue';
import { useAdjustSummaryText } from './use-adjust-summary-text';
import { runGraphWrite } from './use-graph-history';
import { useGraphTools } from './use-graph-tools';
import { useReadingsBatch } from './use-readings-batch';

/** Portée de l'aimant des relevés des autres catégories. */
const MAGNET_PX = 6;

export interface GraphAdjustingOptions {
  /** Exécute une fonction juste avant chaque redessin complet (`useGraph`). */
  onBeforeRedraw: (prepare: () => void) => () => void;
  /** Période affichée, par le même chemin que la réglette de temps. */
  timeRange: {
    /** `null` : toute la chronique. */
    shown: () => TimeBoundsMs | null;
    data: () => TimeBoundsMs | null;
    set: (range: TimeBoundsMs) => void;
  };
}

/** Points trop rapprochés sur le graphe monté, pour le bandeau (`AdjustHintBar`). */
export const adjustDenseCount = ref(0);

/** Ce qu'un toucher désigne. */
type TapSubject =
  | { kind: 'dense'; mark: AdjustMark }
  | { kind: 'event'; mark: AdjustMark }
  /** `atMs` : instant touché, `null` sur une poignée. */
  | { kind: 'segment'; range: StateRange; atMs: number | null }
  /** Ligne ou bandeau vide à cet instant. */
  | { kind: 'row'; categoryId: string; continuous: boolean; observableName: string | null; atMs: number };

interface AdjustMenu {
  heading: string;
  detail?: string;
  sections?: AdjustMenuSection[];
  actions?: AdjustMenuAction[];
}

/** Crochet des essais de bout en bout : les cibles du canevas, seulement s'il est demandé. */
interface E2eWindow {
  __ACTOGRAPH_E2E__?: boolean;
  __ACTOGRAPH_ADJUST_TARGETS__?: () => ReturnType<PixiApp['getAdjustScreenTargets']>;
}

export function useGraphAdjusting(options: GraphAdjustingOptions) {
  const { t } = useI18n();
  const observation = useObservation();
  const { tool, availability } = useGraphTools();
  const { commit } = useReadingsBatch();
  const { formatInstant } = useAdjustSummaryText();
  const { formatRangeDuration } = useRangeDuration();
  const rangeEditing = useRangeEditing();
  const presenter = inject(RANGE_EDITING_PRESENTER, dialogRangeEditingPresenter);
  const eventPanel = useEventPanel({
    confirmStartMove: (question) => (presenter.confirmStartMove ?? presenter.confirm)(question),
  });

  const active = computed(() => tool.value === 'adjust' && availability.enabled.value);
  const currentId = () => observation.sharedState.currentObservation?.id ?? null;
  const protocol = () => toRaw(observation.protocol.sharedState.currentProtocol?._items ?? []) as unknown as IProtocolItem[];
  /** Toujours recalculé : un relevé peut changer sur place (identifiant donné par l'API). */
  const currentModel = (): AdjustModel => buildAdjustModel(
    toRaw(observation.readings.sharedState.currentReadings) as unknown as ICoreReading[], protocol());

  const timeOptions = () => ({
    timeKind: rangeEditing.timeKind.value,
    timeZone: rangeEditing.timeZone.value,
    durationOrigin: rangeEditing.durationOrigin.value,
  });

  const notifyRefusal = (reason: AdjustRefusal) => {
    Notify.create({ type: 'warning', message: t(`graphTools.refused.${reason}`) });
  };

  /**
   * Écrit une action. Rend faux si rien n'a été écrit ; la raison est déjà
   * affichée. Le plan part des relevés laissés par les écritures en cours : une
   * annulation demandée juste avant est prise en compte.
   */
  const apply = async (action: AdjustAction): Promise<boolean> => {
    const id = currentId();
    await runGraphWrite(async () => undefined);
    if (!active.value || currentId() !== id) return false;
    const plan = planAdjust(currentModel(), action);
    if (!plan.ok) {
      notifyRefusal(plan.reason);
      return false;
    }
    return commit(plan);
  };

  const findRange = (model: AdjustModel, matches: (range: StateRange) => boolean): StateRange | undefined =>
    model.ranges.categories.flatMap((category) => category.ranges).find(matches);

  /** Événement en trait vertical sous le point : seul son repère, en haut, est une cible du moteur. */
  const eventLineAt = (pixiApp: PixiApp, model: AdjustModel, client: { x: number; y: number }) => {
    const hit = pixiApp.hitTestEventAt(client.x, client.y);
    if (!hit) return undefined;
    const refs = [`id:${hit.readingId}`, `tmp:${hit.readingTempId}`];
    const events = model.marks.filter((mark) => mark.kind === 'event' && mark.categoryId === hit.categoryId);
    return events.find((mark) => refs.includes(mark.id))
      ?? events.find((mark) => mark.observableName === hit.observableName && mark.atMs === hit.timeMs);
  };

  const resolveSubject = (
    pixiApp: PixiApp,
    model: AdjustModel,
    { target, client }: AdjustTapEvent,
  ): TapSubject | null => {
    if (target.kind === 'mark' || target.kind === 'dense') {
      const mark = model.marks.find((candidate) => candidate.id === target.id);
      if (!mark) return null;
      if (target.kind === 'dense' || mark.kind === 'event') return { kind: target.kind === 'dense' ? 'dense' : 'event', mark };
      const range = findRange(model, (candidate) =>
        (mark.kind === 'change' ? candidate.startReadingId : candidate.endReadingId) === mark.id);
      return range ? { kind: 'segment', range, atMs: null } : null;
    }
    const event = eventLineAt(pixiApp, model, client);
    if (event) return { kind: 'event', mark: event };
    if (target.kind === 'segment') {
      const range = findRange(model, (candidate) => candidate.id === target.id);
      return range ? { kind: 'segment', range, atMs: target.timeMs } : null;
    }
    const category = model.categories.find((candidate) => candidate.categoryId === target.categoryId);
    if (target.kind !== 'row' || !category) return null;
    // À côté du trait mais sur sa ligne : c'est encore cet état.
    const hit = pixiApp.hitTestAtClient(client.x, client.y);
    const found = hit && resolvePlotEditTarget(hit, model.ranges, timeOptions());
    if (found?.kind === 'edit') return { kind: 'segment', range: found.range, atMs: target.timeMs };
    const observableName = target.observableName ?? null;
    return {
      kind: 'row',
      categoryId: category.categoryId,
      continuous: category.continuous,
      observableName: observableName && category.observableNames.includes(observableName) ? observableName : null,
      atMs: target.timeMs,
    };
  };

  const anchorOf = ({ client }: AdjustTapEvent) => ({ clientX: client.x, clientY: client.y });

  /** Ouvre l'éditeur de l'écran sur ce qui est désigné, en création sur une ligne vide. */
  const openEditor = async (subject: Exclude<TapSubject, { kind: 'dense' }>, event: AdjustTapEvent) => {
    const anchor = anchorOf(event);
    if (subject.kind === 'event') {
      eventPanel.edit(subject.mark.categoryId, subject.mark.id, anchor);
    } else if (subject.kind === 'segment') {
      eventPanel.close();
      await rangeEditing.editRange(subject.range, { anchor });
    } else {
      const start = roundPlotClickTime(subject.atMs, timeOptions());
      const { categoryId, observableName } = subject;
      if (!subject.continuous) {
        eventPanel.create(categoryId, start, anchor, observableName ?? '');
        return;
      }
      eventPanel.close();
      await rangeEditing.openEditor({ categoryId, observableName, start, end: null }, { anchor });
    }
  };

  /** Observables proposés : ceux dont le choix donnerait bien une écriture. */
  const choices = (
    model: AdjustModel,
    categoryId: string,
    toAction: (observableName: string) => AdjustAction,
    first: string | null = null,
  ): AdjustMenuSection['options'] => {
    const names = model.categories.find((category) => category.categoryId === categoryId)?.observableNames ?? [];
    const current = observation.protocol.sharedState.currentProtocol as unknown as IProtocol | null;
    const observables = protocol().find((item) => item.id === categoryId)?.children ?? [];
    return (first ? [first, ...names.filter((name) => name !== first)] : [...names])
      .filter((name) => planAdjust(model, toAction(name)).ok)
      .map((name) => ({
        name,
        color: resolveObservableChartColor(
          observables.find((child) => child.name === name)?.id ?? '', categoryId, current),
      }));
  };

  /** Rend `null` si la chronique, l'outil ou les droits ont changé pendant que le menu était ouvert. */
  const askMenu = async (menu: AdjustMenu, client: AdjustTapEvent['client']): Promise<AdjustMenuChoice | null> => {
    const id = currentId();
    const choice = await askDialog<AdjustMenuChoice>({
      component: AdjustSegmentMenu,
      componentProps: { ...menu, client },
    });
    return choice && active.value && currentId() === id ? choice : null;
  };

  const snapTime = (
    ms: number,
    ctx: { msPerPixel: number; min: number; max: number },
    categoryId: string,
    marks: readonly AdjustMark[],
  ): number => {
    const { timeKind, timeZone, durationOrigin } = timeOptions();
    return snapAdjustTime(ms, {
      ...ctx,
      dateOnly: timeKind === 'date',
      magnets: marks.filter((mark) => mark.categoryId !== categoryId).map((mark) => mark.atMs),
      magnetPx: MAGNET_PX,
      timeZone,
      ...(durationOrigin ? { originMs: durationOrigin.getTime() } : {}),
    });
  };

  const openSegmentMenu = async (
    model: AdjustModel,
    subject: Extract<TapSubject, { kind: 'segment' }>,
    event: AdjustTapEvent,
    snap: (ms: number, categoryId: string) => number,
  ) => {
    const { range } = subject;
    const { categoryId } = range;
    const atMs = subject.atMs === null ? null : snap(subject.atMs, categoryId);
    const replace = (observableName: string): AdjustAction =>
      ({ kind: 'change-observable', segmentId: range.id, observableName });
    const switchTo = (observableName: string): AdjustAction =>
      ({ kind: 'switch-from', categoryId, atMs: atMs as number, observableName });
    const sections: AdjustMenuSection[] = [
      { kind: 'replace', label: t('graphTools.menu.replace'), options: choices(model, categoryId, replace) },
    ];
    if (atMs !== null) {
      sections.push({
        kind: 'switch',
        label: t('graphTools.menu.switch', { time: formatInstant(atMs) }),
        options: choices(model, categoryId, switchTo),
      });
    }
    const start = formatInstant(range.start.getTime());
    const { start: startDate, end } = range;
    const choice = await askMenu({
      heading: range.observableName,
      detail: end
        ? t('graphTools.menu.period', {
          start,
          end: formatInstant(end.getTime()),
          duration: formatRangeDuration.value(end.getTime() - startDate.getTime(), { start: startDate, end }),
        })
        : t('graphTools.menu.periodOpen', { start }),
      sections: sections.filter((section) => section.options.length > 0),
      actions: [
        { kind: 'delete', label: t('graphTools.menu.deleteSegment') },
        { kind: 'exact', label: t('graphTools.menu.exactSegment') },
      ],
    }, event.client);
    if (choice?.kind === 'replace') await apply(replace(choice.observableName));
    else if (choice?.kind === 'switch') await apply(switchTo(choice.observableName));
    else if (choice?.kind === 'delete') await apply({ kind: 'delete-segment', segmentId: range.id });
    else if (choice?.kind === 'exact') await openEditor(subject, event);
  };

  const openEventMenu = async (subject: Extract<TapSubject, { kind: 'event' }>, event: AdjustTapEvent) => {
    const { mark } = subject;
    const choice = await askMenu({
      heading: mark.observableName,
      detail: formatInstant(mark.atMs),
      actions: [
        { kind: 'delete', label: t('graphTools.menu.deleteEvent') },
        { kind: 'exact', label: t('graphTools.menu.exactEvent') },
      ],
    }, event.client);
    if (choice?.kind === 'delete') await apply({ kind: 'delete-event', markId: mark.id });
    else if (choice?.kind === 'exact') await openEditor(subject, event);
  };

  const openRowMenu = async (
    model: AdjustModel,
    { categoryId, continuous, observableName, atMs: touchedMs }: Extract<TapSubject, { kind: 'row' }>,
    event: AdjustTapEvent,
    snap: (ms: number, categoryId: string) => number,
  ) => {
    const atMs = snap(touchedMs, categoryId);
    const add = (name: string): AdjustAction =>
      ({ kind: continuous ? 'switch-from' : 'add-event', categoryId, atMs, observableName: name });
    const options = choices(model, categoryId, add, observableName);
    if (options.length === 0) {
      // Hors séance, pendant une pause : dit pourquoi plutôt que de rester muet.
      const name = model.categories.find((category) => category.categoryId === categoryId)?.observableNames[0];
      const plan = name === undefined ? null : planAdjust(model, add(name));
      if (plan && !plan.ok) notifyRefusal(plan.reason);
      return;
    }
    const label = timeOptions().timeKind === 'date' ? 'graphTools.menu.addDate' : 'graphTools.menu.add';
    const choice = await askMenu({
      heading: protocol().find((item) => item.id === categoryId)?.name ?? '',
      sections: [{ kind: 'add', label: t(label, { time: formatInstant(atMs) }), options }],
    }, event.client);
    if (choice?.kind === 'add') await apply(add(choice.observableName));
  };

  /** « Agrandir ici » : la partie visible de la période est divisée, et la loupe remise à zéro. */
  const openDenseMenu = async (
    pixiApp: PixiApp,
    model: AdjustModel,
    { mark }: Extract<TapSubject, { kind: 'dense' }>,
    event: AdjustTapEvent,
  ) => {
    const data = options.timeRange.data();
    const shown = options.timeRange.shown() ?? data;
    const magnification = Math.max(1, pixiApp.getZoomLevel());
    const zoomed = shown && zoomedVisibleRange(
      shown, data, mark.atMs, (shown.endMs - shown.startMs) / magnification / DENSE_ZOOM_FACTOR);
    // Au même instant, agrandir ne suffit pas toujours : les dates se corrigent alors dans l'éditeur.
    const together = model.marks.some((other) => other.id !== mark.id && other.atMs === mark.atMs);
    const range = together && mark.kind !== 'event'
      ? findRange(model, (candidate) =>
        (mark.kind === 'change' ? candidate.startReadingId : candidate.endReadingId) === mark.id)
      : undefined;
    const exact = together && (mark.kind === 'event' || !!range);
    const choice = await askMenu({
      heading: t('graphTools.menu.dense'),
      detail: together ? t('graphTools.menu.denseSameInstant') : '',
      actions: [
        ...(zoomed ? [{ kind: 'zoom' as const, label: t('graphTools.menu.zoom') }] : []),
        ...(exact ? [{
          kind: 'exact' as const,
          label: t(mark.kind === 'event' ? 'graphTools.menu.exactEvent' : 'graphTools.menu.exactSegment'),
        }] : []),
      ],
    }, event.client);
    if (choice?.kind === 'zoom' && zoomed) {
      options.timeRange.set(zoomed);
      if (pixiApp.isViewMoved()) await pixiApp.fitView();
    } else if (choice?.kind === 'exact') {
      await openEditor(range ? { kind: 'segment', range, atMs: null } : { kind: 'event', mark }, event);
    }
  };

  let asking = false;
  const onTap = async (pixiApp: PixiApp, event: AdjustTapEvent): Promise<void> => {
    if (!active.value || asking) return;
    const model = currentModel();
    const subject = resolveSubject(pixiApp, model, event);
    if (!subject) return;
    const { tap } = resolveGraphEditingPolicy(observation.sharedState.currentObservation);
    if (subject.kind !== 'dense' && tap === 'editor') {
      await openEditor(subject, event);
      return;
    }
    const snap = (ms: number, categoryId: string) => snapTime(ms, {
      msPerPixel: pixiApp.getMsPerPixel() ?? 1, min: Number.NEGATIVE_INFINITY, max: Number.POSITIVE_INFINITY,
    }, categoryId, model.marks);
    asking = true;
    try {
      if (subject.kind === 'dense') await openDenseMenu(pixiApp, model, subject, event);
      else if (subject.kind === 'event') await openEventMenu(subject, event);
      else if (subject.kind === 'segment') await openSegmentMenu(model, subject, event, snap);
      else await openRowMenu(model, subject, event, snap);
    } finally {
      asking = false;
    }
  };

  const toAction = (drop: AdjustDropEvent): AdjustAction => {
    if (drop.gesture === 'move-mark') return { kind: 'move-mark', markId: drop.id, toMs: drop.toMs };
    if (drop.gesture === 'move-segment') return { kind: 'move-segment', segmentId: drop.id, deltaMs: drop.deltaMs };
    return { kind: 'change-observable', segmentId: drop.id, observableName: drop.observableName };
  };

  /** Branche un graphe prêt ; rend la fonction de débranchement. */
  const attach = (pixiApp: PixiApp): (() => void) => {
    let marks: readonly AdjustMark[] = [];
    /** Dernières cibles données : les redonner annulerait un geste en cours. */
    let pushed: string | null = null;
    const push = () => {
      const model = active.value ? currentModel() : null;
      const targets = model && {
        marks: model.marks, segments: model.segments, categories: model.categories, spans: model.spans,
      };
      const signature = JSON.stringify(targets);
      if (signature === pushed) return;
      pushed = signature;
      marks = targets?.marks ?? [];
      pixiApp.setAdjustTargets(targets);
    };

    pixiApp.setAdjustOptions({
      snapTime: (ms, { categoryId, ...ctx }) => snapTime(ms, ctx, categoryId, marks),
      formatTime: formatInstant,
    });
    const onDrop = async (drop: AdjustDropEvent) => {
      let written = false;
      try {
        written = await apply(toAction(drop));
      } finally {
        // Écrit : l'aperçu part avec le redessin des relevés.
        if (!written) pixiApp.clearAdjustPreview();
      }
    };
    const onTapEvent = (event: AdjustTapEvent) => { void onTap(pixiApp, event); };
    const onDensity = ({ denseGroups }: AdjustDensityEvent) => { adjustDenseCount.value = denseGroups; };
    pixiApp.events.on('adjustDrop', onDrop);
    pixiApp.events.on('adjustTap', onTapEvent);
    pixiApp.events.on('adjustDensity', onDensity);

    const e2e = window as unknown as E2eWindow;
    if (e2e.__ACTOGRAPH_E2E__ === true) {
      e2e.__ACTOGRAPH_ADJUST_TARGETS__ = () => pixiApp.getAdjustScreenTargets();
    }

    const scope = effectScope(true);
    scope.run(() => {
      // Les relevés et le protocole qui changent passent par le redessin.
      watch(active, push, { immediate: true });
      watch(currentId, () => eventPanel.close());
    });
    const stopRedraw = options.onBeforeRedraw(push);

    return () => {
      scope.stop();
      stopRedraw();
      pixiApp.events.off('adjustDrop', onDrop);
      pixiApp.events.off('adjustTap', onTapEvent);
      pixiApp.events.off('adjustDensity', onDensity);
      delete e2e.__ACTOGRAPH_ADJUST_TARGETS__;
      adjustDenseCount.value = 0;
    };
  };

  return { eventPanel, attach };
}
