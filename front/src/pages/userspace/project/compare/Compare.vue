<template>
  <DPage class="compare">
    <template #header><project-header /></template>
    <project-empty
      v-if="!view.rows.length"
      :icon="kind === 'none' ? 'mdi-chart-timeline' : 'mdi-compare-horizontal'"
    />
    <div
      v-else
      ref="page"
      class="compare__body"
      :class="
        inline
          ? 'compare__body--inline'
          : kind !== 'none' && 'compare__body--beside'
      "
    >
      <q-resize-observer @resize="width = $event.width" />
      <aside class="answer" :class="{ 'answer--none': kind === 'none' }">
        <div class="answer__title">
          <h2>{{ title }}</h2>
          <span v-if="kind === 'none'" class="answer__sum">{{
            $t(
              'compare.sumUp',
              { d: fd(total, false), n: counted.length },
              counted.length
            )
          }}</span>
          <q-btn
            flat
            dense
            no-caps
            icon="mdi-compare-horizontal"
            :label="
              $t(
                kind === 'none'
                  ? 'compare.compareGroups'
                  : 'compare.changeQuestion'
              )
            "
            @click="editor = { mode: 'compare', id: project.id }"
          />
        </div>
        <project-questions :key="project.id" :name-of="nameOf" />
        <template v-if="kind === 'duo'">
          <observer-agreement
            :pairs="pairs"
            :category="category"
            :tolerance="TOLERANCE"
            :writer="writer"
            :name-of="nameOf"
            @pick="category = $event"
            @see="graphs?.goTo($event)"
          />
          <q-btn
            v-if="category"
            v-bind="focusButton"
            class="answer__focus bg-accent-strong text-white"
            :label="focus ? $t('compare.wholeGraphs') : $t('compare.showDiff')"
            @click="setFocus(!focus)"
          />
          <details class="answer__note">
            <summary>{{ $t('compare.agreeWhyTitle') }}</summary>
            <p>{{ $t('compare.agreeWhy') }}</p>
          </details>
        </template>
        <template v-else-if="kind !== 'none'">
          <div
            v-if="view.groups.length < 2"
            class="answer__missing"
            role="status"
          >
            <p>{{ $t('compare.missing') }}</p>
            <q-btn
              unelevated
              no-caps
              class="bg-accent-strong text-white"
              :label="$t('compare.toGroups')"
              @click="p.goTo('groups')"
            />
          </div>
          <p
            v-else-if="!gaps.some((g) => g.sides.length > 1)"
            class="answer__missing"
          >
            {{ $t('compare.noCommon') }}
          </p>
          <observable-picker
            v-if="gaps.length"
            :gaps="gaps"
            :chosen="gap?.code"
            :waiting="waiting"
            :writer="writer"
            :color-of="colorOf"
            :narrow="inline"
            @pick="code = $event"
          />
          <comparison-figures
            v-if="gap"
            :gap="gap"
            :kind="kind"
            :writer="writer"
            :color="colorOf(gap.code)"
            :name-of="nameOf"
            :beside="!inline"
            @see="graphs?.goTo($event)"
          >
            <q-btn
              v-bind="focusButton"
              class="bg-accent-strong text-white"
              :label="
                focus
                  ? $t('compare.wholeGraphs')
                  : $t('compare.showMoments', { code: label(gap.code) })
              "
              @click="setFocus(!focus)"
            />
          </comparison-figures>
        </template>
        <p v-for="text in excluded" :key="text" class="answer__note">
          {{ text }}
        </p>
      </aside>
      <project-graphs
        ref="graphs"
        class="compare__graphs"
        :outer="inline ? page : undefined"
        :only="focus ? shown : ''"
        :value-of="valueOf"
        :range-of="gap && rangeOf"
        :marks="focus ? marks : undefined"
      >
        <template #bar>
          <graph-segmented
            v-if="shown"
            density="medium"
            :model-value="focus ? 'only' : 'all'"
            :options="[
              {
                id: 'all',
                icon: 'mdi-chart-timeline',
                label: $t(inline ? 'compare.optAllShort' : 'compare.optAll'),
                testid: 'graphs-all',
              },
              {
                id: 'only',
                icon: 'mdi-magnify',
                label: inline
                  ? label(shown) ?? shown
                  : $t('compare.optOnly', { name: label(shown) }),
                testid: 'graphs-only',
              },
            ]"
            @update:model-value="focus = $event === 'only'"
          />
        </template>
      </project-graphs>
    </div>
  </DPage>
</template>
<script lang="ts">
import { computed, defineComponent, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Screen } from 'quasar';
import {
  projectAgreement,
  projectGaps,
  projectKind,
  shortProjectNames,
  type ProjectRow,
} from '@actograph/core';
import GraphSegmented from 'src/components/graph-tools/GraphSegmented.vue';
import { editor, useProjects } from 'src/composables/use-projects';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { project, view } from 'src/composables/use-projects/data';
import ProjectEmpty from '../ProjectEmpty.vue';
import ProjectHeader from '../ProjectHeader.vue';
import { chronicleDisplay } from '../graph/chronicle';
import type { Marks } from '../graph/layout';
import ComparisonFigures from './ComparisonFigures.vue';
import ObservablePicker from './ObservablePicker.vue';
import ObserverAgreement from './ObserverAgreement.vue';
import ProjectGraphs from './ProjectGraphs.vue';
import ProjectQuestions from './ProjectQuestions.vue';
import { comparisonWriter } from './sentence';

/** Room for the answer beside the graphs. */
const BESIDE = 820;
/** Seconds one observer may be late without it being a difference. */
const TOLERANCE = 2;
/** What the user was looking at in each project, until the application is closed. */
const looked = new Map<number, { code: string; category: string }>();

export default defineComponent({
  name: 'ProjectComparePage',
  components: {
    ProjectHeader,
    ProjectEmpty,
    GraphSegmented,
    ProjectQuestions,
    ObserverAgreement,
    ObservablePicker,
    ComparisonFigures,
    ProjectGraphs,
  },
  setup() {
    const { t, locale } = useI18n(),
      p = useProjects(),
      format = useProjectFormat();
    const page = ref<HTMLElement>(),
      graphs = ref<InstanceType<typeof ProjectGraphs>>();
    const width = ref(Screen.width);
    const inline = computed(() => width.value < BESIDE);
    const kind = computed(() => projectKind(project.value));
    const writer = computed(() =>
      comparisonWriter(
        (key, params, plural) => t(key, params, plural),
        locale.value
      )
    );
    const title = computed(() => {
      const { groups } = view.value;
      if (kind.value === 'none') return t('compare.titleNone');
      if (kind.value === 'duo') return t('compare.titleDuo');
      if (groups.length > 3)
        return t('compare.titleMany', { n: groups.length });
      const { criteria, groupBy } = project.value;
      const names =
        groups.length > 1
          ? groups.map((g) => g.name)
          : criteria.find((c) => c.id === groupBy)?.values.map((v) => v.name);
      return t('compare.title', {
        list: format.quotedList(names?.map((n) => n ?? '') ?? []),
      });
    });
    const short = computed(() =>
      shortProjectNames(view.value.rows.map((r) => r.source.name))
    );
    const nameOf = (id: number, group = '') =>
      short.value(format.name(id) ?? '', group);

    // What the user looks at is kept from one page to the other, not in the project.
    const code = ref(''),
      category = ref(''),
      focus = ref(false);
    watch(
      () => project.value.id,
      (id) => {
        ({ code: code.value, category: category.value } = looked.get(id) ?? {
          code: '',
          category: '',
        });
        focus.value = false;
      },
      { immediate: true }
    );
    watch([code, category], () =>
      looked.set(project.value.id, {
        code: code.value,
        category: category.value,
      })
    );

    const pending = computed(
      () => new Set(view.value.protocol.pending.map((n) => n.key))
    );
    const all = computed(() => projectGaps(view.value));
    const gaps = computed(() =>
      all.value.filter((g) => g.sides.length && !pending.value.has(g.code))
    );
    const grouped = computed(
      () => kind.value !== 'duo' && kind.value !== 'none'
    );
    const gap = computed(() =>
      grouped.value ? gaps.value.find((g) => g.code === code.value) : undefined
    );
    /** Category the graphs can show alone. */
    const shown = computed(() =>
      kind.value === 'duo' ? category.value : gap.value?.category ?? ''
    );
    watch(shown, (key) => {
      if (!key) focus.value = false;
    });
    // As on the graphs beside. The first one when the chronicles differ.
    const colors = computed(() =>
      chronicleDisplay(view.value, project.value.display).colors(
        view.value.rows
      )
    );
    const colorOf = (key: string) =>
      colors.value.get(key)?.[0] ?? format.color(key);

    const pairs = computed(() =>
      view.value.rows.flatMap((second) => {
        const first = view.value.rows.find(
          (r) => r.observationId === second.secondOf
        );
        return first && second.status === 'second' ? [{ first, second }] : [];
      })
    );
    /** Periods the two observers recorded differently, on the time of each chronicle. */
    const differences = computed(() => {
      const result = new Map<number, Marks['spans']>();
      if (kind.value !== 'duo' || !focus.value || !category.value)
        return result;
      for (const { first, second } of pairs.value) {
        const diff =
          projectAgreement(
            view.value,
            category.value,
            second.observationId,
            TOLERANCE
          )?.diff ?? [];
        const on = (delay: number) =>
          diff.map((d) => ({
            start: d.start * 1000 - delay,
            end: d.end * 1000 - delay,
          }));
        // A reference can have several other observers.
        result.set(first.observationId, [
          ...(result.get(first.observationId) ?? []),
          ...on(0),
        ]);
        result.set(second.observationId, on(second.shift));
      }
      for (const spans of result.values())
        spans.sort((a, b) => a.start - b.start);
      return result;
    });
    const marks = (row: ProjectRow): Marks | undefined => {
      if (kind.value === 'duo') {
        // Without a second observer, nothing to point out.
        const spans = differences.value.get(row.observationId) ?? [];
        return { category: category.value, color: '#ea580c', spans };
      }
      const g = gap.value;
      return (
        g && {
          category: g.category,
          color: colorOf(g.code) ?? '#ea580c',
          spans: (row.segments[g.category] ?? []).filter(
            (s) => s.code === g.code
          ),
        }
      );
    };
    const valueOf = (row: ProjectRow) => {
      if (kind.value === 'duo')
        return pairs.value.some((p) => p.first === row || p.second === row)
          ? ''
          : t('compare.oneObserver');
      const g = gap.value,
        metric = g && row.metrics[g.code];
      if (!g || !metric || row.secondOf || !row.duration) return '';
      const value = g.discrete ? metric.perHour ?? 0 : metric.onPercentage;
      return (
        format.label(g.code) + ' · ' + writer.value.valueOf(value, g.discrete)
      );
    };
    const rangeOf = (group: string | null) => {
      const side = gap.value?.sides.find((s) => s.key === group);
      return side && gap.value
        ? writer.value.spanOf(side, gap.value.discrete)
        : '';
    };
    const counted = computed(() =>
      view.value.rows.filter((r) => r.status === 'ready')
    );
    return {
      ...format,
      p,
      editor,
      view,
      project,
      page,
      graphs,
      width,
      inline,
      kind,
      writer,
      title,
      nameOf,
      TOLERANCE,
      code,
      category,
      focus,
      gaps,
      gap,
      shown,
      waiting: computed(() =>
        all.value
          .filter((g) => pending.value.has(g.code))
          .map((g) => format.label(g.code) ?? '')
      ),
      colorOf,
      pairs,
      marks,
      valueOf,
      rangeOf,
      counted,
      total: computed(() => counted.value.reduce((n, r) => n + r.duration, 0)),
      /** Chronicles that could not be used, and why. */
      excluded: computed(() =>
        (['unfinished', 'empty', 'parcours'] as const).flatMap((status) => {
          const ids = view.value.rows
            .filter((r) => r.status === status)
            .map((r) => r.observationId);
          return ids.length
            ? [
                t(
                  'projects.cause_' + status,
                  { names: format.nameList(ids) },
                  ids.length
                ),
              ]
            : [];
        })
      ),
      focusButton: computed(() => ({
        unelevated: true,
        noCaps: true,
        icon: focus.value ? 'mdi-chart-timeline' : 'mdi-magnify',
      })),
      async setFocus(on: boolean) {
        focus.value = on;
        await nextTick();
        if (on) void graphs.value?.goTo();
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.compare :deep(.page-content) {
  height: 100%;
  min-height: 0;
  min-width: 0;
}
.compare__body {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  color: var(--text-strong);
}
.compare__body--beside {
  flex-direction: row;
  .answer {
    width: clamp(380px, 36%, 470px);
    overflow: hidden auto;
    border-right: 1px solid var(--line);
  }
}
.compare__graphs {
  flex: 1 1 0;
}
// A narrow screen: the answer, then the graphs, in one scroll.
.compare__body--inline {
  overflow: hidden auto;
  .compare__graphs {
    flex: none;
    border-top: 1px solid var(--line);
  }
}
.answer {
  flex: none;
  padding: 14px 16px 20px;
  details p {
    margin: 0;
  }
  summary {
    min-height: 32px;
    line-height: 32px;
    cursor: pointer;
  }
}
.answer__title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 12px;
  margin-bottom: 12px;
  h2 {
    margin: 0;
    font-size: 1.1875rem;
    font-weight: 700;
    line-height: 1.3;
    letter-spacing: normal;
    overflow-wrap: anywhere;
  }
  .q-btn {
    min-height: 40px;
    margin-left: -4px;
    color: var(--accent-text);
  }
}
.answer__note {
  margin: 12px 0 0;
  font-size: 0.8125rem;
  color: var(--text-muted);
  summary {
    display: list-item;
    list-style: disclosure-closed inside;
    cursor: pointer;
  }
  &[open] > summary {
    list-style-type: disclosure-open;
  }
}
// The graphs are the page: what is above them stays on one line when it can.
.answer--none {
  padding-top: 4px;
  padding-bottom: 4px;
  .answer__title {
    margin-bottom: 0;
    .q-btn {
      margin-left: auto;
    }
  }
  .answer__note {
    margin: 4px 0;
  }
  :deep(.questions) {
    margin: 4px 0;
  }
}
.compare__body--inline .answer--none .answer__title .q-btn {
  margin-left: -4px;
}
.answer__sum {
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.answer__focus {
  min-height: 40px;
  margin-top: 6px;
}
.answer__missing {
  margin: 0 0 16px;
  font-size: 0.9375rem;
  p {
    margin: 0 0 10px;
  }
  .q-btn {
    min-height: 40px;
  }
}
</style>
