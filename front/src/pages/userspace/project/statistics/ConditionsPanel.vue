<template>
  <stat-card :title="$t('projects.condStep')">
    <p class="note">{{ $t('projects.condStates') }}</p>
    <p v-if="!options.length" class="q-mb-none">{{ $t('projects.condNone') }}</p>
    <template v-else>
      <div v-if="conditions.length > 1" class="condition__join">
        <span>{{ $t('statisticsUi.conditionOperatorLabel') }}</span>
        <graph-segmented
          v-model="operator"
          small
          density="medium"
          :options="operators"
          :aria-label="$t('statisticsUi.conditionOperatorLabel')"
        />
      </div>
      <div v-for="(c, i) in conditions" :key="c.id" class="condition" data-testid="condition">
        <q-select
          :model-value="c.code || undefined"
          outlined
          dense
          emit-value
          map-options
          class="condition__what"
          :options="optionsOf(c)"
          :label="$t('projects.condition')"
          @update:model-value="c.code = $event"
        />
        <span>{{ $t('statisticsUi.conditionIs') }}</span>
        <graph-segmented
          :model-value="c.on ? 'on' : 'off'"
          small
          density="medium"
          :options="states"
          :aria-label="label(c.code) ?? $t('projects.condition')"
          @update:model-value="c.on = $event === 'on'"
        />
        <q-btn
          v-if="conditions.length > 1 || c.code"
          flat
          round
          dense
          icon="mdi-close"
          :aria-label="$t('projects.condRemove')"
          @click="remove(i)"
          ><q-tooltip>{{ $t('projects.condRemove') }}</q-tooltip></q-btn
        >
      </div>
      <q-btn
        v-if="conditions.length < Math.min(MAX, options.length)"
        flat
        dense
        no-caps
        color="accent"
        icon="mdi-plus"
        :label="$t('statisticsUi.addCondition')"
        @click="add"
      />
    </template>
  </stat-card>
  <p v-if="options.length && !result">{{ $t('projects.chooseCondition') }}</p>
  <p v-else-if="result && !result.n" role="status" data-testid="cond-never">{{ $t('projects.condNever') }}</p>
  <template v-else-if="result">
    <stat-card>
      <h3 class="chart-title">{{ $t('projects.condTime') }}</h3>
      <p class="note" data-testid="cond-scope">
        {{ $t('projects.condScope', { n: result.n, total: counted }, result.n) }}
      </p>
      <group-bars
        bare
        fraction="projects.fractionCond"
        :rows="[{ code: '', groups: result.spanShares, beside: result.spans }]"
        :format="pct"
        unit="percent"
        :beside="time"
        :beside-title="$t('projects.meanTime')"
        data-testid="cond-time"
      />
    </stat-card>
    <stat-card v-if="shares.length" :title="cat.name">
      <h3 class="chart-title">{{ $t('projects.timeInWhile') }}</h3>
      <group-bars
        fraction="projects.fractionCond"
        :rows="shares"
        :format="pct"
        unit="percent"
        :beside="time"
        :beside-title="$t('projects.meanTime')"
        data-testid="cond-shares"
      />
      <p class="note q-mt-sm q-mb-none" data-testid="conditional-note">{{ $t('projects.condNote') }}</p>
    </stat-card>
    <stat-card v-if="rates.length" :title="shares.length ? undefined : cat.name">
      <h3 class="chart-title">{{ $t('projects.condCounts') }}</h3>
      <group-bars
        fraction="projects.fractionCond"
        :rows="rates"
        :format="dec"
        :beside="times"
        :beside-title="$t('projects.timesMean')"
        data-testid="cond-counts"
      />
    </stat-card>
    <p v-else>{{ $t('projects.noData') }}</p>
  </template>
</template>
<script lang="ts">
import { computed, defineComponent, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectConditions, type ProjectCategory, type ProjectCondition } from '@actograph/core';
import { view } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import GraphSegmented from 'src/components/graph-tools/GraphSegmented.vue';
import GroupBars from '../GroupBars.vue';
import StatCard from './StatCard.vue';
type Asked = ProjectCondition & { id: number };
const MAX = 20;
/** The conditional statistics of a chronicle, for all the chronicles of the project. */
export default defineComponent({
  components: { GraphSegmented, GroupBars, StatCard },
  props: { cat: { type: Object as PropType<ProjectCategory>, required: true } },
  setup(props) {
    const { t } = useI18n(),
      format = useProjectFormat();
    let last = 0;
    // An empty line: neither the observable nor the answer is chosen for the user.
    const blank = (): Asked => ({ id: ++last, code: '', on: true });
    const conditions = ref<Asked[]>([blank()]);
    const operator = ref<'and' | 'or'>('and');
    const options = computed(() =>
      view.value.protocol.categories
        .filter(
          (c) =>
            c.key !== props.cat.key &&
            c.kind === 'continuous' &&
            c.ids.some((id) => props.cat.ids.includes(id))
        )
        .flatMap((c) => c.codes.map((n) => ({ value: n.key, label: c.name + ' · ' + n.name })))
    );
    // Another category to study, or another protocol: what still makes sense is kept.
    watch(options, (list) => {
      const known = new Set(list.map((o) => o.value));
      const kept = conditions.value.filter((c) => !c.code || known.has(c.code));
      if (kept.length < conditions.value.length) conditions.value = kept.length ? kept : [blank()];
    });
    const asked = computed(() => conditions.value.filter((c) => c.code));
    const result = computed(() =>
      asked.value.length && asked.value.every((c) => options.value.some((o) => o.value === c.code))
        ? projectConditions(view.value, props.cat.key, asked.value, operator.value)
        : null
    );
    const choice = (id: string, label: string) => ({ id, icon: '', label, testid: 'condition-' + id });
    return {
      ...format,
      MAX,
      conditions,
      operator,
      options,
      optionsOf: (c: Asked) =>
        options.value.filter((o) => o.value === c.code || !asked.value.some((x) => x.code === o.value)),
      operators: computed(() => [
        choice('and', t('statisticsUi.operatorAnd')),
        choice('or', t('statisticsUi.operatorOr')),
      ]),
      states: computed(() => [
        choice('on', t('statisticsUi.stateOn')),
        choice('off', t('statisticsUi.stateOff')),
      ]),
      add: () => conditions.value.push(blank()),
      remove(i: number) {
        conditions.value.splice(i, 1);
        if (!conditions.value.length) conditions.value.push(blank());
      },
      result,
      counted: computed(() => view.value.groups.reduce((n, g) => n + g.items.length, 0)),
      times: (n: number) => t('projects.timesValue', { n: format.dec(n) }),
      shares: computed(() =>
        (result.value?.lines ?? [])
          .filter((l) => l.shares.length)
          .map((l) => ({ code: l.code, groups: l.shares, beside: l.durations }))
      ),
      rates: computed(() =>
        (result.value?.lines ?? []).map((l) => ({ code: l.code, groups: l.rates, beside: l.counts }))
      ),
    };
  },
});
</script>
<style lang="scss" scoped>
.condition,
.condition__join {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  margin-bottom: 10px;
}
.condition__what {
  flex: 1 1 260px;
  max-width: 480px;
}
</style>
