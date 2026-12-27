import { Application } from 'pixi.js';
import type { AxisLabelDescriptor } from '../../layers/AxisLabelOverlay';
import { BaseGroup } from '../../lib/base-group';
import { BaseGraphic } from '../../lib/base-graphic';
import type { IReading, IObservation } from '@actograph/core';
import {
  getGraphDisplayTimeBounds,
  ObservationModeEnum,
  ReadingTypeEnum,
  TimeDisplayFormatEnum,
} from '@actograph/core';
import { YAxis } from './y-axis';
import {
  formatCalendarFixed,
  formatChronometerFixed,
  getCalendarFixedFormatNotation,
  getFixedFormatPeriodMs,
  getFixedFormatResolutionMs,
  type HoverTimePrecision,
} from '../../utils/duration.utils';
import { CHRONOMETER_T0 } from '../../utils/chronometer.constants';
import { safeMoveTo, safeLineTo, safeStrokeLine } from '../../utils/safe-graphics.utils';
import {
  AXIS_LABEL_OFFSET,
  AXIS_TICK_LENGTH,
  worldLabelOffsetForStretch,
  worldTickLengthForStretch,
} from '../../utils/tick-stretch.utils';
import { AxisStrokeCommitState } from '../../utils/axis-stroke-commit';
import type { IGraphRenderOptions } from '../../types/graph-render-options';
import { DEFAULT_GRAPH_RENDER_OPTIONS, normalizeGraphRenderOptions } from '../../types/graph-render-options';

import { measureAxisTextWidth } from '../../utils/text-metrics.utils';
import { isLegacyEpochStart } from '../../utils/legacy-epoch-start.utils';
import { rotatedLabelBounds } from '../../utils/axis-label-layout.utils';
import {
  computeCalendarTickPlan,
  DEFAULT_CALENDAR_MAX_TICKS,
  resolveAxisOriginMs,
  type CalendarTickUnit,
} from '../../utils/calendar-ticks.utils';
import { planTimeAxis, type TimeAxisPlanInput, type TimeAxisStep } from '../../utils/time-axis-scale.utils';
import {
  clampTimeRangeToData,
  toTimeRangeMs,
  type GraphTimeRangeInput,
  type TimeRangeMs,
} from '../../utils/time-range.utils';

/** Formes les plus hautes de l'échelle adaptative : elles fixent la marge basse stable. */
const STABLE_MARGIN_MONTH_LABEL = '00/0000';
const STABLE_MARGIN_TIME_LABEL = '00:00:00';
/**
 * Écart minimal entre deux graduations d'une unité choisie (menu
 * « Graduations »), en px : l'unité demandée est gardée tant que ses traits
 * restent distincts, et ses libellés sont éclaircis s'ils ne tiennent pas.
 */
const CALENDAR_UNIT_TICK_GAP_PX = 14;
/** Écart entre le bas des libellés de graduation et la mention de l'axe, en px écran. */
const MENTION_GAP_PX = 3;

export class xAxis extends BaseGroup {
  private displayGraphic: BaseGraphic;
  private paintGraphic: BaseGraphic;
  /** Cible de dessin courante (paint buffer pendant beginPaint…commitPaint). */
  private graphic: BaseGraphic;
  private readings: IReading[] = [];
  private yAxis: YAxis;
  private pixelsPerMsec = 0;
  private axisStartTimeInMsec = 0;
  private axisEndTimeInMsec = 0;
  /** Borne de début des données avant l'origine d'axe (START ou premier relevé). */
  private rawMinTimeInMsec = 0;
  /** Min/max timestamps from setData (START/STOP or sorted bounds), origine d'axe comprise. */
  private minTimeInMsec = 0;
  private maxTimeInMsec = 0;
  /** True once setData received readings (data bounds are meaningful). */
  private hasDataBounds = false;
  /** Plage demandée par l'appelant (non bornée), réappliquée à chaque setData. */
  private requestedTimeRange: TimeRangeMs | null = null;
  /** Plage visible effective, bornée aux données ; null = toute la chronique. */
  private visibleTimeRange: TimeRangeMs | null = null;
  /** Export « chronique entière » : plage ignorée le temps d'une capture. */
  private timeRangeSuspended = false;
  private graphRenderOptions: IGraphRenderOptions = { ...DEFAULT_GRAPH_RENDER_OPTIONS };

  private axisStretch = { x: 1, y: 1 };
  private readonly strokeCommit = new AxisStrokeCommitState();

  private styleOptions = {
    axis: { color: 'black', width: 2 },
    tick: { color: 'black', width: 1, length: AXIS_TICK_LENGTH },
    label: { color: 'black', fontSize: 12, fontFamily: 'Arial' },
    /** Mention sous les libellés, à droite (ex. "(hh:mn:sec)", "12/03/2024") : voir getFormatMentionText(). */
    formatMention: { color: '#666666', fontSize: 11, fontFamily: 'Arial', fontStyle: 'italic' as const },
  };

  private ticks: {
    dateTime: Date;
    label: string;
    /** Largeur du libellé à plat, mesurée une fois à la construction. */
    labelWidth?: number;
    /** Rang d'éclaircissage des libellés (voir time-axis-scale.utils). */
    priority?: number;
    pos?: number;
  }[] = [];
  /**
   * Graduations à refaire avant la prochaine lecture : données, plage visible
   * ou options ont changé. Le calcul est différé pour ne pas le refaire à
   * chaque événement de la réglette, seulement une fois par image dessinée.
   */
  private ticksDirty = false;
  /** Longueur d'axe (px écran, arrondie) pour laquelle les graduations ont été calculées. */
  private plannedAxisLengthPx: number | null = null;
  /** Pas de l'échelle adaptative en cours, `null` avec une unité calendaire choisie. */
  private timeAxisStep: TimeAxisStep | null = null;
  /** Date de la plage quand les libellés ne portent que l'heure (mention de fin d'axe). */
  private contextLabel: string | null = null;
  /** True quand les graduations courantes suivent l'unité calendaire choisie. */
  private calendarTicksActive = false;
  /**
   * Plage en cours de réglage (poignée de la réglette tenue) : le pas affiché
   * est gardé tant qu'il reste acceptable, pour ne pas clignoter sur un seuil.
   */
  private rangeInteractive = false;
  /** Format fixe d'heure remplacé par les libellés de l'échelle (pas au-delà de sa période). */
  private fixedFormatFallback = false;
  /** Le pas affiché vient du maintien pendant le geste et laisse trop peu de libellés. */
  private heldOutsideTarget = false;
  /** Échelle imposée par l'hôte, `null` d'ordinaire. */
  private hostRange: TimeRangeMs | null = null;
  /** Un geste vient de finir sur un pas à rejouer : un dessin reste à demander. */
  private settlePending = false;
  /**
   * Graduations de la dernière scène dessinée, avec leur position. Les
   * libellés affichés viennent d'elles, pas du plan : un plan recalculé entre
   * deux dessins (réglette, accesseur) ne vide jamais l'axe à l'écran.
   */
  private drawnTicks: { timeMs: number; label: string; labelWidth: number; priority?: number; pos: number }[] = [];
  /** Mention affichée avec la dernière scène dessinée. */
  private drawnMention: string | null = null;
  private axisStart: { x: number; y: number } | null = null;
  private axisEnd: { x: number; y: number } | null = null;

  public setAxisStretch(stretch: { x: number; y: number }): void {
    this.axisStretch = { x: stretch.x, y: stretch.y };
  }

  public getAxisStart() {
    return { ...this.axisStart };
  }

  public getAxisEnd() {
    return { ...this.axisEnd };
  }

  constructor(app: Application, yAxis: YAxis) {
    super(app);
    this.yAxis = yAxis;
    this.displayGraphic = new BaseGraphic(this.app);
    this.paintGraphic = new BaseGraphic(this.app);
    this.paintGraphic.visible = false;
    this.addChild(this.displayGraphic);
    this.addChild(this.paintGraphic);
    this.graphic = this.paintGraphic;
  }

  public beginPaint(): void {
    this.graphic = this.paintGraphic;
    this.paintGraphic.clear();
    this.paintGraphic.x = 0;
    this.paintGraphic.y = 0;
    this.x = 0;
    this.y = 0;
    this.scale.set(1);
    this.rotation = 0;
    this.strokeCommit.beginPaint();
  }

  public commitPaint(): void {
    if (!this.hasPaintContent()) {
      this.paintGraphic.clear();
      this.graphic = this.displayGraphic;
      this.strokeCommit.commit(false);
      return;
    }

    this.displayGraphic.visible = false;
    this.paintGraphic.visible = true;

    const previousDisplay = this.displayGraphic;
    this.displayGraphic = this.paintGraphic;
    this.paintGraphic = previousDisplay;

    this.paintGraphic.visible = false;
    this.paintGraphic.clear();
    this.graphic = this.displayGraphic;
    this.strokeCommit.commit(true);
  }

  /** True when the visible display Graphic has committed axis strokes. */
  public hasDrawnContent(): boolean {
    return this.axisStart !== null && this.strokeCommit.hasDrawnContent();
  }

  /** True when the back buffer has stroke geometry ready to swap in. */
  public hasPaintContent(): boolean {
    return this.strokeCommit.hasPaintContent(this.paintGraphic);
  }

  private getReadingTimeInMsec(reading: IReading): number | null {
    const timeInMsec = new Date(reading.dateTime).getTime();
    return Number.isFinite(timeInMsec) ? timeInMsec : null;
  }

  /**
   * Position monde d'un instant. Appelée pour chaque relevé, dans chaque
   * couche, à chaque dessin : pas d'allocation sur le chemin courant.
   */
  public getPosFromDateTime(dateTime: Date | string): number {
    const dateTimeInMsec = dateTime instanceof Date ? dateTime.getTime() : new Date(dateTime).getTime();
    let startX = this.yAxis.getDrawnAxisStartX?.();
    if (typeof startX !== 'number') {
      // Doublures de test, ou axe Y pas encore dessiné.
      const axisStart = this.yAxis.getAxisStart();
      if (!axisStart || typeof axisStart.x !== 'number') {
        throw new Error('No axis start found');
      }
      startX = axisStart.x;
    }
    return startX + (dateTimeInMsec - this.axisStartTimeInMsec) * this.pixelsPerMsec;
  }

  public getDateTimeFromPos(xPos: number): Date {
    if (this.pixelsPerMsec === 0) {
      throw new Error('Axis not initialized: pixelsPerMsec is 0');
    }
    const axisStart = this.yAxis.getAxisStart();
    if (!axisStart || axisStart.x === undefined) {
      throw new Error('No axis start found');
    }
    const pixelsFromStart = xPos - axisStart.x;
    const timeDiffInMsec = pixelsFromStart / this.pixelsPerMsec;
    const dateTimeInMsec = this.axisStartTimeInMsec + timeDiffInMsec;
    return new Date(dateTimeInMsec);
  }

  public clear() {
    this.displayGraphic.clear();
    this.paintGraphic.clear();
    this.ticks = [];
    this.pixelsPerMsec = 0;
    this.axisStartTimeInMsec = 0;
    this.axisEndTimeInMsec = 0;
    this.rawMinTimeInMsec = 0;
    this.minTimeInMsec = 0;
    this.maxTimeInMsec = 0;
    this.hasDataBounds = false;
    this.visibleTimeRange = null;
    this.calendarTicksActive = false;
    this.ticksDirty = false;
    this.plannedAxisLengthPx = null;
    this.timeAxisStep = null;
    this.contextLabel = null;
    this.drawnTicks = [];
    this.drawnMention = null;
    this.rangeInteractive = false;
    this.fixedFormatFallback = false;
    this.heldOutsideTarget = false;
    this.settlePending = false;
    this.axisStart = null;
    this.axisEnd = null;
    this.strokeCommit.clear();
    super.clear();
  }

  /**
   * Applique les options de rendu. Les bornes de l'axe (origine, fin d'un
   * état ouvert) et les graduations sont recalculées sans recharger
   * l'observation.
   * @returns true si les bornes ou les instants des graduations ont changé :
   * un dessin complet est nécessaire. false : seuls les libellés ont changé.
   */
  public setGraphRenderOptions(options: IGraphRenderOptions): boolean {
    if (this.hasDataBounds) this.ensureTicks();
    const previous = this.graphRenderOptions;
    const previousTimes = this.ticks.map((tick) => tick.dateTime.getTime());
    const previousBounds = this.getAxisTimeBounds();
    this.graphRenderOptions = normalizeGraphRenderOptions(options);
    this.styleOptions.label.fontSize = this.graphRenderOptions.xAxisFontSize!;
    this.styleOptions.formatMention.fontSize = Math.max(10, this.styleOptions.label.fontSize - 1);
    if (!this.hasDataBounds) return false;

    // Les bornes ne dépendent que de ces options.
    const next = this.graphRenderOptions;
    if (previous.graphAxisUnit !== next.graphAxisUnit || previous.graphAxisOrigin !== next.graphAxisOrigin ||
        previous.timeZone !== next.timeZone) {
      this.minTimeInMsec = this.applyAxisOrigin(this.rawMinTimeInMsec);
      this.visibleTimeRange = clampTimeRangeToData(this.requestedTimeRange, {
        startMs: this.minTimeInMsec,
        endMs: this.maxTimeInMsec,
      });
    }
    this.ticksDirty = true;
    this.ensureTicks();

    const bounds = this.getAxisTimeBounds();
    const moved = bounds.startMs !== previousBounds.startMs || bounds.endMs !== previousBounds.endMs ||
      this.ticks.length !== previousTimes.length ||
      this.ticks.some((tick, index) => tick.dateTime.getTime() !== previousTimes[index]);
    if (!moved) this.relabelDrawnTicks();
    return moved;
  }

  /**
   * Mêmes instants, nouveaux textes (changement de format) : les graduations
   * déjà dessinées gardent leur position et reprennent les libellés du plan,
   * sans redessin du monde.
   */
  private relabelDrawnTicks(): void {
    const planned = new Map(this.ticks.map((tick) => [tick.dateTime.getTime(), tick]));
    for (const drawn of this.drawnTicks) {
      const tick = planned.get(drawn.timeMs);
      if (!tick) continue;
      drawn.label = tick.label;
      drawn.labelWidth = tick.labelWidth ?? this.measureLabelWidth(tick.label);
      drawn.priority = tick.priority;
    }
    if (this.drawnTicks.length > 0) this.drawnMention = this.getFormatMentionText();
  }

  /**
   * Unité calendaire choisie, ou `null` : seulement en mode calendrier et
   * quand l'unité n'est pas `auto` (échelle adaptative).
   */
  private getCalendarTickUnit(): CalendarTickUnit | null {
    if (this.observation?.mode === ObservationModeEnum.Chronometer) return null;
    const unit = this.graphRenderOptions.graphAxisUnit ?? 'auto';
    return unit === 'auto' ? null : unit;
  }

  /**
   * Borne de début de l'axe : l'origine d'axe quand elle précède la borne de
   * début des données (mode calendrier), sinon la borne historique.
   */
  private applyAxisOrigin(rawMinTimeInMsec: number): number {
    if (this.observation?.mode === ObservationModeEnum.Chronometer) return rawMinTimeInMsec;
    const originMs = resolveAxisOriginMs(
      this.graphRenderOptions.graphAxisOrigin,
      this.graphRenderOptions.timeZone,
    );
    return originMs !== null && originMs < rawMinTimeInMsec ? originMs : rawMinTimeInMsec;
  }

  /** True quand l'axe a des graduations (calculées à la demande) qu'un changement de format peut relibeller. */
  public hasTicks(): boolean {
    this.ensureTicks();
    return this.ticks.length > 0;
  }

  /**
   * Plage de temps visible. `null` = toute la chronique. La plage est bornée
   * aux données ; une plage invalide, de largeur nulle, hors données ou
   * couvrant toutes les données revient à `null`. Sans données, la demande
   * est conservée et appliquée au prochain setData.
   * Ne dessine pas : l'appelant planifie un draw.
   * @returns la plage effective après bornage
   */
  public setVisibleTimeRange(
    range: GraphTimeRangeInput | null,
    options?: { interactive?: boolean },
  ): { start: Date; end: Date } | null {
    const interactive = options?.interactive === true;
    const gestureEnds = this.rangeInteractive && !interactive;
    this.rangeInteractive = interactive;
    this.requestedTimeRange = toTimeRangeMs(range);
    if (this.hasDataBounds) {
      const next = clampTimeRangeToData(this.requestedTimeRange, {
        startMs: this.minTimeInMsec,
        endMs: this.maxTimeInMsec,
      });
      const same = next?.startMs === this.visibleTimeRange?.startMs && next?.endMs === this.visibleTimeRange?.endMs;
      this.visibleTimeRange = next;
      // Relâchement sur la plage déjà affichée : l'axe reste tel qu'on vient
      // de le voir, sans saut de pas, sauf si le pas maintenu pendant le geste
      // laisse trop peu de libellés : il est alors rejoué une fois, sans
      // mémoire. Tout autre réglage recalcule l'axe.
      if (gestureEnds && same) {
        if (this.heldOutsideTarget && !this.ticksDirty) {
          this.ticksDirty = true;
          this.settlePending = true;
        }
      } else {
        this.ticksDirty = true;
      }
    }
    return this.getVisibleTimeRange();
  }

  /**
   * À appeler après la fin d'un geste (plage non interactive) : dit s'il faut
   * redessiner alors que la plage n'a pas bougé, parce que le pas maintenu
   * pendant le geste laissait trop peu de libellés.
   */
  public consumeTimeRangeSettle(): boolean {
    const pending = this.settlePending;
    this.settlePending = false;
    return pending;
  }

  /** Plage visible effective, ou `null` quand toute la chronique est affichée. */
  public getVisibleTimeRange(): { start: Date; end: Date } | null {
    if (!this.hasDataBounds || !this.visibleTimeRange) return null;
    return {
      start: new Date(this.visibleTimeRange.startMs),
      end: new Date(this.visibleTimeRange.endMs),
    };
  }

  /** True when the axis is currently scaled on a visible time range. */
  public isTimeRangeActive(): boolean {
    if (this.hostRange) return true;
    return this.hasDataBounds && this.visibleTimeRange !== null && !this.timeRangeSuspended;
  }

  /**
   * Échelle imposée par l'hôte (`PixiApp.setHostFrame`) : non bornée aux
   * données, pour que des chroniques de durées différentes partagent un axe.
   */
  public setHostRange(range: TimeRangeMs | null): void {
    this.hostRange = range;
    this.ticksDirty = true;
  }

  /**
   * Ignore temporairement la plage visible (export de toute la chronique)
   * sans perdre la plage demandée. Ne dessine pas.
   * @returns true si l'échelle de l'axe a changé
   */
  public setTimeRangeSuspended(suspended: boolean): boolean {
    if (this.timeRangeSuspended === suspended) return false;
    this.timeRangeSuspended = suspended;
    if (!this.hasDataBounds || this.visibleTimeRange === null) return false;
    this.ticksDirty = true;
    return true;
  }

  /** Bornes de données (START → dernier STOP), `null` sans relevés. */
  public getDataTimeBounds(): { start: Date; end: Date } | null {
    if (!this.hasDataBounds) return null;
    return { start: new Date(this.minTimeInMsec), end: new Date(this.maxTimeInMsec) };
  }

  /**
   * Abscisse monde de la fin de l'axe temporel (borne de fin, avant la
   * flèche). Disponible après draw().
   */
  public getTimeEndPos(): number | null {
    if (!this.axisStart || !this.axisEnd) return null;
    const x = this.axisEnd.x - 20;
    return Number.isFinite(x) ? x : null;
  }

  /** Labels currently stored on ticks (positions unchanged). */
  public getTickLabels(): readonly string[] {
    this.ensureTicks();
    return this.ticks.map((tick) => tick.label);
  }

  /**
   * Largeur d'un texte pour le style des labels de tick, via un canvas 2D
   * hors-DOM réutilisé (measureText). Fallback grossier si `document` n'est
   * pas disponible (SSR).
   */
  private measureTextWidth(
    text: string,
    fontSize: number,
    fontFamily: string,
    fontStyle?: string,
  ): number {
    return measureAxisTextWidth(text, fontSize, fontFamily, fontStyle);
  }

  private measureLabelWidth(text: string): number {
    return this.measureTextWidth(
      text,
      this.styleOptions.label.fontSize,
      this.styleOptions.label.fontFamily,
    );
  }

  /**
   * Space in screen pixels below X labels, including both inclinations.
   * Auto reserves the inclined case before collision filtering so resizing
   * cannot create a feedback loop between orientation and the available space.
   */
  public getRequiredBottomMargin(): number {
    this.ensureTicks();
    if (this.ticks.length === 0) return 0;

    let extent = this.labelsExtentPx(this.ticks, this.getLabelAngle().angleDeg);
    if (extent === 0) return 0;
    if (this.getFormatMentionText()) {
      extent += MENTION_GAP_PX + this.styleOptions.formatMention.fontSize * 1.2;
    }
    // Même écart que les libellés (getLabelDescriptors), en px écran.
    const labelOffsetFromAxis = AXIS_LABEL_OFFSET;
    const safetyPadding = 8;

    return Math.ceil(labelOffsetFromAxis + extent + safetyPadding);
  }

  /**
   * Place à garder sous l'axe pour ses libellés, stable pendant le zoom : celle
   * des libellés affichés, et au moins celle des formes les plus hautes de
   * l'échelle adaptative, un mois (`00/0000`) ou une heure à la seconde
   * suivie de la mention. Passer des années aux jours, aux heures, aux
   * secondes puis aux millisecondes ne fait donc pas bouger le cadrage du
   * graphe ; seul un format fixe à longs libellés demande davantage.
   */
  public getStableBottomMargin(): number {
    const margin = this.getRequiredBottomMargin();
    if (margin === 0 || this.calendarTicksActive) return margin;
    if (this.observation?.mode === ObservationModeEnum.Chronometer) return margin;
    const angleDeg = this.getLabelAngle().angleDeg;
    const extentOf = (label: string) =>
      this.labelsExtentPx([{ label, labelWidth: this.measureLabelWidth(label) }], angleDeg);
    const mention = MENTION_GAP_PX + this.styleOptions.formatMention.fontSize * 1.2;
    const envelope = Math.max(extentOf(STABLE_MARGIN_MONTH_LABEL), extentOf(STABLE_MARGIN_TIME_LABEL) + mention);
    return Math.max(margin, Math.ceil(AXIS_LABEL_OFFSET + envelope + 8));
  }

  /**
   * Mention de l'axe, sur une ligne sous les libellés, à droite (mode
   * calendrier seulement : en chronomètre chaque valeur porte son unité) :
   * - format fixe à heures : sa notation (ex. "(hh:mn:sec)"), pour lever
   *   l'ambiguïté entre formats de même forme ;
   * - échelle adaptative : ce que ses libellés ne disent pas (année des
   *   jours, date des heures, minute des millisecondes).
   * Aucune avec une unité calendaire choisie ni quand les libellés portent
   * déjà la date.
   */
  private getFormatMentionText(): string | null {
    if (this.observation?.mode === ObservationModeEnum.Chronometer) return null;
    if (this.calendarTicksActive) return null;
    const format = this.graphRenderOptions.timeDisplayFormat ?? TimeDisplayFormatEnum.Auto;
    if (format !== TimeDisplayFormatEnum.Auto && format !== TimeDisplayFormatEnum.DateOnly &&
      !this.fixedFormatFallback) {
      return `(${getCalendarFixedFormatNotation(format)})`;
    }
    return this.contextLabel;
  }

  /** Angle et ancre des libellés de graduation ; `auto` se résout à l'écran (incliné ici). */
  private getLabelAngle(): { angleDeg: number; anchorX: number } {
    const orientation = this.graphRenderOptions.xAxisLabelOrientation ?? 45;
    const angleDeg = orientation === 'auto' ? 45 : orientation;
    return { angleDeg, anchorX: angleDeg < 0 ? 1 : angleDeg === 0 ? 0.5 : 0 };
  }

  /** Hauteur occupée sous leur ancre par des libellés de graduation, en px écran. */
  private labelsExtentPx(ticks: readonly { label: string; labelWidth?: number }[], angleDeg: number): number {
    let maxLabelWidth = 0;
    for (const tick of ticks) {
      if (!tick.label) continue;
      const width = tick.labelWidth ?? this.measureLabelWidth(tick.label);
      if (width > maxLabelWidth) maxLabelWidth = width;
    }
    if (maxLabelWidth === 0) return 0;
    const anchorX = angleDeg < 0 ? 1 : angleDeg === 0 ? 0.5 : 0;
    return rotatedLabelBounds(maxLabelWidth, this.styleOptions.label.fontSize * 1.2, angleDeg, anchorX).bottom;
  }

  public setData(observation: IObservation) {
    super.setData(observation);

    const readings = observation.readings;
    if (!readings?.length) {
      const now = Date.now();
      this.readings = [];
      this.minTimeInMsec = now;
      this.maxTimeInMsec = now + 1;
      this.hasDataBounds = false;
      this.visibleTimeRange = null;
      this.calendarTicksActive = false;
      this.timeAxisStep = null;
      this.contextLabel = null;
      this.ticksDirty = false;
      this.ticks = [{ dateTime: new Date(now), label: '' }];
      return;
    }

    this.readings = readings;

    // Bug 3.3: Use graph display bounds (START through last STOP, or in-progress session)
    const sortedByTime = [...readings].sort((a, b) => {
      const ta = this.getReadingTimeInMsec(a) ?? 0;
      const tb = this.getReadingTimeInMsec(b) ?? 0;
      return ta - tb;
    });

    const displayBounds = getGraphDisplayTimeBounds(readings);

    let minTimeInMsec: number;
    let maxTimeInMsec: number;

    if (displayBounds) {
      minTimeInMsec = displayBounds.startMs;
      maxTimeInMsec = displayBounds.endMs;
    } else {
      minTimeInMsec = this.getReadingTimeInMsec(sortedByTime[0]!) ?? Date.now();
      maxTimeInMsec =
        this.getReadingTimeInMsec(sortedByTime[sortedByTime.length - 1]!) ?? minTimeInMsec + 1;
    }

    // D'anciennes corrections mobiles ont enregistré le START à l'époque Unix
    // (1970-01-01). Seule cette sentinelle est réalignée sur le premier relevé
    // réel : une chronique ancienne légitime (avant 1970) garde son START.
    if (this.observation?.mode !== ObservationModeEnum.Chronometer) {
      const firstNonStart = sortedByTime.find((r) => r.type !== ReadingTypeEnum.START);
      const firstNonStartTime = firstNonStart ? this.getReadingTimeInMsec(firstNonStart) : null;
      if (firstNonStartTime !== null && isLegacyEpochStart(minTimeInMsec, firstNonStartTime)) {
        minTimeInMsec = firstNonStartTime;
      }
    }

    // Bug 3.8: Guard against invalid dates (NaN)
    if (!Number.isFinite(minTimeInMsec)) minTimeInMsec = Date.now();
    if (!Number.isFinite(maxTimeInMsec)) maxTimeInMsec = minTimeInMsec + 1;

    // Bug 3.8: Ensure min <= max (chronological order)
    if (minTimeInMsec > maxTimeInMsec) {
      [minTimeInMsec, maxTimeInMsec] = [maxTimeInMsec, minTimeInMsec];
    }
    this.rawMinTimeInMsec = minTimeInMsec;
    this.minTimeInMsec = this.applyAxisOrigin(minTimeInMsec);
    this.maxTimeInMsec = maxTimeInMsec;
    this.hasDataBounds = true;
    this.visibleTimeRange = clampTimeRangeToData(this.requestedTimeRange, {
      startMs: this.minTimeInMsec,
      endMs: this.maxTimeInMsec,
    });
    this.ticksDirty = true;
  }

  /**
   * Bornes de l'axe : la plage visible si elle est active, sinon les bornes
   * de données (calcul historique, inchangé).
   */
  private getAxisTimeBounds(): TimeRangeMs {
    if (this.hostRange) return this.hostRange;
    const range = this.timeRangeSuspended ? null : this.visibleTimeRange;
    return range ?? {
      startMs: this.minTimeInMsec,
      endMs: this.maxTimeInMsec,
    };
  }

  /**
   * Longueur de l'axe à l'écran, hors zoom caméra : c'est elle, avec la durée
   * visible, qui fixe la densité des graduations. Avant le premier dessin de
   * l'axe Y, son abscisse est calculée sans dessin (`YAxis.getAxisStartX`).
   */
  private resolveAxisLengthPx(): number {
    // Les doublures de test n'ont pas toujours ces accesseurs : appels optionnels.
    const drawnStart = this.yAxis.getAxisStart?.();
    let startX = drawnStart && typeof drawnStart.x === 'number' && Number.isFinite(drawnStart.x)
      ? drawnStart.x
      : this.yAxis.getAxisStartX?.();
    const width = this.app.screen.width;
    if (typeof startX !== 'number' || !Number.isFinite(startX)) startX = width * 0.1;
    const stretch = Number.isFinite(this.axisStretch.x) && this.axisStretch.x > 0 ? this.axisStretch.x : 1;
    const length = (width * 0.9 - startX - 20) * stretch;
    return Number.isFinite(length) ? Math.max(1, Math.round(length)) : 1;
  }

  /** Recalcule les graduations si les données, la plage ou les options ont changé. */
  private ensureTicks(): void {
    if (!this.ticksDirty || !this.hasDataBounds) return;
    this.buildTicks(this.resolveAxisLengthPx());
  }

  /**
   * Graduations sur les bornes de l'axe (données ou plage visible) :
   * - unité calendaire choisie : graduations de cette unité ;
   * - sinon échelle adaptative, de la milliseconde aux millénaires, selon la
   *   durée visible et la longueur de l'axe. Un format fixe garde ses
   *   libellés et borne le pas à sa résolution.
   */
  private buildTicks(axisLengthPx: number): void {
    const { startMs, endMs } = this.getAxisTimeBounds();
    // Pendant un geste seulement : hors geste, le plan est sans mémoire.
    const previousStep = this.rangeInteractive ? this.timeAxisStep : null;
    this.ticksDirty = false;
    this.plannedAxisLengthPx = axisLengthPx;
    this.calendarTicksActive = false;
    this.timeAxisStep = null;
    this.contextLabel = null;
    this.fixedFormatFallback = false;
    this.heldOutsideTarget = false;

    const timeZone = this.graphRenderOptions.timeZone;
    const calendarUnit = this.getCalendarTickUnit();
    if (calendarUnit) {
      // Sans graduation de l'unité dans la plage (une année sur quelques
      // mois), l'échelle adaptative prend le relais.
      // Le nombre de graduations suit la longueur de l'axe. Avec moins de
      // trois graduations, l'unité est trop large pour la plage : même repli.
      const plan = computeCalendarTickPlan({
        startMs, endMs, unit: calendarUnit, timeZone,
        maxTicks: Math.max(DEFAULT_CALENDAR_MAX_TICKS, Math.floor(axisLengthPx / CALENDAR_UNIT_TICK_GAP_PX)),
      });
      if (plan && plan.ticks.length >= 3) {
        this.calendarTicksActive = true;
        this.ticks = plan.ticks.map((tick) => ({
          dateTime: new Date(tick.timeMs),
          label: tick.label,
          labelWidth: this.measureLabelWidth(tick.label),
        }));
        return;
      }
    }

    const isChronometer = this.observation?.mode === ObservationModeEnum.Chronometer;
    const format = this.graphRenderOptions.timeDisplayFormat ?? TimeDisplayFormatEnum.Auto;
    // « Date seule » en calendrier : libellés de l'échelle, jamais sous le jour.
    const usesScaleLabels = format === TimeDisplayFormatEnum.Auto ||
      (format === TimeDisplayFormatEnum.DateOnly && !isChronometer);
    const fixedFormat = format as Exclude<TimeDisplayFormatEnum, TimeDisplayFormatEnum.Auto>;
    const orientation = this.graphRenderOptions.xAxisLabelOrientation ?? 45;
    const planInput: TimeAxisPlanInput = {
      mode: isChronometer ? 'chronometer' : 'calendar',
      startMs,
      endMs,
      axisLengthPx,
      timeZone,
      t0Ms: CHRONOMETER_T0.getTime(),
      labelAngleDeg: orientation === 'auto' ? 0 : orientation,
      fontSize: this.styleOptions.label.fontSize,
      measureText: (text) => this.measureLabelWidth(text),
      minStepMs: format === TimeDisplayFormatEnum.Auto ? undefined : getFixedFormatResolutionMs(fixedFormat),
      previousStep,
      fixedLabel: usesScaleLabels
        ? undefined
        : (timeMs) => (isChronometer
          ? formatChronometerFixed(new Date(timeMs), CHRONOMETER_T0, fixedFormat)
          : formatCalendarFixed(new Date(timeMs), fixedFormat, timeZone)),
    };
    let plan = planTimeAxis(planInput);
    // Format fixe d'heure sur une longue durée : un pas d'un jour libellé
    // `hh:mn` écrirait `00:00` partout. Les libellés de l'échelle reprennent
    // la main tant que la plage est plus longue que ce que le format distingue.
    const period = usesScaleLabels || isChronometer ? null : getFixedFormatPeriodMs(fixedFormat);
    if (plan && period !== null && plan.step.approxMs >= period) {
      plan = planTimeAxis({ ...planInput, fixedLabel: undefined });
      this.fixedFormatFallback = true;
    }
    if (!plan) {
      // Bornes invalides : une graduation muette au début.
      this.ticks = [{ dateTime: new Date(startMs), label: '' }];
      return;
    }
    this.timeAxisStep = plan.step;
    this.contextLabel = plan.contextLabel;
    this.heldOutsideTarget = plan.heldOutsideTarget;
    this.ticks = plan.ticks.map((tick) => ({
      dateTime: new Date(tick.timeMs),
      label: tick.label,
      labelWidth: tick.labelWidth,
      priority: tick.priority,
    }));
  }

  /**
   * Précision utile au survol pour l'échelle affichée : le jour sur des mois
   * ou des années, la minute sur des jours, la seconde sur des heures. Avec
   * une unité calendaire choisie, précision complète (comportement historique).
   */
  public getHoverPrecision(): HoverTimePrecision {
    switch (this.timeAxisStep?.unit) {
      case 'year':
      case 'month': return 'day';
      case 'day': return 'minute';
      case 'hour':
      case 'minute': return 'second';
      default: return 'millisecond';
    }
  }

  /** Pas de l'échelle adaptative en cours, `null` avec une unité calendaire choisie. */
  public getTimeAxisStep(): TimeAxisStep | null {
    this.ensureTicks();
    return this.timeAxisStep ? { ...this.timeAxisStep } : null;
  }

  public draw(): void {
    const width = this.app.screen.width;

    const xAxisStart = this.yAxis.getAxisStart();
    if (
      !xAxisStart ||
      typeof xAxisStart.x !== 'number' ||
      typeof xAxisStart.y !== 'number'
    ) {
      throw new Error('No x axis start found');
    }
    this.axisStart = xAxisStart as { x: number; y: number };

    const xAxisEnd = {
      x: width * 0.9,
      y: xAxisStart.y,
    };
    if (
      !xAxisEnd ||
      typeof xAxisEnd.x !== 'number' ||
      typeof xAxisEnd.y !== 'number'
    ) {
      throw new Error('No x axis end found');
    }
    this.axisEnd = xAxisEnd as { x: number; y: number };

    safeMoveTo(this.graphic, xAxisStart.x, xAxisStart.y);
    safeLineTo(this.graphic, xAxisEnd.x, xAxisEnd.y);

    this.graphic.setStrokeStyle({
      color: this.styleOptions.axis.color,
      width: this.styleOptions.axis.width,
    });

    this.graphic.stroke();

    safeMoveTo(this.graphic, xAxisEnd.x, xAxisEnd.y);
    safeLineTo(this.graphic, xAxisEnd.x - 10, xAxisEnd.y - 10);
    safeLineTo(this.graphic, xAxisEnd.x - 10, xAxisEnd.y + 10);
    safeLineTo(this.graphic, xAxisEnd.x, xAxisEnd.y);
    this.graphic.closePath();
    this.graphic.fill({ color: this.styleOptions.axis.color });
    this.strokeCommit.markPaintStrokes();

    const axisLengthInPixels = xAxisEnd.x - xAxisStart.x - 20;

    // Les graduations suivent la longueur réelle de l'axe : redimensionnement,
    // étirement ou axe Y plus large les recalculent ici, une fois par dessin.
    if (this.hasDataBounds) {
      const plannedLength = this.resolveAxisLengthPx();
      if (this.ticksDirty || plannedLength !== this.plannedAxisLengthPx) this.buildTicks(plannedLength);
    }

    // Bug 3.3: Use stored min/max from setData (START/STOP bounds), or the
    // visible time range when one is active.
    const axisTimeBounds = this.getAxisTimeBounds();
    this.axisStartTimeInMsec = axisTimeBounds.startMs;
    this.axisEndTimeInMsec = axisTimeBounds.endMs;

    // Bug 3.8: Guard against zero or negative duration (avoids NaN/Infinity)
    let axisTimeLengthInMsec = this.axisEndTimeInMsec - this.axisStartTimeInMsec;
    if (axisTimeLengthInMsec <= 0 || !Number.isFinite(axisTimeLengthInMsec)) {
      axisTimeLengthInMsec = 1; // 1ms minimum to avoid division by zero
    }

    const pixelsPerMsec = axisLengthInPixels / axisTimeLengthInMsec;
    this.pixelsPerMsec = Number.isFinite(pixelsPerMsec) ? pixelsPerMsec : 0;

    this.drawnTicks = [];
    this.drawnMention = this.getFormatMentionText();
    if (this.ticks.length === 0) {
      console.warn('No ticks generated for X axis');
      this.visible = true;
      this.alpha = 1;
      return;
    }

    const maxTickXPos = xAxisEnd.x - 20;
    // Une graduation pile sur une borne ne doit pas tomber pour un arrondi flottant.
    const edgeTolerancePx = 0.5;
    for (const tick of this.ticks) {
      const tickTimeInMsec = tick.dateTime.getTime();
      const tickXpos = xAxisStart.x + (tickTimeInMsec - this.axisStartTimeInMsec) * this.pixelsPerMsec;

      // Bug 3.8: Skip invalid positions (NaN, Infinity)
      if (!Number.isFinite(tickXpos)) {
        continue;
      }

      // Keep ticks within the visible X axis segment (before arrow tip).
      if (tickXpos < xAxisStart.x - edgeTolerancePx || tickXpos > maxTickXPos + edgeTolerancePx) {
        continue;
      }

      tick.pos = tickXpos;
      this.drawnTicks.push({
        timeMs: tickTimeInMsec,
        label: tick.label,
        labelWidth: tick.labelWidth ?? (tick.label ? this.measureLabelWidth(tick.label) : 0),
        priority: tick.priority,
        pos: tickXpos,
      });

      // Contre-scale l'étirement vertical : une graduation X est une marque
      // verticale en coordonnées monde, elle ne doit pas s'allonger quand
      // l'axe Y (catégories) est étiré. Même principe que YAxis / stretch.x.
      const tickLength = worldTickLengthForStretch(
        this.styleOptions.tick.length,
        this.axisStretch.y,
      );
      safeStrokeLine(
        this.graphic,
        tickXpos,
        xAxisStart.y - tickLength,
        tickXpos,
        xAxisStart.y + tickLength,
        {
          color: this.styleOptions.tick.color,
          width: this.styleOptions.tick.width,
        },
      );
    }

    this.visible = true;
    this.alpha = 1;
  }

  public getLabelDescriptors(): AxisLabelDescriptor[] {
    if (!this.axisStart) {
      return [];
    }

    const xAxisStart = this.axisStart;
    const xAxisEnd = this.axisEnd;
    const labelOffsetFromAxis = worldLabelOffsetForStretch(this.axisStretch.y);
    const descriptors: AxisLabelDescriptor[] = [];
    const { angleDeg, anchorX } = this.getLabelAngle();
    const automaticOrientation = this.graphRenderOptions.xAxisLabelOrientation === 'auto';

    for (const tick of this.drawnTicks) {
      if (!tick.label) {
        continue;
      }

      descriptors.push({
        id: `x-tick-${tick.timeMs}`,
        text: tick.label,
        worldX: tick.pos,
        worldY: xAxisStart.y + labelOffsetFromAxis,
        angleDeg,
        anchorX,
        automaticOrientation,
        anchorY: 0,
        fontSize: this.styleOptions.label.fontSize,
        fontFamily: this.styleOptions.label.fontFamily,
        fill: this.styleOptions.label.color,
        kind: 'x-tick',
        labelWidth: tick.labelWidth,
        priority: tick.priority,
      });
    }

    const mentionText = this.drawnMention;
    if (mentionText && xAxisEnd) {
      // Sous les libellés, calée à droite sur la fin d'axe : jamais en
      // collision avec eux, quelle que soit leur inclinaison.
      descriptors.push({
        id: 'format-mention',
        text: mentionText,
        worldX: xAxisEnd.x,
        worldY: xAxisStart.y + labelOffsetFromAxis,
        offsetYPx: this.labelsExtentPx(this.drawnTicks, angleDeg) + MENTION_GAP_PX,
        // Orientation `auto` résolue à plat à l'écran : la mention remonte sous la ligne de libellés.
        offsetYPxWhenFlat: automaticOrientation
          ? this.labelsExtentPx(this.drawnTicks, 0) + MENTION_GAP_PX
          : undefined,
        angleDeg: 0,
        anchorX: 1,
        anchorY: 0,
        fontSize: this.styleOptions.formatMention.fontSize,
        fontFamily: this.styleOptions.formatMention.fontFamily,
        fill: this.styleOptions.formatMention.color,
        fontStyle: this.styleOptions.formatMention.fontStyle,
        kind: 'format-mention',
        labelWidth: this.measureTextWidth(
          mentionText,
          this.styleOptions.formatMention.fontSize,
          this.styleOptions.formatMention.fontFamily,
          this.styleOptions.formatMention.fontStyle,
        ),
      });
    }

    return descriptors;
  }
}

