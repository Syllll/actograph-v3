import { Application } from 'pixi.js';
import type { AxisLabelDescriptor } from '../../layers/AxisLabelOverlay';
import { BaseGroup } from '../../lib/base-group';
import type { IObservation } from '@actograph/core';
import { YAxis } from './y-axis';
import type { IGraphRenderOptions } from '../../types/graph-render-options';
import { type GraphTimeRangeInput } from '../../utils/time-range.utils';
export declare class xAxis extends BaseGroup {
    private displayGraphic;
    private paintGraphic;
    /** Cible de dessin courante (paint buffer pendant beginPaint…commitPaint). */
    private graphic;
    private readings;
    private yAxis;
    private pixelsPerMsec;
    private axisStartTimeInMsec;
    private axisEndTimeInMsec;
    /** Borne de début des données avant l'origine d'axe (START ou premier relevé). */
    private rawMinTimeInMsec;
    /** Min/max timestamps from setData (START/STOP or sorted bounds), origine d'axe comprise. */
    private minTimeInMsec;
    private maxTimeInMsec;
    /** True once setData received readings (data bounds are meaningful). */
    private hasDataBounds;
    /** Plage demandée par l'appelant (non bornée), réappliquée à chaque setData. */
    private requestedTimeRange;
    /** Plage visible effective, bornée aux données ; null = toute la chronique. */
    private visibleTimeRange;
    /** Export « chronique entière » : plage ignorée le temps d'une capture. */
    private timeRangeSuspended;
    /** Total duration in ms for adaptive label formatting (Bug 3.9) */
    private totalDurationMs;
    private graphRenderOptions;
    private axisStretch;
    private readonly strokeCommit;
    private styleOptions;
    private ticks;
    /** True quand les graduations courantes sont calendaires (unité d'axe). */
    private calendarTicksActive;
    /** Fin de l'axe avant la marge des bornes `readings` (voir applyAxisEnd). */
    private rawMaxTimeInMsec;
    /** Un état reste ouvert après le dernier relevé (bornes `readings`). */
    private readingsSessionOpen;
    /** Unité des libellés calendaires dessinés (peut être supérieure à l'unité choisie). */
    private effectiveCalendarUnit;
    private axisStart;
    private axisEnd;
    setAxisStretch(stretch: {
        x: number;
        y: number;
    }): void;
    getAxisStart(): {
        x?: number | undefined;
        y?: number | undefined;
    };
    getAxisEnd(): {
        x?: number | undefined;
        y?: number | undefined;
    };
    constructor(app: Application, yAxis: YAxis);
    beginPaint(): void;
    commitPaint(): void;
    /** True when the visible display Graphic has committed axis strokes. */
    hasDrawnContent(): boolean;
    /** True when the back buffer has stroke geometry ready to swap in. */
    hasPaintContent(): boolean;
    private getReadingTimeInMsec;
    getPosFromDateTime(dateTime: Date | string): number;
    getDateTimeFromPos(xPos: number): Date;
    clear(): void;
    /**
     * Met à jour le format d'affichage du temps. Ne touche ni aux bornes ni au
     * pas de temps de l'axe (calculés dans setData) : recalcule uniquement le
     * texte des labels déjà présents, pour permettre un changement de format à
     * chaud sans recharger l'observation.
     * @returns true si les graduations ont changé et qu'un dessin complet est nécessaire
     */
    setGraphRenderOptions(options: IGraphRenderOptions): boolean;
    private hasAxisScaleChanged;
    /**
     * Unité calendaire choisie, ou `null` : seulement en mode calendrier et
     * quand l'unité n'est pas `auto` (voir resolveAutoTicks).
     */
    private getCalendarTickUnit;
    /** Graduations de l'unité `auto` sur une plage, `null` pour le calcul historique. */
    private resolveAutoTicks;
    /**
     * Borne de début de l'axe : l'origine d'axe quand elle précède la borne de
     * début des données (mode calendrier), sinon la borne historique.
     */
    private applyAxisOrigin;
    /**
     * Fin de l'axe : historique avec `openStateEnd = 'lastReading'` et en
     * chronomètre ; avec `axisEnd`, jusqu'à maintenant si un état reste ouvert,
     * puis fin de l'unité d'axe calendaire, choisie ou déduite de la durée de
     * toute la chronique (stable quand on zoome).
     */
    private applyAxisEnd;
    /** True when setData has produced ticks that a format change can relabel. */
    hasTicks(): boolean;
    /**
     * Plage de temps visible. `null` = toute la chronique. La plage est bornée
     * aux données ; une plage invalide, de largeur nulle, hors données ou
     * couvrant toutes les données revient à `null`. Sans données, la demande
     * est conservée et appliquée au prochain setData.
     * Ne dessine pas : l'appelant planifie un draw.
     * @returns la plage effective après bornage
     */
    setVisibleTimeRange(range: GraphTimeRangeInput | null): {
        start: Date;
        end: Date;
    } | null;
    /** Plage visible effective, ou `null` quand toute la chronique est affichée. */
    getVisibleTimeRange(): {
        start: Date;
        end: Date;
    } | null;
    /** True when the axis is currently scaled on a visible time range. */
    isTimeRangeActive(): boolean;
    /**
     * Ignore temporairement la plage visible (export de toute la chronique)
     * sans perdre la plage demandée. Ne dessine pas.
     * @returns true si l'échelle de l'axe a changé
     */
    setTimeRangeSuspended(suspended: boolean): boolean;
    /** Bornes de données (START → dernier STOP), `null` sans relevés. */
    getDataTimeBounds(): {
        start: Date;
        end: Date;
    } | null;
    /**
     * Abscisse monde de la fin de l'axe temporel (borne de fin, avant la
     * flèche). Disponible après draw().
     */
    getTimeEndPos(): number | null;
    /** Labels currently stored on ticks (positions unchanged). */
    getTickLabels(): readonly string[];
    /**
     * Largeur d'un texte pour le style des labels de tick, via un canvas 2D
     * hors-DOM réutilisé (measureText). Fallback grossier si `document` n'est
     * pas disponible (SSR).
     */
    private measureTextWidth;
    private measureLabelWidth;
    /**
     * Space in screen pixels below X labels, including both inclinations.
     * Auto reserves the inclined case before collision filtering so resizing
     * cannot create a feedback loop between orientation and the available space.
     */
    getRequiredBottomMargin(): number;
    private computeLabelForTick;
    /**
     * Mention de format affichée sous la flèche de fin d'axe (ex. "(hh:mn:sec)").
     * Uniquement pour un format fixe (pas Auto, adaptatif donc auto-descriptif)
     * en mode calendrier (le mode chronomètre porte déjà l'unité en toutes
     * lettres dans chaque valeur, ex. "62m03s" — pas d'ambiguïté à lever).
     */
    private getFormatMentionText;
    setData(observation: IObservation): void;
    /**
     * Bornes de l'axe : la plage visible si elle est active, sinon les bornes
     * de données (calcul historique, inchangé).
     */
    private getAxisTimeBounds;
    /** Graduations sur les bornes de l'axe (données ou plage visible). */
    private rebuildTicks;
    draw(): void;
    getLabelDescriptors(): AxisLabelDescriptor[];
}
//# sourceMappingURL=x-axis.d.ts.map