<template>
  <p class="note">{{ $t('projects.agreeIntro') }}</p>
  <stat-card :title="$t('projects.pair')">
    <div v-if="other" class="codings">
      <q-input
        :model-value="name(other.secondOf!)"
        dense
        outlined
        readonly
        :label="$t('projects.reference')"
      />
      <q-select
        v-model="second"
        dense
        outlined
        map-options
        emit-value
        :label="$t('projects.other')"
        :options="options"
      />
      <q-select v-model="tolerance" dense outlined :label="$t('projects.tolerance')" :options="seconds" />
    </div>
    <p v-else>{{ $t(together ? 'projects.noSecondNone' : 'projects.noSecond') }}</p>
  </stat-card>
  <stat-card v-if="result?.n">
    <div class="row q-gutter-x-lg q-mb-md">
      <div>
        <div class="big">{{ result.po === null ? UNDEFINED_VALUE : pct(result.po * 100) }}</div>
        {{ $t('projects.sameTime') }}
      </div>
      <div>
        <div class="big">{{ dec(result.k, 2) }}</div>
        {{ $t('projects.kappa') }}
      </div>
    </div>
    <ul class="agree-facts" data-testid="agreement-facts">
      <li>{{ $t('projects.toleranceShown', { seconds: tolerance }) }}</li>
      <li>{{ $t(result.alignment === 'clock' ? 'projects.alignClock' : 'projects.alignElapsed') }}</li>
      <li>
        {{
          $t('projects.coverage', { coded: fd(result.codedByBothMs), observed: fd(result.observedMs) })
        }}
      </li>
      <li v-if="onlyOne">{{ $t('projects.onlyOne', { names: onlyOne }) }}</li>
    </ul>
    <div class="agree">
      <template v-for="band in bands" :key="band.label">
        <span class="agree__name" :title="band.label">{{ band.label }}</span>
        <svg class="agree__band" viewBox="0 0 1000 20" preserveAspectRatio="none" aria-hidden="true">
          <rect width="1000" height="20" fill="var(--tint)" />
          <rect
            v-for="(s, i) in band.segs"
            :key="i"
            :x="s.start * scale"
            :width="Math.max(1, (s.end - s.start) * scale)"
            height="20"
            :fill="'code' in s ? color(s.code) : 'var(--accent-strong)'"
          />
        </svg>
      </template>
    </div>
    <div class="text-subtitle2 q-mt-md">{{ $t('projects.differences') }}</div>
    <q-markup-table flat bordered dense class="agree-table">
      <thead>
        <tr>
          <th
            v-for="k in ['reference', 'other', 'diffDuration', 'diffTimes']"
            :key="k"
            :class="k === 'diffDuration' || k === 'diffTimes' ? 'text-right' : 'text-left'"
          >
            {{ $t('projects.' + k) }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="d in result.top" :key="d.a + d.b">
          <td>{{ label(d.a) }}</td>
          <td>{{ label(d.b) }}</td>
          <td class="text-right">{{ fd(d.duration * 1000) }}</td>
          <td class="text-right">{{ dec(d.count) }}</td>
        </tr>
      </tbody>
    </q-markup-table>
    <p class="note q-mt-md q-mb-none">{{ $t('projects.threshold') }}</p>
  </stat-card>
  <p v-else-if="other">{{ $t('projects.noData') }}</p>
</template>
<script lang="ts">
import { computed, defineComponent, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectAgreement, projectKind } from '@actograph/core';
import { project, view } from 'src/composables/use-projects/data';
import { useProjectFormat, UNDEFINED_VALUE } from 'src/composables/use-projects/format';
import StatCard from './StatCard.vue';
export default defineComponent({
  components: { StatCard },
  props: { category: { type: String, required: true } },
  setup(props) {
    const { t } = useI18n(),
      format = useProjectFormat(),
      { name, quotedList } = format,
      second = ref<number>(),
      tolerance = ref(2);
    const rows = computed(() => view.value.rows.filter((o) => o.status === 'second'));
    const options = computed(() =>
      rows.value.map((o) => ({
        value: o.observationId,
        label:
          new Set(rows.value.map((x) => x.secondOf)).size > 1
            ? t('projects.withReference', { name: o.source.name, reference: name(o.secondOf ?? 0) })
            : o.source.name,
      }))
    );
    const other = computed(() => rows.value.find((o) => o.observationId === second.value) ?? rows.value[0]);
    const result = computed(
      () =>
        other.value &&
        projectAgreement(view.value, props.category, other.value.observationId, tolerance.value)
    );
    const bands = computed(() =>
      result.value
        ? [
            { label: t('projects.reference'), segs: result.value.reference },
            { label: other.value.source.name, segs: result.value.second },
            { label: t('projects.diffBand'), segs: result.value.diff },
          ]
        : []
    );
    const scale = computed(
      () => 1000 / bands.value.reduce((n, b) => Math.max(n, b.segs[b.segs.length - 1]?.end ?? 0), 1)
    );
    return {
      together: computed(() => projectKind(project.value) === 'none'),
      ...format,
      onlyOne: computed(() =>
        result.value?.onlyOne.length ? quotedList(result.value.onlyOne.map((x) => x.name)) : ''
      ),
      options,
      other,
      result,
      bands,
      scale,
      tolerance,
      seconds: [0, 1, 2, 3, 5, 10],
      UNDEFINED_VALUE,
      second: computed({ get: () => other.value?.observationId, set: (v) => (second.value = v) }),
    };
  },
});
</script>
