/**
 * Texte d'une action (`AdjustSummary`) : message affiché après l'écriture et
 * libellé dans la liste des actions. Les instants ont le format des champs
 * « Du / Au » de la réglette du graphe, sans ce qui ne varie pas : la date d'une
 * chronique d'un seul jour, les jours d'une durée de moins de 24 heures.
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { getLocalTimeZone, getObservationTimeZone, TimeDisplayFormatEnum, type AdjustSummary } from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { formatRangeBoundary } from 'src/utils/graph-time-range';

const COUNT_KEYS = ['created', 'updated', 'deleted'] as const;

export function useAdjustSummaryText() {
  const { t, te } = useI18n();
  const observation = useObservation();

  const timeZone = () =>
    getObservationTimeZone(observation.sharedState.currentObservation?.meta) ?? getLocalTimeZone();
  const dayOf = (ms: number) => formatRangeBoundary(ms, { mode: 'calendar', timeZone: timeZone(), dateOnly: true });

  /** Jour de tous les relevés, `null` s'ils en couvrent plusieurs. */
  const singleDay = computed<string | null>(() => {
    const instants = (observation.readings?.sharedState?.currentReadings ?? [])
      .map((reading) => new Date(reading.dateTime).getTime())
      .filter(Number.isFinite);
    if (instants.length === 0) return null;
    const first = dayOf(instants.reduce((a, b) => Math.min(a, b)));
    return first === dayOf(instants.reduce((a, b) => Math.max(a, b))) ? first : null;
  });

  const formatInstant = (ms: number): string => {
    if (observation.isChronometerMode.value) {
      return formatRangeBoundary(ms, { mode: 'chronometer' }).replace(/^0+j /, '').replace(/\.000$/, '');
    }
    const dateOnly = observation.sharedState.currentObservation?.meta?.timeDisplayFormat === TimeDisplayFormatEnum.DateOnly;
    const text = formatRangeBoundary(ms, {
      mode: 'calendar', timeZone: timeZone(), dateOnly, milliseconds: ms % 1000 !== 0,
    });
    const day = singleDay.value;
    return !dateOnly && day !== null && text.startsWith(`${day} `) ? text.slice(day.length + 1) : text;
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
