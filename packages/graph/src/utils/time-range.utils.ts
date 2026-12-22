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

function toMs(value: Date | string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** Convertit une plage d'entrée en millisecondes ; `null` si mal formée. */
export function toTimeRangeMs(range: GraphTimeRangeInput | null | undefined): TimeRangeMs | null {
  if (!range) return null;
  const startMs = toMs(range.start);
  const endMs = toMs(range.end);
  if (startMs === null || endMs === null) return null;
  return { startMs, endMs };
}

/**
 * Ramène une plage demandée dans les bornes de données.
 *
 * Renvoie `null` (= toute la chronique) si la plage est absente, inversée, de
 * largeur nulle, entièrement hors des données, ou si elle couvre déjà toutes
 * les données : sans plage effective, l'axe garde son calcul historique.
 */
export function clampTimeRangeToData(
  range: TimeRangeMs | null,
  data: TimeRangeMs | null,
): TimeRangeMs | null {
  if (!range || !data) return null;
  if (!Number.isFinite(range.startMs) || !Number.isFinite(range.endMs)) return null;
  if (!(data.endMs > data.startMs)) return null;
  if (!(range.endMs > range.startMs)) return null;

  const startMs = Math.max(range.startMs, data.startMs);
  const endMs = Math.min(range.endMs, data.endMs);
  if (!(endMs > startMs)) return null;
  if (startMs === data.startMs && endMs === data.endMs) return null;
  return { startMs, endMs };
}
