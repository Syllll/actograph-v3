import { BaseGroup } from '../../lib/base-group';
import { BaseGraphic } from '../../lib/base-graphic';
import { getGraphDisplayTimeBounds, isReadingSessionOpen, ObservationModeEnum, ReadingTypeEnum, TimeDisplayFormatEnum, } from '@actograph/core';
import { formatAxisLabel, formatChronoAxisLabel, formatCalendarFixed, formatChronometerFixed, getCalendarFixedFormatNotation, } from '../../utils/duration.utils';
import { CHRONOMETER_T0 } from '../../utils/chronometer.constants';
import { safeMoveTo, safeLineTo, safeStrokeLine } from '../../utils/safe-graphics.utils';
import { AXIS_LABEL_OFFSET, AXIS_TICK_LENGTH, worldLabelOffsetForStretch, worldTickLengthForStretch, } from '../../utils/tick-stretch.utils';
import { AxisStrokeCommitState } from '../../utils/axis-stroke-commit';
import { DEFAULT_GRAPH_RENDER_OPTIONS, normalizeGraphRenderOptions } from '../../types/graph-render-options';
import { measureAxisTextWidth } from '../../utils/text-metrics.utils';
import { rotatedLabelBounds } from '../../utils/axis-label-layout.utils';
import { computeCalendarTickPlan, formatCalendarTickLabel, resolveAutoCalendarTicks, resolveOpenAxisEndMs, resolveAxisOriginMs, } from '../../utils/calendar-ticks.utils';
import { clampTimeRangeToData, toTimeRangeMs, } from '../../utils/time-range.utils';
const timeSteps = {
    '10ms': 10,
    '100ms': 100,
    '1s': 1000,
    '10s': 10 * 1000,
    '1m': 60 * 1000,
    '10m': 60 * 10 * 1000,
    '30m': 60 * 30 * 1000,
    '1h': 60 * 60 * 1000,
    '2h': 60 * 60 * 2 * 1000,
    '4h': 60 * 60 * 4 * 1000,
    '6h': 60 * 60 * 6 * 1000,
    '8h': 60 * 60 * 8 * 1000,
    '12h': 60 * 60 * 12 * 1000,
    '1d': 24 * 60 * 60 * 1000,
    '2d': 24 * 60 * 60 * 2 * 1000,
    '3d': 24 * 60 * 60 * 3 * 1000,
    '4d': 24 * 60 * 60 * 4 * 1000,
    '5d': 24 * 60 * 60 * 5 * 1000,
    '6d': 24 * 60 * 60 * 6 * 1000,
    '7d': 24 * 60 * 60 * 7 * 1000,
    '8d': 24 * 60 * 60 * 8 * 1000,
    '1w': 24 * 60 * 60 * 7 * 1000,
    '2w': 24 * 60 * 60 * 14 * 1000,
    '3w': 24 * 60 * 60 * 21 * 1000,
    '4w': 24 * 60 * 60 * 28 * 1000,
    '1M': 24 * 60 * 60 * 30 * 1000,
    '2M': 24 * 60 * 60 * 60 * 1000,
    '3M': 24 * 60 * 60 * 90 * 1000,
    '6M': 24 * 60 * 60 * 180 * 1000,
    '1y': 24 * 60 * 60 * 365 * 1000,
    '2y': 24 * 60 * 60 * 365 * 2 * 1000,
    '3y': 24 * 60 * 60 * 365 * 3 * 1000,
    '4y': 24 * 60 * 60 * 365 * 4 * 1000,
    '5y': 24 * 60 * 60 * 365 * 5 * 1000,
    '6y': 24 * 60 * 60 * 365 * 6 * 1000,
    '10y': 24 * 60 * 60 * 365 * 10 * 1000,
    '20y': 24 * 60 * 60 * 365 * 20 * 1000,
};
export class xAxis extends BaseGroup {
    setAxisStretch(stretch) {
        this.axisStretch = { x: stretch.x, y: stretch.y };
    }
    getAxisStart() {
        return { ...this.axisStart };
    }
    getAxisEnd() {
        return { ...this.axisEnd };
    }
    constructor(app, yAxis) {
        super(app);
        this.readings = [];
        this.pixelsPerMsec = 0;
        this.axisStartTimeInMsec = 0;
        this.axisEndTimeInMsec = 0;
        /** Borne de début des données avant l'origine d'axe (START ou premier relevé). */
        this.rawMinTimeInMsec = 0;
        /** Min/max timestamps from setData (START/STOP or sorted bounds), origine d'axe comprise. */
        this.minTimeInMsec = 0;
        this.maxTimeInMsec = 0;
        /** True once setData received readings (data bounds are meaningful). */
        this.hasDataBounds = false;
        /** Plage demandée par l'appelant (non bornée), réappliquée à chaque setData. */
        this.requestedTimeRange = null;
        /** Plage visible effective, bornée aux données ; null = toute la chronique. */
        this.visibleTimeRange = null;
        /** Export « chronique entière » : plage ignorée le temps d'une capture. */
        this.timeRangeSuspended = false;
        /** Total duration in ms for adaptive label formatting (Bug 3.9) */
        this.totalDurationMs = 0;
        this.graphRenderOptions = { ...DEFAULT_GRAPH_RENDER_OPTIONS };
        this.axisStretch = { x: 1, y: 1 };
        this.strokeCommit = new AxisStrokeCommitState();
        this.styleOptions = {
            axis: { color: 'black', width: 2 },
            tick: { color: 'black', width: 1, length: AXIS_TICK_LENGTH },
            label: { color: 'black', fontSize: 12, fontFamily: 'Arial' },
            /** Mention de format sous la flèche de fin d'axe (ex. "(hh:mn:sec)") — voir getFormatMentionText(). */
            formatMention: { color: '#666666', fontSize: 11, fontFamily: 'Arial', fontStyle: 'italic' },
        };
        this.ticks = [];
        /** True quand les graduations courantes sont calendaires (unité d'axe). */
        this.calendarTicksActive = false;
        /** Fin de l'axe avant la marge des bornes `readings` (voir applyAxisEnd). */
        this.rawMaxTimeInMsec = 0;
        /** Un état reste ouvert après le dernier relevé (bornes `readings`). */
        this.readingsSessionOpen = false;
        /** Unité des libellés calendaires dessinés (peut être supérieure à l'unité choisie). */
        this.effectiveCalendarUnit = null;
        this.axisStart = null;
        this.axisEnd = null;
        this.yAxis = yAxis;
        this.displayGraphic = new BaseGraphic(this.app);
        this.paintGraphic = new BaseGraphic(this.app);
        this.paintGraphic.visible = false;
        this.addChild(this.displayGraphic);
        this.addChild(this.paintGraphic);
        this.graphic = this.paintGraphic;
    }
    beginPaint() {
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
    commitPaint() {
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
    hasDrawnContent() {
        return this.axisStart !== null && this.strokeCommit.hasDrawnContent();
    }
    /** True when the back buffer has stroke geometry ready to swap in. */
    hasPaintContent() {
        return this.strokeCommit.hasPaintContent(this.paintGraphic);
    }
    getReadingTimeInMsec(reading) {
        const timeInMsec = new Date(reading.dateTime).getTime();
        return Number.isFinite(timeInMsec) ? timeInMsec : null;
    }
    getPosFromDateTime(dateTime) {
        const dateTimeInMsec = new Date(dateTime).getTime();
        const axisStart = this.yAxis.getAxisStart();
        if (!axisStart || typeof axisStart.x !== 'number') {
            throw new Error('No axis start found');
        }
        const pos = axisStart.x + (dateTimeInMsec - this.axisStartTimeInMsec) * this.pixelsPerMsec;
        return pos;
    }
    getDateTimeFromPos(xPos) {
        if (this.pixelsPerMsec === 0) {
            throw new Error('Axis not initialized: pixelsPerMsec is 0');
        }
        if (this.axisStartTimeInMsec === 0) {
            throw new Error('Axis not initialized: axisStartTimeInMsec is 0');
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
    clear() {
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
        this.totalDurationMs = 0;
        this.axisStart = null;
        this.axisEnd = null;
        this.strokeCommit.clear();
        super.clear();
    }
    /**
     * Met à jour le format d'affichage du temps. Ne touche ni aux bornes ni au
     * pas de temps de l'axe (calculés dans setData) : recalcule uniquement le
     * texte des labels déjà présents, pour permettre un changement de format à
     * chaud sans recharger l'observation.
     * @returns true si les graduations ont changé et qu'un dessin complet est nécessaire
     */
    setGraphRenderOptions(options) {
        const previous = this.graphRenderOptions;
        this.graphRenderOptions = normalizeGraphRenderOptions(options);
        this.styleOptions.label.fontSize = this.graphRenderOptions.xAxisFontSize;
        if (this.hasDataBounds && this.hasAxisScaleChanged(previous, this.graphRenderOptions)) {
            // Unité ou origine d'axe : bornes et graduations recalculées sans setData.
            this.minTimeInMsec = this.applyAxisOrigin(this.rawMinTimeInMsec);
            this.maxTimeInMsec = this.applyAxisEnd(this.rawMaxTimeInMsec);
            this.visibleTimeRange = clampTimeRangeToData(this.requestedTimeRange, {
                startMs: this.minTimeInMsec,
                endMs: this.maxTimeInMsec,
            });
            this.rebuildTicks();
            return true;
        }
        if (this.ticks.length > 0) {
            this.ticks = this.ticks.map((tick) => ({
                ...tick,
                label: this.computeLabelForTick(tick.dateTime),
            }));
        }
        return false;
    }
    hasAxisScaleChanged(previous, next) {
        if (previous.graphAxisUnit !== next.graphAxisUnit)
            return true;
        if (previous.graphAxisOrigin !== next.graphAxisOrigin)
            return true;
        const zoneChanged = previous.timeZone !== next.timeZone;
        if ((next.graphAxisUnit ?? 'auto') === 'auto' &&
            (zoneChanged || previous.timeDisplayFormat !== next.timeDisplayFormat)) {
            // En `auto`, le format et le fuseau ne déplacent que les graduations calendaires.
            const { startMs, endMs } = this.getAxisTimeBounds();
            if (this.calendarTicksActive || this.resolveAutoTicks(startMs, endMs))
                return true;
        }
        return zoneChanged &&
            ((next.graphAxisUnit ?? 'auto') !== 'auto' || (next.graphAxisOrigin ?? null) !== null);
    }
    /**
     * Unité calendaire choisie, ou `null` : seulement en mode calendrier et
     * quand l'unité n'est pas `auto` (voir resolveAutoTicks).
     */
    getCalendarTickUnit() {
        if (this.observation?.mode === ObservationModeEnum.Chronometer)
            return null;
        const unit = this.graphRenderOptions.graphAxisUnit ?? 'auto';
        return unit === 'auto' ? null : unit;
    }
    /** Graduations de l'unité `auto` sur une plage, `null` pour le calcul historique. */
    resolveAutoTicks(startMs, endMs) {
        if (this.observation?.mode === ObservationModeEnum.Chronometer)
            return null;
        if ((this.graphRenderOptions.graphAxisUnit ?? 'auto') !== 'auto')
            return null;
        return resolveAutoCalendarTicks({
            startMs,
            endMs,
            timeDisplayFormat: this.graphRenderOptions.timeDisplayFormat,
            timeZone: this.graphRenderOptions.timeZone,
        });
    }
    /**
     * Borne de début de l'axe : l'origine d'axe quand elle précède la borne de
     * début des données (mode calendrier), sinon la borne historique.
     */
    applyAxisOrigin(rawMinTimeInMsec) {
        if (this.observation?.mode === ObservationModeEnum.Chronometer)
            return rawMinTimeInMsec;
        const originMs = resolveAxisOriginMs(this.graphRenderOptions.graphAxisOrigin, this.graphRenderOptions.timeZone);
        return originMs !== null && originMs < rawMinTimeInMsec ? originMs : rawMinTimeInMsec;
    }
    /**
     * Fin de l'axe : historique avec `openStateEnd = 'lastReading'` et en
     * chronomètre ; avec `axisEnd`, jusqu'à maintenant si un état reste ouvert,
     * puis fin de l'unité d'axe calendaire, choisie ou déduite de la durée de
     * toute la chronique (stable quand on zoome).
     */
    applyAxisEnd(rawMaxTimeInMsec) {
        if (this.graphRenderOptions.openStateEnd !== 'axisEnd')
            return rawMaxTimeInMsec;
        if (this.observation?.mode === ObservationModeEnum.Chronometer)
            return rawMaxTimeInMsec;
        const nowMs = Date.now();
        const unit = this.getCalendarTickUnit() ??
            this.resolveAutoTicks(this.minTimeInMsec, Math.max(rawMaxTimeInMsec, nowMs))?.unit ?? null;
        const end = resolveOpenAxisEndMs(rawMaxTimeInMsec, {
            open: this.readingsSessionOpen,
            nowMs,
            unit,
            timeZone: this.graphRenderOptions.timeZone,
        });
        return Number.isFinite(end) && end > this.minTimeInMsec ? end : rawMaxTimeInMsec;
    }
    /** True when setData has produced ticks that a format change can relabel. */
    hasTicks() {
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
    setVisibleTimeRange(range) {
        this.requestedTimeRange = toTimeRangeMs(range);
        if (this.hasDataBounds) {
            this.visibleTimeRange = clampTimeRangeToData(this.requestedTimeRange, {
                startMs: this.minTimeInMsec,
                endMs: this.maxTimeInMsec,
            });
            this.rebuildTicks();
        }
        return this.getVisibleTimeRange();
    }
    /** Plage visible effective, ou `null` quand toute la chronique est affichée. */
    getVisibleTimeRange() {
        if (!this.hasDataBounds || !this.visibleTimeRange)
            return null;
        return {
            start: new Date(this.visibleTimeRange.startMs),
            end: new Date(this.visibleTimeRange.endMs),
        };
    }
    /** True when the axis is currently scaled on a visible time range. */
    isTimeRangeActive() {
        return this.hasDataBounds && this.visibleTimeRange !== null && !this.timeRangeSuspended;
    }
    /**
     * Ignore temporairement la plage visible (export de toute la chronique)
     * sans perdre la plage demandée. Ne dessine pas.
     * @returns true si l'échelle de l'axe a changé
     */
    setTimeRangeSuspended(suspended) {
        if (this.timeRangeSuspended === suspended)
            return false;
        this.timeRangeSuspended = suspended;
        if (!this.hasDataBounds || this.visibleTimeRange === null)
            return false;
        this.rebuildTicks();
        return true;
    }
    /** Bornes de données (START → dernier STOP), `null` sans relevés. */
    getDataTimeBounds() {
        if (!this.hasDataBounds)
            return null;
        return { start: new Date(this.minTimeInMsec), end: new Date(this.maxTimeInMsec) };
    }
    /**
     * Abscisse monde de la fin de l'axe temporel (borne de fin, avant la
     * flèche). Disponible après draw().
     */
    getTimeEndPos() {
        if (!this.axisStart || !this.axisEnd)
            return null;
        const x = this.axisEnd.x - 20;
        return Number.isFinite(x) ? x : null;
    }
    /** Labels currently stored on ticks (positions unchanged). */
    getTickLabels() {
        return this.ticks.map((tick) => tick.label);
    }
    /**
     * Largeur d'un texte pour le style des labels de tick, via un canvas 2D
     * hors-DOM réutilisé (measureText). Fallback grossier si `document` n'est
     * pas disponible (SSR).
     */
    measureTextWidth(text, fontSize, fontFamily, fontStyle) {
        return measureAxisTextWidth(text, fontSize, fontFamily, fontStyle);
    }
    measureLabelWidth(text) {
        return this.measureTextWidth(text, this.styleOptions.label.fontSize, this.styleOptions.label.fontFamily);
    }
    /**
     * Space in screen pixels below X labels, including both inclinations.
     * Auto reserves the inclined case before collision filtering so resizing
     * cannot create a feedback loop between orientation and the available space.
     */
    getRequiredBottomMargin() {
        if (this.ticks.length === 0)
            return 0;
        let maxLabelWidth = 0;
        for (const tick of this.ticks) {
            if (!tick.label)
                continue;
            const width = this.measureLabelWidth(tick.label);
            if (width > maxLabelWidth)
                maxLabelWidth = width;
        }
        if (maxLabelWidth === 0)
            return 0;
        const orientation = this.graphRenderOptions.xAxisLabelOrientation ?? 45;
        const angle = orientation === 'auto' ? 45 : orientation;
        const fontSize = this.styleOptions.label.fontSize;
        const bounds = rotatedLabelBounds(maxLabelWidth, fontSize * 1.2, angle, angle < 0 ? 1 : angle === 0 ? 0.5 : 0);
        const rotatedExtent = bounds.bottom;
        // Même écart que les libellés (getLabelDescriptors), en px écran.
        const labelOffsetFromAxis = AXIS_LABEL_OFFSET;
        const safetyPadding = 8;
        return Math.ceil(labelOffsetFromAxis + rotatedExtent + safetyPadding);
    }
    computeLabelForTick(dateTime) {
        const calendarUnit = this.effectiveCalendarUnit ?? this.getCalendarTickUnit();
        if (calendarUnit && this.calendarTicksActive) {
            return formatCalendarTickLabel(dateTime.getTime(), calendarUnit, this.graphRenderOptions.timeZone);
        }
        const format = this.graphRenderOptions.timeDisplayFormat ?? TimeDisplayFormatEnum.Auto;
        const isChronometer = this.observation?.mode === ObservationModeEnum.Chronometer;
        if (format !== TimeDisplayFormatEnum.Auto) {
            return isChronometer
                ? formatChronometerFixed(dateTime, CHRONOMETER_T0, format)
                : formatCalendarFixed(dateTime, format, this.graphRenderOptions.timeZone);
        }
        return isChronometer
            ? formatChronoAxisLabel(dateTime, CHRONOMETER_T0, this.totalDurationMs)
            : formatAxisLabel(dateTime, this.totalDurationMs, this.graphRenderOptions.timeZone);
    }
    /**
     * Mention de format affichée sous la flèche de fin d'axe (ex. "(hh:mn:sec)").
     * Uniquement pour un format fixe (pas Auto, adaptatif donc auto-descriptif)
     * en mode calendrier (le mode chronomètre porte déjà l'unité en toutes
     * lettres dans chaque valeur, ex. "62m03s" — pas d'ambiguïté à lever).
     */
    getFormatMentionText() {
        const format = this.graphRenderOptions.timeDisplayFormat ?? TimeDisplayFormatEnum.Auto;
        if (format === TimeDisplayFormatEnum.Auto)
            return null;
        if (this.observation?.mode === ObservationModeEnum.Chronometer)
            return null;
        // Graduations calendaires : libellés propres à l'unité, sans mention.
        if (this.calendarTicksActive)
            return null;
        return `(${getCalendarFixedFormatNotation(format)})`;
    }
    setData(observation) {
        super.setData(observation);
        const readings = observation.readings;
        if (!readings?.length) {
            const now = Date.now();
            this.readings = [];
            this.minTimeInMsec = now;
            this.maxTimeInMsec = now + 1;
            this.hasDataBounds = false;
            this.visibleTimeRange = null;
            this.totalDurationMs = 1;
            this.calendarTicksActive = false;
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
        let minTimeInMsec;
        let maxTimeInMsec;
        if (displayBounds) {
            minTimeInMsec = displayBounds.startMs;
            maxTimeInMsec = displayBounds.endMs;
        }
        else {
            minTimeInMsec = this.getReadingTimeInMsec(sortedByTime[0]) ?? Date.now();
            maxTimeInMsec =
                this.getReadingTimeInMsec(sortedByTime[sortedByTime.length - 1]) ?? minTimeInMsec + 1;
        }
        // Some legacy mobile auto-corrections persisted START at Unix epoch (1970-01-01).
        // In Calendar mode this creates absurd decades-long axes. If we detect this sentinel,
        // realign the axis start to the earliest non-START reading.
        if (this.observation?.mode !== ObservationModeEnum.Chronometer && minTimeInMsec <= 1000) {
            const firstNonStart = sortedByTime.find((r) => r.type !== ReadingTypeEnum.START);
            const firstNonStartTime = firstNonStart ? this.getReadingTimeInMsec(firstNonStart) : null;
            if (firstNonStartTime !== null) {
                minTimeInMsec = firstNonStartTime;
            }
        }
        // Bug 3.8: Guard against invalid dates (NaN)
        if (!Number.isFinite(minTimeInMsec))
            minTimeInMsec = Date.now();
        if (!Number.isFinite(maxTimeInMsec))
            maxTimeInMsec = minTimeInMsec + 1;
        // Bug 3.8: Ensure min <= max (chronological order)
        if (minTimeInMsec > maxTimeInMsec) {
            [minTimeInMsec, maxTimeInMsec] = [maxTimeInMsec, minTimeInMsec];
        }
        this.rawMinTimeInMsec = minTimeInMsec;
        this.minTimeInMsec = this.applyAxisOrigin(minTimeInMsec);
        this.rawMaxTimeInMsec = maxTimeInMsec;
        this.readingsSessionOpen = isReadingSessionOpen(readings);
        this.maxTimeInMsec = this.applyAxisEnd(maxTimeInMsec);
        this.hasDataBounds = true;
        this.visibleTimeRange = clampTimeRangeToData(this.requestedTimeRange, {
            startMs: this.minTimeInMsec,
            endMs: this.maxTimeInMsec,
        });
        this.rebuildTicks();
    }
    /**
     * Bornes de l'axe : la plage visible si elle est active, sinon les bornes
     * de données (calcul historique, inchangé).
     */
    getAxisTimeBounds() {
        const range = this.timeRangeSuspended ? null : this.visibleTimeRange;
        return range ?? {
            startMs: this.minTimeInMsec,
            endMs: this.maxTimeInMsec,
        };
    }
    /** Graduations sur les bornes de l'axe (données ou plage visible). */
    rebuildTicks() {
        const { startMs: minTimeInMsec, endMs: maxTimeInMsec } = this.getAxisTimeBounds();
        this.totalDurationMs = maxTimeInMsec - minTimeInMsec;
        // Graduations calendaires réelles : en mode calendrier, avec une unité
        // choisie ou, en `auto`, sur une longue durée. Sans graduation calendaire dans la plage (par exemple une
        // année sur quelques mois), le calcul historique reste utilisé.
        const calendarUnit = this.getCalendarTickUnit();
        this.calendarTicksActive = false;
        this.effectiveCalendarUnit = null;
        const plan = calendarUnit
            ? computeCalendarTickPlan({
                startMs: minTimeInMsec,
                endMs: maxTimeInMsec,
                unit: calendarUnit,
                timeZone: this.graphRenderOptions.timeZone,
            })
            : this.resolveAutoTicks(minTimeInMsec, maxTimeInMsec);
        if (plan) {
            this.calendarTicksActive = true;
            // En `auto`, une semaine est datée du lundi.
            this.effectiveCalendarUnit = !calendarUnit && plan.unit === 'isoWeek' ? 'day' : plan.unit;
            this.ticks = plan.ticks.map((tick) => ({
                dateTime: new Date(tick.timeMs),
                label: tick.label,
            }));
            return;
        }
        const idealTimeStep = (maxTimeInMsec - minTimeInMsec) / 5;
        let bestTimeStep = null;
        let diff = Number.MAX_SAFE_INTEGER;
        for (const timeStep of Object.keys(timeSteps)) {
            const timeStepValue = timeSteps[timeStep];
            const delta = Math.abs(timeStepValue - idealTimeStep);
            if (delta < diff) {
                bestTimeStep = timeStep;
                diff = delta;
            }
        }
        if (!bestTimeStep) {
            throw new Error('No best time step found');
        }
        const mainTimeStepInMsec = timeSteps[bestTimeStep];
        const ticks = [];
        const tickTimesInMsec = [minTimeInMsec];
        // Ensure we always have a label at axis origin (X/Y intersection),
        // then add aligned ticks strictly within the axis end.
        const firstAlignedTickTimeInMsec = Math.ceil(minTimeInMsec / mainTimeStepInMsec) * mainTimeStepInMsec;
        let currentTimeInMsec = firstAlignedTickTimeInMsec;
        while (currentTimeInMsec <= maxTimeInMsec) {
            if (currentTimeInMsec > minTimeInMsec) {
                tickTimesInMsec.push(currentTimeInMsec);
            }
            currentTimeInMsec += mainTimeStepInMsec;
        }
        for (const tickTimeInMsec of tickTimesInMsec) {
            const dateTime = new Date(tickTimeInMsec);
            ticks.push({ dateTime, label: this.computeLabelForTick(dateTime) });
        }
        this.ticks = ticks;
    }
    draw() {
        const width = this.app.screen.width;
        const xAxisStart = this.yAxis.getAxisStart();
        if (!xAxisStart ||
            typeof xAxisStart.x !== 'number' ||
            typeof xAxisStart.y !== 'number') {
            throw new Error('No x axis start found');
        }
        this.axisStart = xAxisStart;
        const xAxisEnd = {
            x: width * 0.9,
            y: xAxisStart.y,
        };
        if (!xAxisEnd ||
            typeof xAxisEnd.x !== 'number' ||
            typeof xAxisEnd.y !== 'number') {
            throw new Error('No x axis end found');
        }
        this.axisEnd = xAxisEnd;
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
        if (this.ticks.length === 0) {
            console.warn('No ticks generated for X axis');
            this.visible = true;
            this.alpha = 1;
            return;
        }
        const maxTickXPos = xAxisEnd.x - 20;
        for (const tick of this.ticks) {
            const tickTimeInMsec = new Date(tick.dateTime).getTime();
            const tickXpos = xAxisStart.x + (tickTimeInMsec - this.axisStartTimeInMsec) * this.pixelsPerMsec;
            // Bug 3.8: Skip invalid positions (NaN, Infinity)
            if (!Number.isFinite(tickXpos)) {
                continue;
            }
            // Keep ticks strictly within the visible X axis segment (before arrow tip).
            if (tickXpos < xAxisStart.x || tickXpos > maxTickXPos) {
                continue;
            }
            tick.pos = tickXpos;
            // Contre-scale l'étirement vertical : une graduation X est une marque
            // verticale en coordonnées monde, elle ne doit pas s'allonger quand
            // l'axe Y (catégories) est étiré. Même principe que YAxis / stretch.x.
            const tickLength = worldTickLengthForStretch(this.styleOptions.tick.length, this.axisStretch.y);
            safeStrokeLine(this.graphic, tickXpos, xAxisStart.y - tickLength, tickXpos, xAxisStart.y + tickLength, {
                color: this.styleOptions.tick.color,
                width: this.styleOptions.tick.width,
            });
        }
        this.visible = true;
        this.alpha = 1;
    }
    getLabelDescriptors() {
        if (!this.axisStart) {
            return [];
        }
        const xAxisStart = this.axisStart;
        const xAxisEnd = this.axisEnd;
        const labelOffsetFromAxis = worldLabelOffsetForStretch(this.axisStretch.y);
        const descriptors = [];
        for (const tick of this.ticks) {
            if (tick.pos === undefined || !tick.label) {
                continue;
            }
            const tickTimeInMsec = new Date(tick.dateTime).getTime();
            descriptors.push({
                id: `x-tick-${tickTimeInMsec}`,
                text: tick.label,
                worldX: tick.pos,
                worldY: xAxisStart.y + labelOffsetFromAxis,
                angleDeg: this.graphRenderOptions.xAxisLabelOrientation === 'auto'
                    ? 45 : this.graphRenderOptions.xAxisLabelOrientation ?? 45,
                anchorX: this.graphRenderOptions.xAxisLabelOrientation === -45
                    ? 1 : this.graphRenderOptions.xAxisLabelOrientation === 0 ? 0.5 : 0,
                automaticOrientation: this.graphRenderOptions.xAxisLabelOrientation === 'auto',
                anchorY: 0,
                fontSize: this.styleOptions.label.fontSize,
                fontFamily: this.styleOptions.label.fontFamily,
                fill: this.styleOptions.label.color,
                kind: 'x-tick',
                labelWidth: this.measureLabelWidth(tick.label),
            });
        }
        const formatMentionText = this.getFormatMentionText();
        if (formatMentionText && xAxisEnd) {
            const formatWidth = this.measureTextWidth(formatMentionText, this.styleOptions.formatMention.fontSize, this.styleOptions.formatMention.fontFamily, this.styleOptions.formatMention.fontStyle);
            descriptors.push({
                id: 'format-mention',
                text: formatMentionText,
                worldX: xAxisEnd.x - 5,
                worldY: xAxisStart.y + labelOffsetFromAxis,
                angleDeg: 0,
                anchorX: 0.5,
                anchorY: 0,
                fontSize: this.styleOptions.formatMention.fontSize,
                fontFamily: this.styleOptions.formatMention.fontFamily,
                fill: this.styleOptions.formatMention.color,
                fontStyle: this.styleOptions.formatMention.fontStyle,
                kind: 'format-mention',
                labelWidth: formatWidth,
            });
        }
        return descriptors;
    }
}
//# sourceMappingURL=x-axis.js.map