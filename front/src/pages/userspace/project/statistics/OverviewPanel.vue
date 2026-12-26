<template>
  <p v-if="single" class="note" data-testid="one-only">{{ $t('projects.oneOnly') }}</p>
  <stat-card :title="title">
    <template v-if="overview.length">
      <p class="note">{{ note }}</p>
      <group-bars :rows="overview" :format="view.overview.length ? pct : dec" :no-legend="single" />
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
    <q-markup-table flat bordered>
      <thead>
        <tr>
          <th class="text-left">{{ $t('projects.metric') }}</th>
          <th v-for="g in view.groups" :key="g.key ?? 0" class="text-right">{{ group(g.key) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="m in metrics" :key="m.label">
          <td>{{ m.label }}</td>
          <td v-for="(v, i) in m.values" :key="i" class="text-right">{{ v }}</td>
        </tr>
      </tbody>
    </q-markup-table>
    <p v-if="view.uneven" class="note">{{ $t('projects.uneven') }}</p>
  </stat-card>
</template>
<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { view, useProjectData } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import GroupBars from '../GroupBars.vue';
import OwnBands from '../OwnBands.vue';
import StatCard from './StatCard.vue';
export default defineComponent({
  components: { GroupBars, OwnBands, StatCard },
  emits: ['open'],
  setup() {
    const { t } = useI18n(),
      fmt = useProjectFormat();
    const overview = computed(() =>
      view.value.overview.length
        ? view.value.overview.map((l) => ({ ...l, groups: l.shares }))
        : view.value.shared.slice(0, 5).map((l) => ({ ...l, groups: l.rates }))
    );
    const counted = computed(() => view.value.groups.reduce((n, g) => n + g.items.length, 0));
    const compared = computed(() => view.value.groups.length > 1);
    const title = computed(() =>
      !compared.value
        ? t('projects.timeShare')
        : t(view.value.own.length || !view.value.biggest.length ? 'projects.shared' : 'projects.biggest')
    );
    const note = computed(() =>
      !view.value.overview.length
        ? t('projects.rates')
        : t(compared.value ? 'projects.compareNote' : 'projects.soloNote')
    );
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
          .map((c) => row(c.name + ' · ' + t('projects.perHour'), (g) => fmt.dec(g.eventsPerHour[c.key]))),
      ];
    });
    return {
      ...fmt,
      view,
      metrics,
      overview,
      title,
      note,
      partial,
      single: computed(() => counted.value === 1),
      messages: useProjectData().messages,
    };
  },
});
</script>
