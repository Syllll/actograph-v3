<template>
  <stat-card>
    <q-select
      v-model="from"
      outlined
      dense
      multiple
      use-chips
      emit-value
      map-options
      class="field"
      :options="options"
      :label="$t('projects.tracked')"
      :hint="$t('projects.initialHint')"
      data-testid="initial-state"
    />
    <p v-if="!from.length" class="q-mt-md q-mb-none">{{ $t('projects.chooseAfter') }}</p>
    <template v-else>
      <h3 class="chart-title q-pt-lg">{{ $t('projects.nextStates') }}</h3>
      <group-bars
        v-if="next.length"
        :rows="next"
        :format="pct"
        unit="percent"
        :beside="times"
        :beside-title="$t('projects.timesMean')"
        data-testid="next-states"
      />
      <p v-else class="q-mb-none">{{ $t('projects.noData') }}</p>
    </template>
  </stat-card>
  <stat-card v-if="from.length" :title="$t('projects.oneTransition')">
    <div class="fields">
      <q-select
        v-model="to"
        outlined
        dense
        emit-value
        map-options
        class="field"
        :options="others"
        :label="$t('projects.nextState')"
        data-testid="next-state"
      />
      <q-select
        v-model="within"
        outlined
        dense
        emit-value
        map-options
        class="field field--short"
        :options="delays"
        :label="$t('projects.delay')"
        data-testid="return-delay"
      />
    </div>
    <p v-if="!cuts" class="q-mt-md q-mb-none">{{ $t('projects.chooseCuts') }}</p>
    <template v-else>
      <h3 class="text-subtitle1 text-weight-medium q-mt-md q-mb-none" data-testid="transition-title">
        {{ $t('projects.fromTo', { from: names(from), to: quoted(label(to) ?? '') }) }}
      </h3>
      <p class="note" data-testid="cuts-scope">
        {{ $t('projects.scope', { n: cuts.details.length, total: counted }, cuts.details.length) }}
      </p>
      <template v-if="cuts.details.length">
        <div v-for="key in keys" :key="key" class="q-mt-md">
          <h4 class="chart-title">{{ $t('projects.' + key) }}</h4>
          <p class="note">{{ $t('projects.' + key + 'Hint') }}</p>
          <group-bars
            bare
            :rows="[{ code: key === 'longest' ? from[0] : to, groups: cuts[key] }]"
            :format="key === 'rate' ? dec : time"
            :unit="key === 'rate' ? 'number' : 'time'"
            :no-legend="key !== 'rate'"
          />
          <p v-if="key === 'back' && cuts.lost" class="note" data-testid="lost">
            {{ $t(within === Infinity ? 'projects.lostEver' : 'projects.lost', { count: cuts.lost, delay: delayName }) }}
          </p>
        </div>
      </template>
    </template>
  </stat-card>
</template>
<script lang="ts">
import { computed, defineComponent, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectAfter, projectInterruptions, projectMean, type ProjectCategory } from '@actograph/core';
import { view } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import GroupBars from '../GroupBars.vue';
import StatCard from './StatCard.vue';
const MINUTE = 60000;
export default defineComponent({
  components: { GroupBars, StatCard },
  props: { cat: { type: Object as PropType<ProjectCategory>, required: true } },
  setup(props) {
    const { t } = useI18n(),
      format = useProjectFormat();
    const options = computed(() => props.cat.codes.map((c) => ({ value: c.key, label: c.name })));
    const from = ref<string[]>([]),
      to = ref(''),
      within = ref(5 * MINUTE);
    const others = computed(() => options.value.filter((o) => !from.value.includes(o.value)));
    // Nothing is chosen for the user, unless there is only one possible answer.
    watch(others, (list) => {
      if (list.some((o) => o.value === to.value)) return;
      to.value = from.value.length && list.length === 1 ? list[0].value : '';
    });
    const delays = computed(() => [
      ...[1, 2, 5, 10, 15, 30, 60].map((n) => ({ value: n * MINUTE, label: format.fd(n * MINUTE, false) })),
      { value: Infinity, label: t('projects.noDelay') },
    ]);
    const next = computed(() =>
      (from.value.length ? projectAfter(view.value, props.cat.key, from.value) : []).map((l) => ({
        code: l.code,
        groups: l.groups.map((g) => ({
          ...g,
          n: g.values.length,
          size: view.value.groups.find((x) => x.key === g.key)?.items.length ?? g.values.length,
          mean: g.mean === null ? null : g.mean * 100,
          values: g.values.map((v) => ({ ...v, value: v.value === null ? null : v.value * 100 })),
        })),
        beside: l.groups.map((g) => ({
          key: g.key,
          n: g.values.length,
          size: g.values.length,
          mean: projectMean(g.values.map((v) => v.hits)),
          values: g.values.map((v) => ({ observationId: v.observationId, value: v.hits })),
        })),
      }))
    );
    const cuts = computed(() =>
      from.value.length && to.value
        ? projectInterruptions(view.value, props.cat.key, to.value, from.value, within.value)
        : null
    );
    return {
      ...format,
      options,
      from,
      to,
      within,
      others,
      delays,
      delayName: computed(() => delays.value.find((d) => d.value === within.value)?.label),
      names: (keys: string[]) => format.quotedList(keys.flatMap((k) => format.label(k) ?? []), keys.length),
      times: (n: number) => t('projects.timesValue', { n: format.dec(n) }),
      next,
      cuts,
      counted: computed(() => view.value.groups.reduce((n, g) => n + g.items.length, 0)),
      keys: ['rate', 'back', 'longest'] as const,
    };
  },
});
</script>
