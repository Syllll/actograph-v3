<template>
  <section class="category" :aria-label="cat.name">
    <h2 class="category__name">{{ cat.name }}</h2>
    <stat-card v-if="shares.length">
      <h3 class="chart-title">{{ $t('projects.timeIn') }}</h3>
      <group-bars
        :rows="shares"
        :format="pct"
        unit="percent"
        :beside="time"
        :beside-title="$t('projects.meanTime')"
        :no-legend="single"
      />
    </stat-card>
    <stat-card v-if="rates.length">
      <h3 class="chart-title">{{ $t('projects.rates') }}</h3>
      <p class="note">{{ $t('projects.ratesHint') }}</p>
      <group-bars :rows="rates" :format="dec" :no-legend="single" />
    </stat-card>
    <p v-else class="note">{{ $t('projects.noData') }}</p>
    <p v-if="partial" class="note" data-testid="partial-note">
      {{ $t('projects.partial', { names: partial }) }}
    </p>
    <p v-if="rates.some((l) => l.own)" class="note">{{ messages.PROJECT_OWN }}</p>
  </section>
</template>
<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import type { ProjectCategory } from '@actograph/core';
import { view, useProjectData } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import GroupBars from '../GroupBars.vue';
import StatCard from './StatCard.vue';
import { byGap, gapOf } from './gap';
export default defineComponent({
  components: { GroupBars, StatCard },
  props: {
    cat: { type: Object as PropType<ProjectCategory>, required: true },
    /** The greatest gap between two groups first, instead of the order of the protocol. */
    sorted: Boolean,
  },
  setup(props) {
    const format = useProjectFormat();
    const lines = computed(() => {
      const found = new Map([...view.value.shared, ...view.value.own].map((l) => [l.code, l]));
      return props.cat.codes.flatMap((c) => found.get(c.key) ?? []);
    });
    const order = <T extends { groups: { mean: number | null }[] }>(list: T[]) =>
      props.sorted ? byGap(list, (l) => gapOf(l.groups)) : list;
    // Observables that some of the protocols of this category do not have.
    const partial = computed(() => {
      const some = props.cat.codes.filter((c) => c.ids.length < props.cat.ids.length);
      return some.length ? format.quotedList(some.map((c) => c.name)) : '';
    });
    return {
      ...format,
      messages: useProjectData().messages,
      partial,
      single: computed(() => view.value.groups.reduce((n, g) => n + g.items.length, 0) === 1),
      shares: computed(() =>
        order(
          lines.value
            .filter((l) => l.shares.length)
            .map((l) => ({ code: l.code, own: l.own, groups: l.shares, beside: l.durations }))
        )
      ),
      rates: computed(() => order(lines.value.map((l) => ({ code: l.code, own: l.own, groups: l.rates })))),
    };
  },
});
</script>
<style lang="scss" scoped>
.category {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.category__name {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 600;
  line-height: 1.3;
}
</style>
