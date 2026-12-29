/**
 * Ce qu'un toucher désigne avec l'outil Ajuster, et ce qu'il ouvre : menu ou
 * éditeur de l'écran, selon le type de la chronique. Un toucher seul n'écrit
 * jamais ; un choix du menu écrit une action (`apply`).
 */
import { useI18n } from 'vue-i18n';
import {
  planAdjust,
  resolveGraphEditingPolicy,
  type AdjustAction,
  type AdjustMark,
  type AdjustModel,
  type AdjustRefusal,
  type IProtocolItem,
  type StateRange,
} from '@actograph/core';
import { DENSE_ZOOM_FACTOR, type AdjustTapEvent, type PixiApp } from '@actograph/graph';
import { resolveObservableChartColor } from '@services/observations/protocol-graph-preferences.utils';
import type { IProtocol } from '@services/observations/interface';
import type { EventPanelController } from 'src/composables/use-event-panel';
import { useObservation } from 'src/composables/use-observation';
import { useRangeDuration } from 'src/composables/use-range-duration';
import type { useRangeEditing } from 'src/composables/use-range-editing';
import { askDialog } from 'src/utils/dialog-promise';
import { resolvePlotEditTarget, roundPlotClickTime } from 'src/utils/graph-plot-edit';
import { zoomedVisibleRange, type TimeBoundsMs } from 'src/utils/graph-time-range';
import AdjustSegmentMenu, {
  type AdjustMenuAction,
  type AdjustMenuChoice,
  type AdjustMenuSection,
} from '@components/graph-tools/AdjustSegmentMenu.vue';
import type { AdjustSnap } from './adjust-engine-binding';
import { useAdjustSummaryText } from './use-adjust-summary-text';

/** Période affichée, par le même chemin que la réglette de temps. */
export interface AdjustTimeRange {
  /** `null` : toute la chronique. */
  shown: () => TimeBoundsMs | null;
  data: () => TimeBoundsMs | null;
  set: (range: TimeBoundsMs) => void;
}

export interface AdjustTapOptions {
  /** L'outil Ajuster est en service. */
  isActive: () => boolean;
  currentModel: () => AdjustModel;
  protocol: () => IProtocolItem[];
  snap: AdjustSnap;
  /** Écrit une action ; un refus est déjà affiché. */
  apply: (action: AdjustAction) => Promise<unknown>;
  notifyRefusal: (reason: AdjustRefusal) => void;
  rangeEditing: ReturnType<typeof useRangeEditing>;
  eventPanel: EventPanelController;
  timeRange: AdjustTimeRange;
}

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

const rangesOf = (model: AdjustModel): StateRange[] => model.ranges.categories.flatMap((category) => category.ranges);

/** État qui commence (changement) ou se termine (fin explicite) à ce repère. */
const rangeOfMark = (model: AdjustModel, mark: AdjustMark): StateRange | undefined =>
  rangesOf(model).find((range) => (mark.kind === 'change' ? range.startReadingId : range.endReadingId) === mark.id);

/** Événement en trait vertical sous le point : seul son repère, en haut, est une cible du moteur. */
const eventLineAt = (pixiApp: PixiApp, model: AdjustModel, client: { x: number; y: number }) => {
  const hit = pixiApp.hitTestEventAt(client.x, client.y);
  if (!hit) return undefined;
  const refs = [`id:${hit.readingId}`, `tmp:${hit.readingTempId}`];
  const events = model.marks.filter((mark) => mark.kind === 'event' && mark.categoryId === hit.categoryId);
  return events.find((mark) => refs.includes(mark.id))
    ?? events.find((mark) => mark.observableName === hit.observableName && mark.atMs === hit.timeMs);
};

const anchorOf = ({ client }: AdjustTapEvent) => ({ clientX: client.x, clientY: client.y });

export function useAdjustTap(options: AdjustTapOptions) {
  const { t } = useI18n();
  const observation = useObservation();
  const { formatInstant, formatInstants } = useAdjustSummaryText();
  const { formatRangeDuration } = useRangeDuration();
  const { apply, currentModel, eventPanel, protocol, rangeEditing } = options;

  const currentId = () => observation.sharedState.currentObservation?.id ?? null;
  const timeOptions = () => ({
    timeKind: rangeEditing.timeKind.value,
    timeZone: rangeEditing.timeZone.value,
    durationOrigin: rangeEditing.durationOrigin.value,
  });

  const resolveSubject = (
    pixiApp: PixiApp,
    model: AdjustModel,
    { target, client }: AdjustTapEvent,
  ): TapSubject | null => {
    if (target.kind === 'mark' || target.kind === 'dense') {
      const mark = model.marks.find((candidate) => candidate.id === target.id);
      if (!mark) return null;
      if (target.kind === 'dense' || mark.kind === 'event') return { kind: target.kind === 'dense' ? 'dense' : 'event', mark };
      const range = rangeOfMark(model, mark);
      return range ? { kind: 'segment', range, atMs: null } : null;
    }
    const event = eventLineAt(pixiApp, model, client);
    if (event) return { kind: 'event', mark: event };
    if (target.kind === 'segment') {
      const range = rangesOf(model).find((candidate) => candidate.id === target.id);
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
    return choice && options.isActive() && currentId() === id ? choice : null;
  };

  /** « À partir de 04:28 », « À partir du 24/12/2026 » : la tournure suit ce qui est affiché. */
  const labelAt = (key: 'switch' | 'add', ms: number): string => {
    const { texts: [time], dated } = formatInstants([ms]);
    return t(`graphTools.menu.${key}${dated ? 'Date' : ''}`, { time });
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
        label: labelAt('switch', atMs),
        options: choices(model, categoryId, switchTo),
      });
    }
    const { start, end } = range;
    const { texts, dated } = formatInstants([start, ...(end ? [end] : [])].map((date) => date.getTime()));
    const duration = end && formatRangeDuration.value(end.getTime() - start.getTime(), { start, end });
    const period = `graphTools.menu.${end ? 'period' : 'periodOpen'}${dated ? 'Date' : ''}`;
    const choice = await askMenu({
      heading: range.observableName,
      detail: t(period, { start: texts[0], end: texts[1], duration }),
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
    const offered = choices(model, categoryId, add, observableName);
    if (offered.length === 0) {
      // Hors séance, pendant une pause : dit pourquoi plutôt que de rester muet.
      const name = model.categories.find((category) => category.categoryId === categoryId)?.observableNames[0];
      const plan = name === undefined ? null : planAdjust(model, add(name));
      if (plan && !plan.ok) options.notifyRefusal(plan.reason);
      return;
    }
    const choice = await askMenu({
      heading: protocol().find((item) => item.id === categoryId)?.name ?? '',
      sections: [{ kind: 'add', label: labelAt('add', atMs), options: offered }],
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
    // Le cadrage qui suit remet à plat la loupe et un temps trop étiré.
    const magnification = Math.max(1, pixiApp.getZoomLevel()) * Math.max(1, pixiApp.getAxisStretch().x);
    const zoomed = shown && zoomedVisibleRange(
      shown, data, mark.atMs, (shown.endMs - shown.startMs) / magnification / DENSE_ZOOM_FACTOR);
    // Au même instant, agrandir ne suffit pas toujours : les dates se corrigent alors dans l'éditeur.
    const together = model.marks.some((other) => other.id !== mark.id && other.atMs === mark.atMs);
    const range = together && mark.kind !== 'event' ? rangeOfMark(model, mark) : undefined;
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
      if (pixiApp.isViewMoved() || pixiApp.getTimeFit()?.whole === false) await pixiApp.fitView();
    } else if (choice?.kind === 'exact') {
      await openEditor(range ? { kind: 'segment', range, atMs: null } : { kind: 'event', mark }, event);
    }
  };

  let asking = false;
  const onTap = async (pixiApp: PixiApp, event: AdjustTapEvent): Promise<void> => {
    if (!options.isActive() || asking) return;
    const model = currentModel();
    const subject = resolveSubject(pixiApp, model, event);
    if (!subject) return;
    const { tap } = resolveGraphEditingPolicy(observation.sharedState.currentObservation);
    if (subject.kind !== 'dense' && tap === 'editor') {
      await openEditor(subject, event);
      return;
    }
    const snap = (ms: number, categoryId: string) => options.snap(ms, {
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

  return { onTap };
}
