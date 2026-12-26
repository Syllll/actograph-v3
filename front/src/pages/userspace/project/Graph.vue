<template>
  <DPage class="project-graph">
    <template #header><project-header /></template>
    <WorkspacePanels
      first-icon="mdi-chart-line"
      :first-label="$t('projects.graph')"
      second-icon="mdi-tune"
      :second-label="$t('projects.settings')"
    >
      <div class="fit">
        <q-splitter v-model="split" class="fit workspace-split" :limits="[20, 90]">
          <template #before>
            <div class="fit column no-wrap graph-shell">
              <div class="graph-header graph-bar row items-center no-wrap">
                <q-resize-observer @resize="onResize" />
                <graph-segmented
                  :model-value="display.base"
                  :density="density"
                  :options="bases"
                  :aria-label="$t('projects.scale')"
                  @update:model-value="update({ base: $event })"
                />
                <q-space />
                <q-btn
                  v-for="z in zooms"
                  :key="z.icon"
                  flat
                  dense
                  class="graph-bar-btn"
                  :icon="z.icon"
                  :aria-label="$t('projects.' + z.label)"
                  @click="zoom(z.factor)"
                  ><q-tooltip>{{ $t('projects.' + z.label) }}</q-tooltip></q-btn
                >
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
                      <compare-by />
                      <div class="q-mt-md">{{ $t('projects.height') }} · {{ height }} px</div>
                      <q-slider
                        v-model="height"
                        :min="12"
                        :max="60"
                        :aria-label="$t('projects.height')"
                        @change="update({ height: $event })"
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
              </div>
              <div v-if="hiddenRows" class="q-pa-xs text-caption" role="status">
                {{ $t('projects.hidden') }}
              </div>
              <div v-if="!rows.length" class="col flex flex-center text-center q-pa-md">
                {{ $t(hiddenRows ? 'projects.noData' : 'projects.emptyStats') }}
              </div>
              <div v-else class="project-canvas">
                <q-resize-observer @resize="resize" />
                <div ref="scroller" class="project-canvas__scroll" @scroll.passive="seen">
                  <q-resize-observer @resize="seen" />
                  <svg
                    ref="svg"
                    :width="width"
                    :height="chart.height + 58"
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
                    <line
                      :x1="scale.left"
                      :x2="scale.left"
                      y1="12"
                      :y2="chart.height"
                      stroke="#111"
                      stroke-width="2"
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
                        <rect x="0" :y="g.y" :width="width" height="26" fill="#f3f5f8" />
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
                        :display="display"
                        :visible="exporting || (r.y + r.height >= top - 120 && r.y < bottom + 120)"
                        @inspect="inspect"
                      />
                    </g>
                    <g :transform="'translate(0 ' + chart.height + ')'">
                      <line
                        :x1="scale.left"
                        :x2="scale.right"
                        y1="1"
                        y2="1"
                        stroke="#111"
                        stroke-width="2"
                      />
                      <text
                        v-for="tick in scale.ticks"
                        :key="tick.x"
                        :transform="'translate(' + (tick.x - 6) + ' 13) rotate(45)'"
                      >
                        {{ tick.label }}
                      </text>
                      <text :x="width - 10" y="52" text-anchor="end">
                        {{ $t('projects.' + display.base) }}
                      </text>
                    </g>
                  </svg>
                </div>
                <div v-if="below" class="below">
                  <button type="button" @click="down">
                    <q-icon name="mdi-chevron-down" />{{ $t('projects.below') }} ·
                    {{ $t('projects.count', below) }}
                  </button>
                </div>
                <StudentWatermark />
                <div v-if="compact" class="legend">
                  <span v-for="n in legend" :key="n.key"
                    ><i :style="{ background: n.color }" />{{ n.name }}</span
                  >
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
                        :model-value="pref(cat.key).visible"
                        :aria-label="cat.name"
                        @update:model-value="setCat(cat.key, { visible: $event })"
                      />
                      <span class="text-weight-medium">{{ cat.name }}</span>
                      <q-select
                        v-if="cat.kind === 'continuous'"
                        :model-value="pref(cat.key).mode"
                        outlined
                        dense
                        emit-value
                        map-options
                        :options="modes"
                        :aria-label="$t('projects.display') + ' ' + cat.name"
                        @update:model-value="setCat(cat.key, { mode: $event })"
                      />
                      <span v-else>{{ $t('projects.discrete') }}</span>
                    </div>
                    <div class="settings__children">
                      <div v-for="n in cat.codes" :key="n.key" class="settings__row">
                        <span /><span>{{ n.name }}</span>
                        <input
                          type="color"
                          class="swatch"
                          :value="n.color"
                          :aria-label="$t('projects.color', { name: n.name })"
                          @change="changeColor(n.key, $event)"
                        />
                      </div>
                    </div>
                  </div>
                  <p class="settings__note">{{ $t('projects.colors') }}</p>
                </div></q-scroll-area
              >
            </div>
          </template>
        </q-splitter>
      </div>
    </WorkspacePanels>
    <q-dialog :model-value="!!picked" @hide="picked = null">
      <q-card v-if="picked" class="q-pa-md">
        <div>{{ picked.row.source.name }} · {{ label(picked.category) }}</div>
        <div v-if="segment" class="text-subtitle1">
          {{ label(segment.code) }} · {{ fd(segment.start) }} - {{ fd(segment.end) }}
        </div>
        <div v-else>{{ $t('projects.noData') }}</div>
        <q-pagination v-if="segments.length" v-model="page" :max="segments.length" input />
        <q-btn
          flat
          no-caps
          v-close-popup
          :label="$t('projects.open')"
          @click="p.openChronicle(picked.row.observationId)"
        />
        <q-btn flat no-caps v-close-popup :label="$t('observationsList.close')" />
      </q-card>
    </q-dialog>
  </DPage>
</template>
<script lang="ts">
import { computed, defineComponent, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectDisplay, ProjectRow } from '@actograph/core';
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
import ProjectHeader from './ProjectHeader.vue';
import GraphRow from './graph/GraphRow.vue';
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
    CompareBy,
    GraphRow,
  },
  setup() {
    const p = useProjects(),
      { t } = useI18n();
    const display = computed(() => project.value.display);
    const update = (patch: Partial<ProjectDisplay>) => p.save({ display: { ...display.value, ...patch } });
    const pref = (key: string) => display.value.categories[key] ?? { mode: 'frieze', visible: true };
    const setCat = (key: string, patch: Partial<ProjectDisplay['categories'][string]>) =>
      update({ categories: { ...display.value.categories, [key]: { ...pref(key), ...patch } } });
    const changeColor = (key: string, e: Event) =>
      update({ colors: { ...display.value.colors, [key]: (e.target as HTMLInputElement).value } });
    const height = ref(display.value.height);
    watch(display, (d) => (height.value = d.height));
    const picked = shallowRef<Picked | null>(null),
      page = ref(1);
    const inspect = (data: Picked) => {
      picked.value = data;
      page.value = data.index + 1;
    };
    const segments = computed(() => picked.value?.row.segments[picked.value.category] ?? []);
    return {
      ...useProjectGraph(),
      ...useProjectFormat(),
      ...useBarDensity(800, 600),
      p,
      display,
      view,
      height,
      update,
      pref,
      setCat,
      changeColor,

      formats: ['svg', 'png'] as const,
      split: ref(72),
      compact: compactWorkspace,
      picked,
      page,
      segments,
      inspect,
      segment: computed(() => segments.value[page.value - 1]),
      legend: computed(() =>
        view.value.protocol.categories.filter((c) => pref(c.key).visible).flatMap((c) => c.codes)
      ),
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
        ['frieze', 'normal'].map((value) => ({ value, label: t('projects.' + value) }))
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
  overflow: hidden auto;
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
    bottom: 4px;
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
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  padding: 0 10px 6px;
  font-size: 0.75rem;
  color: #1f2937;
  i {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    margin-right: 4px;
    vertical-align: -1px;
  }
  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #111827;
    vertical-align: 1px;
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
    grid-template-columns: 12px 1fr 118px;
  }
}
.swatch {
  width: 28px;
  height: 28px;
  border-radius: 4px;
  border: 1px solid rgba(0, 0, 0, 0.2);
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
.legend {
  max-height: 22%;
  overflow: auto;
}
.project-canvas__scroll {
  scrollbar-gutter: stable;
}
.settings__row {
  overflow-wrap: anywhere;
}
.project-svg :deep([role='button']) {
  cursor: pointer;
}
.project-svg :deep([role='button']:focus-visible) {
  outline: 2px solid #993000;
}
</style>
