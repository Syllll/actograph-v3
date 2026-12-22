/**
 * Plage de temps visible sur l'axe X (zoom temporel par double curseur).
 *
 * Distincte du zoom caméra (molette, pan) : elle recalcule l'échelle et les
 * graduations de l'axe X sur la plage, les données restant complètes.
 */
export interface TimeRangeMs {
    startMs: number;
    endMs: number;
}
/** Plage passée par l'API publique (`PixiApp.setTimeRange`). */
export interface GraphTimeRangeInput {
    start: Date | string | number;
    end: Date | string | number;
}
/** Convertit une plage d'entrée en millisecondes ; `null` si mal formée. */
export declare function toTimeRangeMs(range: GraphTimeRangeInput | null | undefined): TimeRangeMs | null;
/**
 * Ramène une plage demandée dans les bornes de données.
 *
 * Renvoie `null` (= toute la chronique) si la plage est absente, inversée, de
 * largeur nulle, entièrement hors des données, ou si elle couvre déjà toutes
 * les données : sans plage effective, l'axe garde son calcul historique.
 */
export declare function clampTimeRangeToData(range: TimeRangeMs | null, data: TimeRangeMs | null): TimeRangeMs | null;
//# sourceMappingURL=time-range.utils.d.ts.map