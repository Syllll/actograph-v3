/**
 * Édition d'un état depuis le graphe d'analyse : traduit un clic du moteur
 * (outil Ajuster) en ouverture de l'éditeur de plage. Pur, sans Vue ni Pixi.
 */
import {
  formatCalendarDateTime,
  parseCalendarDateAtNoonInTimeZone,
  type StateRange,
  type StateRanges,
} from '@actograph/core';
import type { PlotHit } from '@actograph/graph';
import type { RangeTimeKind } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';

export type PlotEditTarget =
  | { kind: 'edit'; range: StateRange }
  | {
    kind: 'create';
    initial: { categoryId: string; observableName: string | null; start: Date; end: null };
  };

/**
 * Date de début proposée pour un clic sur une zone vide : jour civil (midi
 * dans le fuseau) en dates seules, sinon seconde la plus proche.
 */
export function roundPlotClickTime(
  timeMs: number,
  options: { timeKind: RangeTimeKind; timeZone: string; durationOrigin?: Date | null },
): Date {
  if (options.timeKind === 'date') {
    const day = formatCalendarDateTime(new Date(timeMs), options.timeZone, 'DD/MM/YYYY');
    const noon = parseCalendarDateAtNoonInTimeZone(day, options.timeZone);
    if (noon) return noon;
  }
  const origin = options.timeKind === 'duration' ? options.durationOrigin?.getTime() ?? 0 : 0;
  return new Date(origin + Math.round((timeMs - origin) / 1000) * 1000);
}

function readingRefs(range: NonNullable<PlotHit['range']>): string[] {
  const refs: string[] = [];
  if (range.startReadingId !== null) refs.push(`id:${range.startReadingId}`);
  if (range.startReadingTempId) refs.push(`tmp:${range.startReadingTempId}`);
  return refs;
}

/**
 * Plage à modifier (clic sur un état) ou plage à créer (clic sur une zone
 * vide d'une ligne). `null` pour une catégorie sans plages (ponctuelle).
 */
export function resolvePlotEditTarget(
  hit: PlotHit,
  ranges: StateRanges,
  timeOptions: { timeKind: RangeTimeKind; timeZone: string; durationOrigin?: Date | null },
): PlotEditTarget | null {
  if (!hit.continuous) return null;
  const category = ranges.categories.find((entry) => entry.categoryId === hit.categoryId);
  if (!category) return null;

  if (hit.range) {
    const refs = readingRefs(hit.range);
    const startMs = hit.range.startMs;
    const observableName = hit.range.observableName;
    const range = category.ranges.find((entry) => refs.includes(entry.startReadingId))
      ?? category.ranges.find((entry) =>
        entry.start.getTime() === startMs && entry.observableName === observableName);
    if (range) return { kind: 'edit', range };
  }

  const observableName = hit.observableName && category.observableNames.includes(hit.observableName)
    ? hit.observableName
    : null;
  return {
    kind: 'create',
    initial: {
      categoryId: hit.categoryId,
      observableName,
      start: roundPlotClickTime(hit.timeMs, timeOptions),
      end: null,
    },
  };
}
