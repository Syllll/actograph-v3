<template>
  <p v-if="single" class="note" data-testid="one-only">{{ $t('projects.oneOnly') }}</p>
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
    <p v-if="view.uneven" class="note q-mt-sm">{{ $t('projects.uneven') }}</p>
    <p v-if="!view.shared.length" class="note q-mt-sm">{{ $t('projects.nothing') }}</p>
    <q-btn
      v-if="view.shared.length || view.own.length"
      flat
      dense
      no-caps
      color="accent"
      icon-right="mdi-arrow-right"
      class="q-mt-sm"
      :label="$t('projects.seeCategories')"
      @click="$emit('open', '')"
    />
  </stat-card>
  <stat-card v-if="view.own.length" :title="$t('projects.own')">
    <p class="note">{{ messages.PROJECT_OWN }}</p>
    <own-bands @open="$emit('open', $event)" />
  </stat-card>
</template>
<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { view, useProjectData } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import OwnBands from '../OwnBands.vue';
import StatCard from './StatCard.vue';
export default defineComponent({
  components: { OwnBands, StatCard },
  /** A category to look at, or '' for all of them. */
  emits: { open: (_category: string) => true },
  setup() {
    const { t } = useI18n(),
      fmt = useProjectFormat();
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
      single: computed(() => view.value.groups.reduce((n, g) => n + g.items.length, 0) === 1),
      byGroup: computed(() => view.value.groups.length > 4),
      messages: useProjectData().messages,
    };
  },
});
</script>
<style lang="scss" scoped>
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
