import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectChronicle } from '@actograph/core';
import { view } from './data';
export function useProjectFormat() {
  const { t, locale } = useI18n();
  const dec = (v: number | null, digits = 1) =>
    v == null ? '-' : v.toLocaleString(locale.value, { maximumFractionDigits: digits });
  const pct = (v: number | null) =>
    v == null
      ? '-'
      : (v / 100).toLocaleString(locale.value, { style: 'percent', maximumFractionDigits: 1 });
  const fd = (ms: number | null) => {
    if (ms == null) return '-';
    let seconds = Math.round(ms / 1000);
    const hours = Math.floor(seconds / 3600),
      minutes = Math.floor(seconds / 60) % 60;
    seconds %= 60;
    const unit = (n: number, unit: string) => n.toLocaleString(locale.value, { style: 'unit', unit });
    return [
      hours ? unit(hours, 'hour') : '',
      minutes ? unit(minutes, 'minute') : '',
      seconds || (!hours && !minutes) ? unit(seconds, 'second') : '',
    ]
      .filter(Boolean)
      .join(' ');
  };
  const date = (o: ProjectChronicle) =>
    o.timeZone === null
      ? t('projects.relative')
      : o.startMs == null
      ? '-'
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
  const color = (key: string) => colors.value.get(key);
  return { fd, dec, pct, date, group, name, label, color };
}
