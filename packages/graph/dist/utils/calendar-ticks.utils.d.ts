/**
 * Graduations calendaires réelles de l'axe X (mode calendrier).
 *
 * Les graduations tombent au 1er janvier, au 1er du mois, au lundi des
 * semaines ISO 8601 (semaine 1 = celle qui contient le premier jeudi) ou à
 * minuit, calculés dans le fuseau de la chronique (heure locale de l'appareil
 * sans fuseau). Quand il y aurait trop de graduations, l'unité monte à
 * l'unité supérieure alignée (jour, semaine, mois, année) plutôt qu'à un
 * multiple arbitraire de jours ou de semaines ; seuls les mois (tous les 2, 3
 * ou 6 mois, alignés sur janvier) et les années (tous les 2, 5, 10 ans…)
 * prennent un pas multiple. Sur une plage plus courte (réglette), l'unité
 * choisie redevient effective.
 *
 * Module pur : aucune dépendance à PixiJS.
 */
import { TimeDisplayFormatEnum } from '@actograph/core';
export type CalendarTickUnit = 'year' | 'month' | 'isoWeek' | 'day';
export interface CalendarTick {
    timeMs: number;
    label: string;
}
export interface CalendarTicksInput {
    startMs: number;
    endMs: number;
    unit: CalendarTickUnit;
    /** Fuseau IANA de la chronique ; absent = heure locale de l'appareil. */
    timeZone?: string;
    /** Nombre maximal de graduations avant de passer à un pas multiple. */
    maxTicks?: number;
}
export declare const DEFAULT_CALENDAR_MAX_TICKS = 10;
/** Pas multiples candidats, par unité, du plus fin au plus large. */
export declare const CALENDAR_TICK_STEPS: Readonly<Record<CalendarTickUnit, readonly number[]>>;
interface CivilDate {
    year: number;
    month: number;
    day: number;
}
/** Jours depuis le 1970-01-01 (algorithme « days from civil »). */
export declare function daysFromCivil(year: number, month: number, day: number): number;
/** Date civile d'un nombre de jours depuis le 1970-01-01. */
export declare function civilFromDays(days: number): CivilDate;
/** Numéro et année de semaine ISO 8601 d'un jour. */
export declare function isoWeekOfDays(days: number): {
    isoYear: number;
    week: number;
};
/**
 * Premier instant d'un jour civil dans le fuseau : minuit, ou le premier
 * instant existant si minuit est sauté par un changement d'heure.
 */
export declare function startOfCivilDayMs(year: number, month: number, day: number, timeZone?: string): number;
/** Libellé d'une graduation : 2014 ; 01/2014 ; S12 2014 ; 03/01/2014. */
export declare function formatCalendarTickLabel(timeMs: number, unit: CalendarTickUnit, timeZone?: string): string;
/** Pas multiple le plus fin qui ne dépasse pas `maxTicks` graduations. */
export declare function chooseCalendarStep(unit: CalendarTickUnit, unitCount: number, maxTicks: number): number;
export interface CalendarTickPlan {
    /** Unité effectivement utilisée (l'unité demandée ou une unité supérieure). */
    unit: CalendarTickUnit;
    step: number;
    ticks: CalendarTick[];
}
/**
 * Graduations calendaires de `[startMs, endMs]`, bornes incluses, avec
 * l'unité effective. `null` pour une plage invalide ou sans graduation.
 */
export declare function computeCalendarTickPlan(input: CalendarTicksInput): CalendarTickPlan | null;
/**
 * Graduations calendaires de `[startMs, endMs]`, bornes incluses.
 * Renvoie une liste vide pour une plage invalide.
 */
export declare function computeCalendarTicks(input: CalendarTicksInput): CalendarTick[];
/**
 * Durée affichée à partir de laquelle l'unité `auto` passe aux dates sans
 * heures. Sous les 7 jours ronds, pour qu'une semaine civile reste du même
 * côté du seuil malgré un changement d'heure.
 */
export declare const AUTO_CALENDAR_MIN_SPAN_MS: number;
/** Seuil avec le format « Date seule » : en dessous, les dates se répéteraient. */
export declare const AUTO_CALENDAR_DATE_ONLY_MIN_SPAN_MS: number;
/** Deux semaines en jours, trois mois en semaines, puis mois et années. */
export declare const AUTO_CALENDAR_MAX_TICKS = 14;
/** Un format fixe avec des heures est un choix explicite : il garde ses graduations. */
export declare function allowsAutoCalendarTicks(format: TimeDisplayFormatEnum | undefined): boolean;
/**
 * Unité `auto` : graduations calendaires (jour, semaine, mois, année) quand la
 * durée affichée est longue. `null` sur une durée courte ou avec un format à
 * heures : calcul historique. Les semaines sont datées du lundi plutôt que
 * numérotées.
 */
export declare function resolveAutoCalendarTicks(input: {
    startMs: number;
    endMs: number;
    timeDisplayFormat?: TimeDisplayFormatEnum;
    timeZone?: string;
}): CalendarTickPlan | null;
/**
 * Origine d'axe en millisecondes : date seule `YYYY-MM-DD` (minuit dans le
 * fuseau) ou instant ISO complet. `null` si absente ou illisible.
 */
export declare function resolveAxisOriginMs(origin: string | null | undefined, timeZone?: string): number | null;
/**
 * Fin de l'unité calendaire qui contient `ms` : début de l'unité suivante
 * (1er janvier suivant pour l'année…). Un instant déjà au début d'une unité
 * est renvoyé tel quel.
 */
export declare function endOfCalendarUnitMs(ms: number, unit: CalendarTickUnit, timeZone?: string): number;
/**
 * Fin de l'axe quand un état ouvert s'y prolonge (`openStateEnd =
 * 'axisEnd'`) : la plus tardive entre le dernier relevé et maintenant quand
 * un état reste ouvert, pour qu'il soit visible, puis arrondie à la fin de
 * l'unité d'axe calendaire (fin d'année…). Sans unité, l'instant est gardé.
 * Une chronique close s'arrête à son STOP, sans arrondi.
 */
export declare function resolveOpenAxisEndMs(rawEndMs: number, options: {
    open: boolean;
    nowMs: number;
    unit: CalendarTickUnit | null;
    timeZone?: string;
}): number;
export {};
//# sourceMappingURL=calendar-ticks.utils.d.ts.map