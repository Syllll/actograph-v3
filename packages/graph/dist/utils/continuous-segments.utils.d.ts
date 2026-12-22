import type { IProtocolItem, IReading, OpenStateEndMode } from '@actograph/core';
/**
 * Nom de l'observable réservé de fin d'état d'une catégorie
 * (`meta.role = 'stateEnd'`), ou `null` si la catégorie n'en a pas.
 */
export declare function getStateEndObservableName(category: Pick<IProtocolItem, 'children'> | null | undefined): string | null;
/** Vrai pour un relevé DATA qui marque la fin explicite d'un état. */
export declare function isStateEndReading(reading: IReading | undefined, endObservableName: string | null | undefined): boolean;
/** Global STOP markers injected into every continuous category. */
export declare function extractSessionBoundaryReadings(readings: IReading[]): IReading[];
/** Nom du STOP synthétique qui prolonge les états ouverts jusqu'à la fin de l'axe. */
export declare const OPEN_STATE_AXIS_END_NAME = "__open-state-axis-end__";
/**
 * Option `openStateEnd = 'axisEnd'` : quand aucun STOP ne suit le dernier état de la
 * chronique, renvoie un STOP synthétique (sans identifiant, jamais enregistré)
 * à la fin de l'axe, pour que le dernier état de chaque catégorie continue y
 * soit prolongé. `null` avec `lastReading` (rendu historique) ou si la
 * chronique est close.
 */
export declare function buildOpenStateAxisEndReading(readings: IReading[], openStateEnd: OpenStateEndMode | undefined, 
/** Fin de l'axe X (marge jusqu'à maintenant, fin d'unité), si plus tardive. */
axisEndMs?: number | null): IReading | null;
/**
 * Merges category DATA readings with global STOP markers and trims
 * entries before the first DATA (e.g. leading STOP markers).
 */
export declare function mergeContinuousCategoryReadings(categoryDataReadings: IReading[], sessionBoundaryReadings: IReading[], 
/** Fin explicite : à instant égal, elle passe avant l'état (`compareStateEndFirst`). */
endObservableName?: string | null): IReading[];
/** True when a DATA reading starts a new session without bridging the previous segment. */
export declare function isNewSessionWithoutBridge(reading: IReading, previousReading: IReading | undefined): boolean;
/** True when a consecutive STOP should be skipped during continuous rendering. */
export declare function shouldSkipConsecutiveStop(reading: IReading, previousReading: IReading | undefined): boolean;
/** True when a reading should not draw geometry in the continuous normal loop. */
export declare function shouldSkipInContinuousDraw(reading: IReading, previousReading: IReading | undefined): boolean;
/**
 * Returns indices where a new continuous segment starts (first DATA, then each
 * DATA after STOP without bridge). Pauses do not split segments.
 */
export declare function getContinuousSegmentStartIndices(readings: readonly IReading[]): number[];
/**
 * Consecutive DATA pairs within the same continuous segment (no bridge across
 * STOP). Pauses are ignored and do not break pairing. Used for background and
 * frieze rendering.
 *
 * The last DATA of a segment is also paired with the first STOP after it
 * (the stop that actually ends the activity). Later consecutive STOPs from
 * other sessions are ignored, matching shouldSkipConsecutiveStop on the
 * normal trace.
 */
export declare function iterContinuousDataPairs(readings: readonly IReading[], options?: {
    endObservableName?: string | null;
}): Array<{
    from: IReading;
    to: IReading;
}>;
//# sourceMappingURL=continuous-segments.utils.d.ts.map