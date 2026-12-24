/**
 * Texte d'une action (`AdjustSummary`) : message affiché après l'écriture et
 * libellé dans la liste des actions. Les instants ont le format des champs
 * « Du / Au » de la réglette du graphe.
 */
import { useI18n } from 'vue-i18n';
import { getLocalTimeZone, getObservationTimeZone, TimeDisplayFormatEnum, type AdjustSummary } from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { formatRangeBoundary } from 'src/utils/graph-time-range';

const COUNT_KEYS = ['created', 'updated', 'deleted'] as const;

export function useAdjustSummaryText() {
  const { t, te } = useI18n();
  const observation = useObservation();

  const formatInstant = (ms: number): string => {
    const current = observation.sharedState.currentObservation;
    return formatRangeBoundary(ms, {
      mode: observation.isChronometerMode.value ? 'chronometer' : 'calendar',
      timeZone: getObservationTimeZone(current?.meta) ?? getLocalTimeZone(),
      dateOnly: current?.meta?.timeDisplayFormat === TimeDisplayFormatEnum.DateOnly,
      milliseconds: ms % 1000 !== 0,
    });
  };

  /** Ce qui a été fait : « « Salon » supprimé ». */
  const describe = ({ code, params }: AdjustSummary): string => {
    const values = Object.fromEntries(Object.entries(params).map(([name, value]) => (
      name.endsWith('Ms') && typeof value === 'number'
        ? [name.slice(0, -2), formatInstant(value)]
        : [name, value])));
    // Passage sans fin (jusqu'au relevé suivant), annotation sans texte.
    const variant = params.text === '' ? 'untitled' : params.toMs == null ? 'open' : null;
    const key = [`graphTools.actions.${code}-${variant}`, `graphTools.actions.${code}`].find((name) => te(name));
    return key ? t(key, values) : t('graphTools.actions.other');
  };

  /** Ce qui a été écrit : « 1 relevé modifié, 1 supprimé » ; vide sans relevé. */
  const describeCounts = ({ counts }: AdjustSummary): string => COUNT_KEYS
    .filter((name) => counts[name] > 0)
    .map((name) => t(`graphTools.counts.${name}`, { count: counts[name] }, counts[name]))
    .join(', ');

  const summaryText = (summary: AdjustSummary): string => {
    const counts = describeCounts(summary);
    return counts
      ? t('graphTools.actions.withCounts', { action: describe(summary), counts })
      : t('graphTools.actions.withoutCounts', { action: describe(summary) });
  };

  return { formatInstant, summaryText };
}
