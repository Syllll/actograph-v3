import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectChronicle } from '@actograph/core';
import { formatShortDuration } from 'src/composables/use-statistics/statistics-duration.utils';
import { view } from './data';
export const UNDEFINED_VALUE = '—';
export function useProjectFormat() {
  const { t, locale } = useI18n();
  const dec = (v: number | null, digits = 1) =>
    v == null ? UNDEFINED_VALUE : v.toLocaleString(locale.value, { maximumFractionDigits: digits });
  const pct = (v: number | null) =>
    v == null
      ? UNDEFINED_VALUE
      : (v / 100).toLocaleString(locale.value, {
          style: 'percent',
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        });
  const units = () => ({
    day: t('statisticsUi.durationUnitDay'),
    hour: t('statisticsUi.durationUnitHour'),
    minute: t('statisticsUi.durationUnitMinute'),
    second: t('statisticsUi.durationUnitSecond'),
  });
  // Same writing as the Statistics page of a chronicle. Without seconds, the
  // duration is rounded to the minute (lists and home).
  const fd = (ms: number | null, withSeconds = true) => {
    if (ms == null) return UNDEFINED_VALUE;
    if (withSeconds || ms < 60000) return formatShortDuration(Math.round(ms / 1000) * 1000, units());
    const { second } = units();
    return formatShortDuration(Math.round(ms / 60000) * 60000, units()).replace(
      new RegExp(' 0' + second + '$'),
      ''
    );
  };
  /** Seconds only matter below ten minutes. */
  const time = (ms: number) => fd(ms, ms < 600000);
  const date = (o: ProjectChronicle) =>
    o.timeZone === null
      ? t('projects.relative')
      : o.startMs == null
      ? UNDEFINED_VALUE
      : new Date(o.startMs).toLocaleString(locale.value, {
          dateStyle: 'short',
          timeStyle: 'short',
          timeZone: o.timeZone || undefined,
        });
  const colors = computed(
    () =>
      new Map(view.value.protocol.categories.flatMap((c) => c.codes.map((n) => [n.key, n.color] as const)))
  );
  const names = computed(() => new Map(view.value.rows.map((o) => [o.observationId, o.source.name])));
  const labels = computed(() => new Map(view.value.protocol.nodes.map((n) => [n.key, n.name])));
  const group = (key: string | null) =>
    view.value.groups.find((g) => g.key === key)?.name ?? t('projects.allChronicles');
  const name = (id: number) => names.value.get(id);
  const label = (key: string) => labels.value.get(key);
  const quoted = (value: string) => t('projects.quoted', { name: value });
  // « A », « B », « C » et 2 autres
  const quotedList = (found: string[], max = 3) => {
    const items = found.slice(0, max).map(quoted);
    if (found.length > max) items.push(t('projects.others', found.length - max));
    return new Intl.ListFormat(locale.value, { style: 'long', type: 'conjunction' }).format(items);
  };
  const nameList = (ids: number[], max = 3) =>
    quotedList(
      ids.flatMap((id) => names.value.get(id) ?? []),
      max
    );
  const color = (key: string) => colors.value.get(key);
  return { fd, time, dec, pct, date, group, name, label, color, quoted, quotedList, nameList };
}
