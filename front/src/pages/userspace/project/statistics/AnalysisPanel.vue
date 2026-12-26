<template>
  <stat-card v-if="tab === 'category'" :title="cat.name">
    <template v-if="cat.kind === 'continuous'">
      <div class="text-subtitle2">{{ $t('projects.share') }}</div>
      <group-bars :rows="shares" :format="pct" no-legend class="q-mb-lg" />
    </template>
    <div class="text-subtitle2">{{ $t('projects.rates') }}</div>
    <group-bars :rows="rates" :format="dec" />
    <p v-if="partial" class="note" data-testid="partial-note">
      {{ $t('projects.partial', { names: partial }) }}
    </p>
    <p v-if="rates.some((l) => l.own)" class="note">{{ messages.PROJECT_OWN }}</p>
  </stat-card>
  <template v-if="tab === 'cuts'">
    <stat-card :title="$t('projects.track')">
      <div class="sentence row items-center">
        <span>{{ $t('projects.when') }}</span>
        <q-select
          v-model="cutBy"
          outlined
          dense
          emit-value
          map-options
          :options="options"
          :aria-label="$t('projects.interrupts')"
        />
        <span>{{ $t('projects.interruptsVerb') }}</span>
        <q-select
          v-model="tracked"
          outlined
          dense
          emit-value
          map-options
          multiple
          :options="peers"
          :aria-label="$t('projects.tracked')"
        />
      </div>
      <p v-if="cuts" class="note q-mt-sm q-mb-none" data-testid="cuts-scope">
        {{ $t('projects.scope', { n: cuts.details.length, total: counted }) }}
      </p>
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
    <p v-if="conditional.length" class="note q-mt-sm q-mb-none" data-testid="conditional-note">
      {{ $t('projects.condNote') }}
    </p>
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
    const counted = computed(() => view.value.groups.reduce((n, g) => n + g.items.length, 0));
    // Open on the pair with the most interruptions followed by a resumption.
    function bestPair() {
      const time = (key: string) =>
        view.value.rows.reduce((sum, o) => sum + (o.metrics[key]?.onDuration ?? 0), 0);
      const codes = options.value
        .map((o) => o.value)
        .sort((a, b) => time(b) - time(a))
        .slice(0, 8);
      let best: { cutBy: string; tracked: string } | null = null,
        most = 0;
      for (const cut of codes)
        for (const follow of codes) {
          if (cut === follow) continue;
          const found = projectInterruptions(view.value, props.cat.key, cut, [follow]).details.reduce(
            (n, d) => n + d.cuts.filter((c) => c.back !== null).length,
            0
          );
          if (found > most) {
            most = found;
            best = { cutBy: cut, tracked: follow };
          }
        }
      return best;
    }
    const start = props.tab === 'cuts' ? bestPair() : null;
    const cutBy = ref(start?.cutBy ?? options.value[0].value),
      after = ref(cutBy.value),
      tracked = ref<string[]>(start ? [start.tracked] : []);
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
    // On refresh, the target can stay unchanged while the other category
    // disappears or becomes available for the first time.
    const condition = ref<string>();
    watch(
      conditions,
      (list) => {
        if (!list.some((item) => item.value === condition.value)) condition.value = list[0]?.value;
      },
      { immediate: true }
    );
    const conditional = computed(() =>
      condition.value ? projectConditional(view.value, props.cat.key, condition.value) : []
    );
    const format = useProjectFormat();
    // Observables that some of the protocols of this category do not have.
    const partial = computed(() => {
      const some = props.cat.codes.filter((c) => c.ids.length < props.cat.ids.length);
      return some.length ? format.quotedList(some.map((c) => c.name)) : '';
    });
    return {
      ...format,
      counted,
      partial,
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
