<template>
  <p v-if="single" class="note" data-testid="one-only">{{ $t('projects.oneOnly') }}</p>
  <stat-card>
    <div class="overview-head">
      <div class="text-h6">{{ title }}</div>
      <graph-segmented
        v-if="overview.length && compared && lines.length > 1"
        v-model="sorted"
        small
        density="medium"
        :options="sorts"
        :aria-label="$t('projects.sortBy')"
      />
    </div>
    <template v-if="overview.length">
      <group-bars :rows="overview" :format="hasShares ? pct : dec" :no-legend="single" legend-first />
      <q-btn
        v-if="lines.length > LIMIT"
        flat
        dense
        no-caps
        color="accent"
        :label="all ? $t('projects.showFewer') : $t('projects.showAll', { n: lines.length })"
        @click="all = !all"
      />
      <p v-if="partial" class="note q-mt-sm" data-testid="partial-note">
        {{ $t('projects.partial', { names: partial }) }}
      </p>
    </template>
    <p v-else class="note">{{ $t(view.shared.length ? 'projects.noData' : 'projects.nothing') }}</p>
  </stat-card>
  <stat-card v-if="view.own.length" :title="$t('projects.own')">
    <p class="note">{{ messages.PROJECT_OWN }}</p>
    <own-bands @open="$emit('open', $event)" />
  </stat-card>
  <stat-card :title="$t('projects.overall')">
    <!-- With many groups, one line per group reads better than one column per group. -->
    <q-markup-table flat bordered class="overview-table">
      <thead v-if="!byGroup">
        <tr>
          <th class="text-left">{{ $t('projects.metric') }}</th>
          <th v-for="g in view.groups" :key="g.key ?? 0" class="text-right">{{ group(g.key) }}</th>
        </tr>
      </thead>
      <thead v-else>
        <tr>
          <th class="text-left">{{ $t('projects.group') }}</th>
          <th v-for="m in metrics" :key="m.label" class="text-right">{{ m.label }}</th>
        </tr>
      </thead>
      <tbody v-if="!byGroup">
        <tr v-for="m in metrics" :key="m.label">
          <td>{{ m.label }}</td>
          <td v-for="(v, i) in m.values" :key="i" class="text-right">{{ v }}</td>
        </tr>
      </tbody>
      <tbody v-else>
        <tr v-for="(g, i) in view.groups" :key="g.key ?? 0">
          <td class="overview-table__group">{{ group(g.key) }}</td>
          <td v-for="m in metrics" :key="m.label" class="text-right">{{ m.values[i] }}</td>
        </tr>
      </tbody>
    </q-markup-table>
    <p v-if="view.uneven" class="note">{{ $t('projects.uneven') }}</p>
  </stat-card>
</template>
<script lang="ts">
import { computed, defineComponent, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { view, useProjectData } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import GraphSegmented from 'src/components/graph-tools/GraphSegmented.vue';
import GroupBars from '../GroupBars.vue';
import OwnBands from '../OwnBands.vue';
import StatCard from './StatCard.vue';
const LIMIT = 8;
export default defineComponent({
  components: { GraphSegmented, GroupBars, OwnBands, StatCard },
  emits: ['open'],
  setup() {
    const { t } = useI18n(),
      fmt = useProjectFormat();
    const compared = computed(() => view.value.groups.length > 1);
    const hasShares = computed(() => view.value.shared.some((l) => l.shares.length));
    // Every observable, in the order of the protocol. Sorting by gap is the user's choice.
    const sorted = ref<'protocol' | 'gap'>('protocol'),
      all = ref(false);
    const lines = computed(() => {
      const list = hasShares.value
        ? view.value.shared.filter((l) => l.shares.some((g) => g.mean !== null))
        : view.value.shared;
      return sorted.value === 'gap' ? [...list].sort((a, b) => (b.gap ?? -1) - (a.gap ?? -1)) : list;
    });
    const overview = computed(() =>
      (all.value ? lines.value : lines.value.slice(0, LIMIT)).map((l) => ({
        ...l,
        groups: hasShares.value ? l.shares : l.rates,
      }))
    );
    const counted = computed(() => view.value.groups.reduce((n, g) => n + g.items.length, 0));
    const title = computed(() => t(hasShares.value ? 'projects.timeShare' : 'projects.rates'));
    const sorts = computed(() => [
      { id: 'protocol', icon: '', label: t('projects.byProtocol'), testid: 'overview-by-protocol' },
      { id: 'gap', icon: '', label: t('projects.byGap'), testid: 'overview-by-gap' },
    ]);
    // Observables that some of the protocols of their category do not have.
    const partial = computed(() => {
      const names = new Set<string>();
      for (const l of overview.value) {
        const cat = view.value.protocol.categories.find((c) => c.key === l.category);
        const code = cat?.codes.find((c) => c.key === l.code);
        if (cat && code && code.ids.length < cat.ids.length) names.add(code.name);
      }
      return names.size ? fmt.quotedList([...names]) : '';
    });
    const metrics = computed(() => {
      const { general, uneven, protocol } = view.value;
      function row(label: string, get: (g: (typeof general)[number]) => string) {
        return { label, values: general.map(get) };
      }
      return [
        row(t('projects.chronicles'), (g) => fmt.dec(g.count)),
        row(t('projects.totalDuration'), (g) => fmt.fd(g.totalDuration)),
        row(t('projects.meanDuration'), (g) => fmt.fd(g.meanDuration)),
        row(t('projects.totalReadings'), (g) => fmt.dec(g.totalReadings)),
        ...(uneven ? [] : [row(t('projects.readingsPerHour'), (g) => fmt.dec(g.readingsPerHour))]),
        ...protocol.categories
          .filter((c) => c.kind === 'discrete')
          .map((c) => row(t('projects.perHourOf', { name: c.name }), (g) => fmt.dec(g.eventsPerHour[c.key]))),
      ];
    });
    return {
      ...fmt,
      view,
      metrics,
      overview,
      lines,
      compared,
      hasShares,
      sorted,
      sorts,
      all,
      LIMIT,
      title,
      partial,
      single: computed(() => counted.value === 1),
      byGroup: computed(() => view.value.groups.length > 4),
      messages: useProjectData().messages,
    };
  },
});
</script>
<style lang="scss" scoped>
.overview-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 16px;
}
.overview-table {
  max-width: 100%;
}
// More specific than the rule of the compact layout, which lets cells wrap.
.overview-table.q-markup-table :deep(.q-table th),
.overview-table.q-markup-table :deep(.q-table td) {
  white-space: nowrap;
}
.overview-table__group {
  position: sticky;
  left: 0;
  min-width: 140px;
  max-width: 200px;
  background: var(--surface);
  font-weight: 500;
}
.overview-table.q-markup-table :deep(.q-table td.overview-table__group) {
  white-space: normal;
}
</style>
