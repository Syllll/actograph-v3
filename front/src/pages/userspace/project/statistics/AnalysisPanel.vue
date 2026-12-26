<template>
  <stat-card v-if="tab === 'category'" :title="cat.name">
    <template v-if="cat.kind === 'continuous'">
      <div class="text-subtitle2">{{ $t('projects.share') }}</div>
      <group-bars :rows="shares" :format="pct" no-legend class="q-mb-lg" />
    </template>
    <div class="text-subtitle2">{{ $t('projects.rates') }}</div>
    <group-bars :rows="rates" :format="dec" />
    <p v-if="rates.some((l) => l.own)" class="note">{{ messages.PROJECT_OWN }}</p>
  </stat-card>
  <template v-if="tab === 'cuts'">
    <stat-card :title="$t('projects.track')">
      <div class="sentence row">
        <q-select
          v-model="cutBy"
          outlined
          dense
          emit-value
          map-options
          :options="options"
          :label="$t('projects.interrupts')"
        />
        <q-select
          v-model="tracked"
          outlined
          dense
          emit-value
          map-options
          multiple
          :options="peers"
          :label="$t('projects.tracked')"
        />
      </div>
    </stat-card>
    <stat-card v-if="cuts?.details.length">
      <div v-for="key in keys" :key="key">
        <div class="text-subtitle2">{{ $t('projects.' + key) }}</div>
        <group-bars
          bare
          :rows="[{ code: cutBy, groups: cuts[key] }]"
          :format="key === 'rate' ? dec : fd"
          :no-legend="key !== 'longest'"
          class="q-mb-md"
        />
      </div>
      <p v-if="cuts.lost" class="note">{{ $t('projects.lost', { count: cuts.lost }) }}</p>
    </stat-card>
    <p v-else>{{ $t('projects.noData') }}</p>
    <stat-card>
      <q-select
        v-model="after"
        outlined
        dense
        emit-value
        map-options
        :options="options"
        :label="$t('projects.after')"
      />
      <group-bars v-if="next.length" :rows="next" :format="pct" />
      <p v-else>{{ $t('projects.noData') }}</p>
    </stat-card>
  </template>
  <stat-card v-if="tab === 'advanced'" :title="$t('projects.conditional')">
    <q-select
      v-if="conditions.length"
      v-model="condition"
      outlined
      dense
      emit-value
      map-options
      :options="conditions"
      :label="$t('projects.condition')"
    />
    <group-bars v-if="conditional.length" :rows="conditional" :format="pct" />
    <p v-else>{{ $t('projects.noData') }}</p>
  </stat-card>
</template>
<script lang="ts">
import { computed, defineComponent, ref, watch, type PropType } from 'vue';
import {
  projectInterruptions,
  projectAfter,
  projectConditional,
  type ProjectCategory,
} from '@actograph/core';
import { view, useProjectData } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import GroupBars from '../GroupBars.vue';
import StatCard from './StatCard.vue';
export default defineComponent({
  components: { GroupBars, StatCard },
  props: { cat: { type: Object as PropType<ProjectCategory>, required: true }, tab: String },
  setup(props) {
    const lines = computed(() =>
      [...view.value.shared, ...view.value.own].filter((l) => l.category === props.cat.key)
    );
    const options = computed(() => props.cat.codes.map((c) => ({ value: c.key, label: c.name })));
    const cutBy = ref(options.value[0].value),
      after = ref(cutBy.value),
      tracked = ref<string[]>([]);
    const peers = computed(() => options.value.filter((o) => o.value !== cutBy.value));
    watch(
      peers,
      (list) => {
        tracked.value = tracked.value.filter((k) => list.some((o) => o.value === k));
        if (!tracked.value.length) tracked.value = list.slice(0, 1).map((o) => o.value);
      },
      { immediate: true }
    );
    const cuts = computed(() =>
      tracked.value.length
        ? projectInterruptions(view.value, props.cat.key, cutBy.value, tracked.value)
        : null
    );
    const next = computed(() =>
      projectAfter(view.value, props.cat.key, after.value).map((l) => ({
        code: l.code,
        groups: l.groups.map((g) => ({
          ...g,
          n: g.values.length,
          size: view.value.groups.find((x) => x.key === g.key)!.items.length,
          mean: g.mean === null ? null : g.mean * 100,
          values: g.values.map((v) => ({ ...v, value: v.value === null ? null : v.value * 100 })),
        })),
      }))
    );
    const conditions = computed(() =>
      view.value.protocol.categories
        .filter(
          (c) =>
            c.key !== props.cat.key &&
            c.kind === 'continuous' &&
            c.ids.some((id) => props.cat.ids.includes(id))
        )
        .flatMap((c) => c.codes.map((n) => ({ value: n.key, label: c.name + ' · ' + n.name })))
    );
    const condition = ref(conditions.value[0]?.value);
    const conditional = computed(() =>
      condition.value ? projectConditional(view.value, props.cat.key, condition.value) : []
    );
    return {
      ...useProjectFormat(),
      messages: useProjectData().messages,
      options,
      cutBy,
      after,
      peers,
      tracked,
      cuts,
      next,
      conditions,
      condition,
      conditional,
      keys: ['rate', 'back', 'longest'] as const,
      shares: computed(() => lines.value.map((l) => ({ ...l, groups: l.shares }))),
      rates: computed(() => lines.value.map((l) => ({ ...l, groups: l.rates }))),
    };
  },
});
</script>
