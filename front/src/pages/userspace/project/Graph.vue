<template>
  <DPage class="project-graph">
    <template #header><project-header /></template>
    <project-empty v-if="!view.rows.length" icon="mdi-chart-line" />
    <WorkspacePanels
      v-else
      first-icon="mdi-chart-line"
      :first-label="$t('projects.graph')"
      second-icon="mdi-tune"
      :second-label="$t('projects.settings')"
    >
      <div class="fit">
        <q-splitter
          :model-value="split"
          reverse
          unit="px"
          class="fit workspace-split"
          :limits="[0, 480]"
          @update:model-value="snap"
        >
          <template #before>
            <div class="fit column no-wrap graph-shell">
              <div class="graph-header graph-bar row items-center no-wrap">
                <q-resize-observer @resize="onResize" />
                <graph-segmented
                  :model-value="display.base"
                  :density="density === 'large' ? 'large' : 'medium'"
                  :options="bases"
                  :aria-label="$t('projects.scale')"
                  @update:model-value="update({ base: $event })"
                />
                <q-space />
                <div v-if="density !== 'small'" class="row items-center no-wrap">
                  <q-btn
                    v-for="z in zooms"
                    :key="z.icon"
                    flat
                    dense
                    class="graph-bar-btn"
                    :icon="z.icon"
                    :aria-label="$t('projects.' + z.label)"
                    :disable="z.factor !== 1 / 1.5 && !zoomed"
                    @click="zoom(z.factor)"
                    ><q-tooltip>{{ $t('projects.' + z.label) }}</q-tooltip></q-btn
                  >
                </div>
                <q-btn
                  flat
                  dense
                  no-caps
                  no-wrap
                  class="graph-bar-btn"
                  icon="mdi-tune"
                  :label="density === 'small' ? undefined : $t('projects.display')"
                  :aria-label="$t('projects.display')"
                >
                  <q-menu
                    ><div class="q-pa-md" style="width: min(280px, 92vw)">
                      <template v-if="density === 'small'">
                        <div class="q-mb-xs">{{ $t('projects.zoom') }}</div>
                        <div class="row items-center no-wrap q-mb-md">
                          <q-btn
                            v-for="z in zooms"
                            :key="z.icon"
                            flat
                            dense
                            class="graph-bar-btn"
                            :icon="z.icon"
                            :aria-label="$t('projects.' + z.label)"
                            :disable="z.factor !== 1 / 1.5 && !zoomed"
                            @click="zoom(z.factor)"
                          />
                        </div>
                      </template>
                      <compare-by />
                      <div class="q-mt-md">
                        {{ $t('projects.height') }} ·
                        {{ height ? height + ' px' : $t('projects.asOriginal') }}
                      </div>
                      <q-slider
                        :model-value="height ?? DEFAULT_GRAPH_FRIEZE_HEIGHT"
                        :min="MIN_GRAPH_FRIEZE_HEIGHT"
                        :max="MAX_GRAPH_FRIEZE_HEIGHT"
                        :aria-label="$t('projects.height')"
                        @update:model-value="height = $event ?? undefined"
                        @change="update({ friezeHeight: $event })"
                      />
                      <q-btn
                        v-if="ownDisplay"
                        flat
                        dense
                        no-caps
                        icon="mdi-restore"
                        :label="$t('projects.restoreDisplay')"
                        @click="restore"
                      /></div
                  ></q-menu>
                </q-btn>
                <q-btn
                  flat
                  dense
                  no-caps
                  no-wrap
                  class="graph-bar-btn"
                  icon="mdi-download"
                  :disable="!rows.length || exporting"
                  :label="density === 'small' ? undefined : $t('projects.exportData')"
                  :aria-label="$t('projects.exportData')"
                >
                  <q-menu
                    ><q-list
                      ><q-item v-for="f in formats" :key="f" clickable v-close-popup @click="download(f)"
                        ><q-item-section>{{ f.toUpperCase() }}</q-item-section></q-item
                      ></q-list
                    ></q-menu
                  >
                </q-btn>
                <q-btn
                  v-if="!compact"
                  flat
                  dense
                  no-caps
                  no-wrap
                  class="graph-bar-btn"
                  icon="mdi-palette-outline"
                  :label="density === 'small' ? undefined : $t('projects.settings')"
                  :aria-label="$t('projects.settings')"
                  :aria-pressed="split > 0 ? 'true' : 'false'"
                  @click="split = split ? 0 : 280"
                />
              </div>
              <div v-if="hiddenRows" class="q-pa-xs text-caption" role="status">
                {{ $t('projects.hidden') }}
              </div>
              <div v-if="!rows.length" class="col flex flex-center text-center q-pa-md">
                {{ $t(hiddenRows ? 'projects.noData' : 'projects.emptyStats') }}
              </div>
              <div v-else-if="engineFailed" class="col flex flex-center text-center q-pa-md" role="alert">
                {{ $t('projects.notDrawn') }}
              </div>
              <div v-else class="project-canvas" :aria-busy="!engineReady">
                <q-resize-observer @resize="resize" />
                <div ref="scroller" class="project-canvas__scroll" @scroll.passive="seen">
                  <q-resize-observer @resize="seen" />
                  <svg
                    ref="svg"
                    :width="drawWidth"
                    :height="chart.height + (exporting ? AXIS_HEIGHT : 6)"
                    class="project-svg"
                    font-family="Arial"
                    font-size="12"
                    role="group"
                    :aria-label="$t('projects.graph')"
                  >
                    <rect width="100%" height="100%" fill="white" />
                    <line
                      v-for="tick in scale.ticks"
                      :key="tick.x"
                      :x1="tick.x"
                      :x2="tick.x"
                      y1="12"
                      :y2="chart.height"
                      stroke="#e4e6eb"
                    />
                    <g v-for="g in chart.blocks" :key="g.key ?? 0">
                      <g
                        class="chron-label"
                        role="button"
                        tabindex="0"
                        :aria-expanded="!closed.has(g.key)"
                        :aria-label="g.name ?? $t('projects.allChronicles')"
                        @click="toggle(g.key)"
                        @keydown.enter.prevent="toggle(g.key)"
                        @keydown.space.prevent="toggle(g.key)"
                      >
                        <rect x="0" :y="g.y" :width="drawWidth" height="26" fill="#f3f5f8" />
                        <text x="8" :y="g.y + 17" font-size="13" font-weight="bold">
                          {{ !exporting && closed.has(g.key) ? '▸' : '▾' }}
                          {{ g.name ?? $t('projects.allChronicles') }} ({{ g.count }})
                        </text>
                      </g>
                      <graph-row
                        v-for="r in g.rows"
                        :key="r.row.observationId"
                        :r="r"
                        :scale="scale"
                        :base="display.base"
                        :own="own"
                        :drawn="drawn.get(r.row.observationId)"
                        :visible="exporting || (r.y + r.height >= top - 120 && r.y < bottom + 120)"
                        @inspect="inspect"
                      />
                    </g>
                    <g v-if="exporting" :transform="'translate(0 ' + (chart.height + 4) + ')'">
                      <graph-axis :scale="scale" :width="drawWidth" :base="display.base" />
                    </g>
                  </svg>
                  <div class="project-canvas__fixed">
                    <svg
                      :width="drawWidth"
                      :height="AXIS_HEIGHT"
                      class="project-axis"
                      data-testid="project-axis"
                      aria-hidden="true"
                    >
                      <g transform="translate(0 4)">
                        <graph-axis :scale="scale" :width="drawWidth" :base="display.base" />
                      </g>
                    </svg>
                  </div>
                </div>
                <div v-if="below" class="below" :style="{ '--axis': AXIS_HEIGHT + 'px' }">
                  <button type="button" @click="down">
                    <q-icon name="mdi-chevron-down" />{{ $t('projects.below') }} ·
                    {{ $t('projects.count', below) }}
                  </button>
                </div>
                <StudentWatermark />
                <div v-if="compact || !split" class="legend" data-testid="project-legend">
                  <span v-for="c in legend" :key="c.key" class="legend__cat">
                    <b>{{ c.name }}</b>
                    <span v-for="n in c.codes" :key="n.key"
                      ><i
                        v-for="value in n.colors"
                        :key="value"
                        :class="{ dot: c.kind === 'discrete' }"
                        :style="{ background: value }"
                      />{{ n.name }}</span
                    >
                  </span>
                </div>
                <div v-if="picked && segment" class="seg-card" role="status">
                  <span class="seg-card__swatch" :style="{ background: own.color(picked.row, segment.code) }" />
                  <div class="col seg-card__text">
                    <div class="text-weight-medium">
                      {{
                        $t('projects.segmentTitle', {
                          code: label(segment.code),
                          duration: fd(counted),
                        })
                      }}
                      <span v-if="noted" class="text-weight-regular">{{
                        $t('projects.notedAs', { name: noted })
                      }}</span>
                    </div>
                    <div class="seg-card__sub">
                      {{ $t('projects.segmentWhere', { chronicle: picked.row.source.name, time: when }) }}
                    </div>
                  </div>
                  <div v-if="segments.length > 1" class="row items-center no-wrap seg-card__pager">
                    <q-btn
                      flat
                      round
                      dense
                      icon="mdi-chevron-left"
                      :aria-label="$t('projects.previousSegment')"
                      :disable="page <= 1"
                      @click="page--"
                    />
                    <span>{{ page }} / {{ segments.length }}</span>
                    <q-btn
                      flat
                      round
                      dense
                      icon="mdi-chevron-right"
                      :aria-label="$t('projects.nextSegment')"
                      :disable="page >= segments.length"
                      @click="page++"
                    />
                  </div>
                  <q-btn
                    unelevated
                    no-caps
                    dense
                    class="bg-accent-strong text-white q-px-md"
                    :label="$t('projects.open')"
                    :aria-label="$t('projects.open') + ' ' + picked.row.source.name"
                    @click="p.openChronicle(picked.row.observationId)"
                  />
                  <q-btn
                    flat
                    round
                    dense
                    icon="mdi-close"
                    :aria-label="$t('observationsList.close')"
                    @click="picked = null"
                  />
                </div>
                <div v-else-if="picked" class="seg-card" role="status">
                  <div class="col">{{ $t('projects.noData') }}</div>
                  <q-btn
                    flat
                    round
                    dense
                    icon="mdi-close"
                    :aria-label="$t('observationsList.close')"
                    @click="picked = null"
                  />
                </div>
              </div>
              <time-range-slider
                v-if="rows.length"
                :data-bounds="shift(all, 1)"
                :model-value="shift(range, 1)"
                mode="chronometer"
                @update:model-value="range = shift($event, -1)"
                @change="range = shift($event, -1)"
                @show-all="range = null"
              />
            </div>
          </template>
          <template #separator
            ><q-avatar
              color="accent"
              text-color="white"
              size="md"
              icon="mdi-arrow-left-right"
              style="cursor: col-resize"
          /></template>
          <template #after>
            <div class="settings column fit no-wrap">
              <div class="settings__header row items-center q-pa-sm">
                <div class="text-h6">{{ $t('projects.graph') }}</div>
              </div>
              <q-scroll-area class="col"
                ><div class="q-pa-sm">
                  <div v-for="cat in view.protocol.categories" :key="cat.key" class="q-mb-md">
                    <div class="settings__row settings__cat">
                      <q-checkbox
                        dense
                        :model-value="own.categoryVisible(cat.key)"
                        :aria-label="cat.name"
                        @update:model-value="setCat(cat.key, { visible: $event })"
                      />
                      <span class="text-weight-medium">{{ cat.name }}</span>
                      <q-select
                        v-if="cat.kind === 'continuous'"
                        :model-value="projectImposedMode(display.categories[cat.key]) ?? 'original'"
                        outlined
                        dense
                        emit-value
                        map-options
                        :options="modes"
                        :aria-label="$t('projects.display') + ' ' + cat.name"
                        @update:model-value="setMode(cat.key, $event)"
                      />
                      <span v-else>{{ $t('projects.discrete') }}</span>
                    </div>
                    <div class="settings__children">
                      <div v-for="n in cat.codes" :key="n.key" class="settings__row">
                        <span /><span>{{ n.name }}</span>
                        <input
                          type="color"
                          class="swatch"
                          :value="display.colors[n.key] ?? colors.get(n.key)?.[0] ?? n.color"
                          :aria-label="$t('projects.color', { name: n.name })"
                          @change="changeColor(n.key, $event)"
                        />
                      </div>
                    </div>
                  </div>
                  <p class="settings__note">{{ $t('projects.displayNote') }}</p>
                  <q-btn
                    v-if="ownDisplay"
                    flat
                    dense
                    no-caps
                    class="q-mt-sm"
                    icon="mdi-restore"
                    :label="$t('projects.restoreDisplay')"
                    @click="restore"
                  />
                </div></q-scroll-area
              >
            </div>
          </template>
        </q-splitter>
      </div>
    </WorkspacePanels>
  </DPage>
</template>
<script lang="ts">
import { computed, defineComponent, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Screen } from 'quasar';
import {
  DEFAULT_GRAPH_FRIEZE_HEIGHT,
  MAX_GRAPH_FRIEZE_HEIGHT,
  MIN_GRAPH_FRIEZE_HEIGHT,
  projectImposedMode,
  type ProjectDisplay,
  type ProjectRow,
} from '@actograph/core';
import WorkspacePanels from '../_components/WorkspacePanels.vue';
import TimeRangeSlider from '../analyse/_components/graph/TimeRangeSlider.vue';
import GraphSegmented from 'src/components/graph-tools/GraphSegmented.vue';
import StudentWatermark from '@components/student-watermark/Index.vue';
import { useBarDensity } from 'src/composables/graph-tools/use-bar-density';
import { compactWorkspace } from 'src/composables/use-drawer';
import { useProjects } from 'src/composables/use-projects';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { view, project } from 'src/composables/use-projects/data';
import CompareBy from './CompareBy.vue';
import ProjectEmpty from './ProjectEmpty.vue';
import ProjectHeader from './ProjectHeader.vue';
import GraphAxis from './graph/GraphAxis.vue';
import GraphRow from './graph/GraphRow.vue';
import { hasOwnDisplay } from './graph/chronicle';
import { AXIS_HEIGHT, recordedName } from './graph/layout';
import { useProjectGraph } from './graph/use-project-graph';
type Picked = { row: ProjectRow; category: string; index: number };
export default defineComponent({
  name: 'ProjectGraphPage',
  components: {
    WorkspacePanels,
    TimeRangeSlider,
    GraphSegmented,
    StudentWatermark,
    ProjectHeader,
    ProjectEmpty,
    CompareBy,
    GraphAxis,
    GraphRow,
  },
  setup() {
    const p = useProjects(),
      { t, locale } = useI18n(),
      format = useProjectFormat(),
      graph = useProjectGraph();
    const display = computed(() => project.value.display);
    const update = (patch: Partial<ProjectDisplay>) =>
      p.save(({ display }) => ({ display: { ...display, ...patch } }));
    const setCat = (key: string, patch: Partial<ProjectDisplay['categories'][string]>) => {
      const visible = graph.own.value.categoryVisible(key);
      return p.save(({ display }) => {
        // Without a chosen mode, each chronicle keeps its own.
        const choice = { ...(display.categories[key] ?? { visible, mode: 'frieze' as const }), ...patch };
        if (!choice.imposed) delete choice.imposed;
        return { display: { ...display, categories: { ...display.categories, [key]: choice } } };
      });
    };
    const setMode = (key: string, mode: 'original' | 'frieze' | 'normal') =>
      setCat(
        key,
        mode === 'original' ? { mode: 'frieze', imposed: undefined } : { mode, imposed: true }
      );
    const ownDisplay = computed(() => hasOwnDisplay(display.value));
    /** Back to the graphs of the chronicles, as they are. */
    const restore = () =>
      p.save(({ display }) => ({
        display: { base: display.base, height: display.height, colors: {}, categories: {} },
      }));
    const changeColor = (key: string, e: Event) => {
      const color = (e.target as HTMLInputElement).value;
      return p.save(({ display }) => ({
        display: { ...display, colors: { ...display.colors, [key]: color } },
      }));
    };
    const height = ref(display.value.friezeHeight);
    watch(display, (d) => (height.value = d.friezeHeight));
    const picked = shallowRef<Picked | null>(null),
      page = ref(1);
    // A reloaded or hidden row must not leave the previous segment on screen.
    watch([graph.chart, graph.own], ([{ blocks }, own]) => {
      if (!picked.value) return;
      const { row, category } = picked.value;
      const visible =
        own.categoryVisible(category) &&
        blocks.some((g) => g.rows.some((r) => r.row.source === row.source));
      if (!visible) picked.value = null;
    });
    const inspect = (data: Picked) => {
      picked.value = data;
      page.value = data.index + 1;
    };
    const segments = computed(() => picked.value?.row.segments[picked.value.category] ?? []);
    const segment = computed(() => segments.value[page.value - 1]);
    const counted = computed(() => {
      const row = picked.value?.row,
        s = segment.value;
      return row && s ? row.time(s.end) - row.time(s.start) : 0;
    });
    // The name under which it was recorded, when it was counted with another observable.
    const noted = computed(() => {
      const row = picked.value?.row,
        s = segment.value;
      if (!row || !s) return '';
      const name = recordedName(row, s);
      return name && name !== format.label(s.code) ? name : '';
    });
    const when = computed(() => {
      const source = picked.value?.row.source,
        s = segment.value;
      if (!source || !s) return '';
      return source.timeZone === null || source.startMs == null
        ? format.fd(s.start)
        : new Date(source.startMs + s.start).toLocaleTimeString(locale.value, {
            timeZone: source.timeZone || undefined,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
    });
    // The settings open beside the graph on wide screens only.
    const split = ref(compactWorkspace.value || Screen.width >= 1200 ? 280 : 0);
    const snap = (value: number) => (split.value = value < 120 ? 0 : Math.max(240, value));
    return {
      ...graph,
      ...format,
      ...useBarDensity(800, 600),
      p,
      AXIS_HEIGHT,
      display,
      view,
      height,
      DEFAULT_GRAPH_FRIEZE_HEIGHT,
      MIN_GRAPH_FRIEZE_HEIGHT,
      MAX_GRAPH_FRIEZE_HEIGHT,
      projectImposedMode,
      update,
      setCat,
      setMode,
      ownDisplay,
      restore,
      colors: computed(() => graph.own.value.colors(graph.rows.value)),
      changeColor,

      formats: ['svg', 'png'] as const,
      split,
      snap,
      compact: compactWorkspace,
      picked,
      page,
      segments,
      inspect,
      segment,
      counted,
      noted,
      when,
      zooms: [
        { icon: 'mdi-minus', label: 'zoomOut', factor: 1.5 },
        { icon: 'mdi-plus', label: 'zoomIn', factor: 1 / 1.5 },
        { icon: 'mdi-fit-to-screen-outline', label: 'fit', factor: 0 },
      ],
      bases: computed(() => [
        {
          id: 'start',
          icon: 'mdi-align-horizontal-left',
          label: t('projects.start'),
          testid: 'base-start',
        },
        { id: 'clock', icon: 'mdi-clock-outline', label: t('projects.clock'), testid: 'base-clock' },
      ]),
      modes: computed(() =>
        ['original', 'normal', 'frieze'].map((value) => ({ value, label: t('projects.' + value) }))
      ),
    };
  },
});
</script>
<style lang="scss" scoped>
.project-graph :deep(.page-content) {
  height: 100%;
  min-height: 0;
  min-width: 0;
}
.project-graph :deep(.workspace-split > .q-splitter__before) {
  min-width: 0;
}
.graph-shell {
  min-height: 0;
  min-width: 0;
}
.project-canvas {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #fff;
  overflow: hidden;
}
.project-canvas__scroll {
  flex: 0 1 auto;
  min-height: 0;
  overflow: auto;
}
// What is drawn must follow the width of the page, never decide it.
.project-canvas__scroll,
.legend {
  width: 0;
  min-width: 100%;
}
// The times stay in view, and follow the graphs when a narrow screen scrolls sideways.
.project-canvas__fixed {
  position: sticky;
  bottom: 0;
  width: max-content;
  background: #fff;
}
.below {
  position: relative;
  height: 0;
  z-index: 1;
  display: flex;
  justify-content: center;
  align-items: flex-end;
  button {
    position: absolute;
    bottom: calc(var(--axis) + 4px);
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 32px;
    padding: 0 12px 0 8px;
    border: 1px solid #cbd5e1;
    border-radius: 16px;
    background: #fff;
    color: #1f2937;
    font: 500 0.75rem inherit;
    font-family: inherit;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.16);
    cursor: pointer;
  }
}
.project-svg,
.project-axis {
  display: block;
  flex: none;
  font: 12px Arial, Helvetica, sans-serif;
  fill: #111;
}
.chron-label {
  cursor: pointer;
  &:hover text,
  &:focus-visible text {
    fill: #b93b0a;
    text-decoration: underline;
  }
  &:focus {
    outline: none;
  }
}
.legend {
  flex: none;
  display: flex;
  flex-wrap: nowrap;
  gap: 2px 18px;
  padding: 2px 10px 8px;
  overflow-x: auto;
  white-space: nowrap;
  font-size: 0.75rem;
  color: #1f2937;
  &__cat {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    flex: none;
  }
  i {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    margin-right: 4px;
    vertical-align: -1px;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    vertical-align: 0;
  }
}
.seg-card {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 10px;
  z-index: 2;
  max-width: 600px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 8px 10px 14px;
  background: var(--surface);
  color: var(--text-strong);
  border: 1px solid var(--line);
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.18);
  font-size: 0.875rem;
  line-height: 1.35;
  &__swatch {
    width: 14px;
    height: 32px;
    border-radius: 3px;
    flex: none;
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
  }
  &__text {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  &__sub {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  &__pager {
    flex: none;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 599px) {
    flex-wrap: wrap;
    &__text {
      flex: 1 1 calc(100% - 24px);
    }
    &__pager {
      margin-right: auto;
    }
  }
}
// A short screen keeps the time range on one line.
@media (max-height: 500px) {
  .project-graph :deep(.time-range-slider) {
    flex-wrap: nowrap;
    overflow-x: auto;
  }
  .project-graph :deep(.time-range-slider .time-range-field) {
    width: 172px;
  }
  .project-graph :deep(.time-range-slider .time-range-track-wrapper) {
    flex: 1 0 120px;
    min-width: 120px;
    order: 0;
  }
}
.settings {
  background: var(--surface);
}
.settings__header {
  border-bottom: 1px solid var(--line);
  min-height: 52px;
  .text-h6 {
    font-size: 0.8125rem;
  }
}
.settings__row {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) minmax(0, 118px);
  align-items: center;
  column-gap: 8px;
  padding: 7px 4px 7px 12px;
  font-size: 0.8125rem;
  min-width: 0;
}
.settings__cat {
  position: relative;
  background: var(--tint);
  border-radius: 4px;
  box-shadow: inset 3px 0 0 var(--control);
}
.settings__children {
  box-shadow: inset 0 0 0 transparent;
  border-left: 3px solid var(--line);
  margin-left: 12px;
  .settings__row {
    grid-template-columns: 12px minmax(0, 1fr) auto;
  }
}
.swatch {
  width: 28px;
  height: 28px;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--text-strong) 45%, transparent);
  cursor: pointer;
  padding: 0;
}
.settings__note {
  margin: 16px 4px 0;
  font-size: 0.75rem;
  color: var(--text-muted);
}
.settings :deep(.q-field--dense .q-field__control),
.settings :deep(.q-field--dense .q-field__marginal) {
  height: 34px;
  min-height: 34px;
}
.settings :deep(.q-field--dense .q-field__native) {
  min-height: 34px;
  padding: 2px 0;
  font-size: 0.8125rem;
}
.project-canvas__scroll {
  scrollbar-gutter: stable;
}
.settings__row {
  overflow-wrap: break-word;
}
.project-svg :deep([role='button']) {
  cursor: pointer;
}
.project-svg :deep([role='button']:focus:not(:focus-visible)) {
  outline: none;
}
.project-svg :deep([role='button']:focus-visible) {
  outline: 2px solid #993000;
}
</style>
