<template>
  <section
    ref="root"
    class="graphs"
    :class="{ 'graphs--inline': flow, 'graphs--large': large }"
    :aria-label="$t('projects.graph')"
  >
    <div class="graphs__bar">
      <b v-if="large" class="graphs__project" :title="projectName">{{
        projectName
      }}</b>
      <slot name="bar" />
      <q-space />
      <graph-segmented
        :model-value="display.base"
        density="medium"
        :options="bases"
        :aria-label="$t('projects.scale')"
        @update:model-value="setBase"
      />
      <q-btn
        v-if="chart.blocks.length > 1"
        flat
        dense
        class="graphs__btn"
        :icon="
          closed.size
            ? 'mdi-unfold-more-horizontal'
            : 'mdi-unfold-less-horizontal'
        "
        :aria-label="$t(closed.size ? 'compare.unfoldAll' : 'compare.foldAll')"
        @click="foldAll"
        ><q-tooltip>{{
          $t(closed.size ? 'compare.unfoldAll' : 'compare.foldAll')
        }}</q-tooltip></q-btn
      >
      <q-btn
        v-if="canOrder"
        flat
        dense
        no-caps
        class="graphs__btn"
        icon="mdi-swap-vertical"
        :label="labelled ? $t('compare.order') : undefined"
        :aria-label="$t('compare.orderTitle')"
        @click="ordering = true"
        ><q-tooltip>{{ $t('compare.orderTitle') }}</q-tooltip></q-btn
      >
      <graph-height
        v-if="rows.length"
        :labelled="labelled"
        :fit="fit"
        @fitted="flow && reveal()"
      />
      <graph-options
        ref="options"
        :zoomed="zoomed"
        :exporting="exporting || !rows.length"
        @zoom="zoom"
        @download="download"
      />
      <q-btn
        ref="enlarge"
        flat
        dense
        no-caps
        class="graphs__btn"
        :icon="large ? 'mdi-fullscreen-exit' : 'mdi-fullscreen'"
        :label="
          labelled
            ? $t(large ? 'compare.reduce' : 'compare.enlarge')
            : undefined
        "
        :aria-label="$t(large ? 'compare.reduceLabel' : 'compare.enlargeLabel')"
        @click="setLarge(!large)"
        ><q-tooltip>{{
          $t(large ? 'compare.reduceLabel' : 'compare.enlargeLabel')
        }}</q-tooltip></q-btn
      >
    </div>
    <div ref="body" class="graphs__body">
      <div v-if="different.length && !colorNoteHidden" class="graphs__colors">
        <span role="status">{{ colorNote }}</span>
        <q-btn
          flat
          dense
          no-caps
          :label="$t('compare.colorsChoose')"
          @click="options?.open(different[0].key)"
        />
        <q-btn
          flat
          dense
          icon="mdi-close"
          class="graphs__btn"
          :aria-label="$t('compare.colorsHide')"
          @click="colorNoteHidden = true"
          ><q-tooltip>{{ $t('compare.colorsHide') }}</q-tooltip></q-btn
        >
      </div>
      <div v-if="hiddenRows" class="graphs__note" role="status">
        {{ $t('projects.hidden') }}
      </div>
      <div v-if="scattered" class="graphs__note" role="status">
        {{ $t('compare.clockWide') }}
      </div>
      <div v-if="!rows.length" class="graphs__empty">
        {{ $t(hiddenRows ? 'projects.noData' : 'projects.emptyStats') }}
      </div>
      <div v-else-if="engineFailed" class="graphs__empty" role="alert">
        {{ $t('projects.notDrawn') }}
      </div>
      <div v-else ref="sheet" class="canvas" :aria-busy="!engineReady">
        <q-resize-observer @resize="resize" />
        <div v-if="flow" class="canvas__mark">
          <div><StudentWatermark /></div>
        </div>
        <div
          ref="scroller"
          class="canvas__scroll"
          :class="{ 'canvas__scroll--wide': drawWidth > width }"
        >
          <q-resize-observer @resize="seen" />
          <div class="sheet" :style="{ width: drawWidth + 'px' }">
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
                <g v-if="exporting && g.head">
                  <rect
                    x="0"
                    :y="g.y"
                    :width="drawWidth"
                    height="26"
                    fill="#f3f5f8"
                  />
                  <text x="8" :y="g.y + 17" font-size="13" font-weight="bold">
                    ▾ {{ g.name }} ({{ g.count }})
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
                  :visible="exporting || shows(r)"
                  :named="exporting"
                  :missing="
                    only && !exporting
                      ? $t('compare.notInRow', { cat: label(only) })
                      : ''
                  "
                  :marks="!exporting && shows(r) ? marks?.(r.row) : undefined"
                  @inspect="inspect"
                />
              </g>
              <g
                v-if="exporting"
                :transform="'translate(0 ' + (chart.height + 4) + ')'"
              >
                <graph-axis
                  :scale="scale"
                  :width="drawWidth"
                  :base="display.base"
                />
              </g>
            </svg>
            <!-- On screen, names and figures are ordinary text: they wrap, stick and can be read aloud. -->
            <template v-if="!exporting">
              <div
                v-for="g in chart.blocks"
                :key="g.key ?? 0"
                class="block"
                :style="{
                  top: g.y + 'px',
                  height: g.height + 'px',
                  '--view': width + 'px',
                }"
              >
                <button
                  v-if="g.head"
                  type="button"
                  class="block__head"
                  :style="{ height: g.head + 'px' }"
                  :aria-expanded="!closed.has(g.key)"
                  :title="g.name ?? ''"
                  @click="toggle(g.key)"
                >
                  <q-icon
                    :name="
                      closed.has(g.key)
                        ? 'mdi-chevron-right'
                        : 'mdi-chevron-down'
                    "
                    size="18px"
                  />
                  <b>{{ g.name }}</b>
                  <span class="block__count">{{
                    narrow ? g.count : $t('projects.count', g.count)
                  }}</span>
                  <span v-if="rangeOf" class="block__range">{{
                    rangeOf(g.key)
                  }}</span>
                </button>
                <template v-for="r in g.rows" :key="r.row.observationId">
                  <div
                    v-if="shows(r)"
                    class="name"
                    :class="{
                      'name--narrow': narrow,
                      'name--tight': percent < COMPACT_UNDER,
                      'name--second': r.row.secondOf,
                    }"
                    :data-row="r.row.observationId"
                    :style="{
                      top: r.y - g.y + 'px',
                      height: r.graphY - r.y + 'px',
                    }"
                  >
                    <button
                      type="button"
                      class="name__open"
                      :title="r.row.source.name"
                      :aria-label="
                        $t('projects.open') + ' ' + r.row.source.name
                      "
                      @click="p.openChronicle(r.row.observationId)"
                    >
                      {{ r.label }}
                    </button>
                    <span class="name__more">
                      <span
                        v-if="r.row.secondOf"
                        class="name__note"
                        :title="
                          $t('projects.notCounted', { name: r.reference })
                        "
                        >{{
                          $t('projects.notCounted', { name: r.reference })
                        }}</span
                      >
                      <span v-else class="name__note">{{
                        date(r.row.source)
                      }}</span>
                      <b v-if="valueOf?.(r.row)" class="name__value">{{
                        valueOf(r.row)
                      }}</b>
                    </span>
                  </div>
                  <div
                    v-if="shows(r) && drawn.get(r.row.observationId)?.failed"
                    class="again"
                    :style="{
                      top: r.graphY - g.y + 'px',
                      left: scale.left + 'px',
                    }"
                    role="alert"
                  >
                    {{ $t('compare.notDrawn') }}
                    <button type="button" @click="retry">
                      {{ $t('compare.retry') }}
                    </button>
                  </div>
                </template>
              </div>
              <div
                v-if="flash"
                class="flash"
                :style="{ top: flash.y + 'px', height: flash.height + 'px' }"
                aria-hidden="true"
              />
            </template>
          </div>
          <div class="canvas__axis">
            <svg
              :width="drawWidth"
              :height="AXIS_HEIGHT"
              class="project-svg"
              data-testid="project-axis"
              aria-hidden="true"
            >
              <g transform="translate(0 4)">
                <graph-axis
                  :scale="scale"
                  :width="drawWidth"
                  :base="display.base"
                />
              </g>
            </svg>
          </div>
        </div>
        <div
          v-if="below && !flow"
          class="below"
          :style="{ '--axis': AXIS_HEIGHT + 'px' }"
        >
          <button type="button" @click="down">
            <q-icon name="mdi-chevron-down" />{{ $t('projects.below') }} ·
            {{ $t('projects.count', below) }}
          </button>
        </div>
        <StudentWatermark v-if="!flow" />
        <div ref="key" class="legend" data-testid="project-legend">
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
        <segment-card
          v-if="picked"
          :picked="picked"
          :own="own"
          @close="picked = null"
        />
      </div>
      <time-range-slider
        v-if="rows.length && !flow"
        :data-bounds="shift(all, 1)"
        :model-value="shift(range, 1)"
        mode="chronometer"
        @update:model-value="range = shift($event, -1)"
        @change="range = shift($event, -1)"
        @show-all="range = null"
      />
    </div>
    <order-dialog v-model="ordering" />
  </section>
</template>
<script lang="ts">
import {
  computed,
  defineComponent,
  ref,
  shallowRef,
  toRef,
  watch,
  type PropType,
} from 'vue';
import { useI18n } from 'vue-i18n';
import {
  projectKind,
  type ProjectDisplay,
  type ProjectRow,
} from '@actograph/core';
import TimeRangeSlider from '../../analyse/_components/graph/TimeRangeSlider.vue';
import GraphSegmented from 'src/components/graph-tools/GraphSegmented.vue';
import StudentWatermark from '@components/student-watermark/Index.vue';
import { useProjects } from 'src/composables/use-projects';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { colorNoteHidden, project } from 'src/composables/use-projects/data';
import OrderDialog from '../OrderDialog.vue';
import { differentColors, withGraphScale } from '../graph/chronicle';
import GraphAxis from '../graph/GraphAxis.vue';
import GraphRow from '../graph/GraphRow.vue';
import { AXIS_HEIGHT, COMPACT_UNDER, type Marks } from '../graph/layout';
import { useProjectGraph } from '../graph/use-project-graph';
import GraphHeight from './GraphHeight.vue';
import GraphOptions from './GraphOptions.vue';
import { useLarge } from './use-large';
import SegmentCard, { type PickedSegment } from './SegmentCard.vue';

/** The graphs of the chronicles under each other, on one time axis. */
export default defineComponent({
  components: {
    TimeRangeSlider,
    GraphSegmented,
    StudentWatermark,
    GraphAxis,
    GraphRow,
    GraphHeight,
    GraphOptions,
    OrderDialog,
    SegmentCard,
  },
  props: {
    /** What scrolls, when the graphs follow the answer on a narrow screen. */
    outer: { type: Object as PropType<HTMLElement>, default: undefined },
    /** Category shown alone. */
    only: { type: String, default: '' },
    valueOf: {
      type: Function as PropType<(row: ProjectRow) => string>,
      default: undefined,
    },
    rangeOf: {
      type: Function as PropType<(group: string | null) => string>,
      default: undefined,
    },
    marks: {
      type: Function as PropType<(row: ProjectRow) => Marks | undefined>,
      default: undefined,
    },
  },
  setup(props) {
    const p = useProjects(),
      { t } = useI18n(),
      { date, label, quotedList } = useProjectFormat();
    const root = ref<HTMLElement>(),
      body = ref<HTMLElement>(),
      enlarge = ref<{ $el: HTMLElement }>(),
      options = ref<InstanceType<typeof GraphOptions>>();
    const { large, setLarge } = useLarge(root, () => enlarge.value?.$el);
    // Enlarged on a narrow screen, the graphs scroll by themselves.
    const flow = computed(() =>
      props.outer && large.value ? body.value : props.outer
    );
    const graph = useProjectGraph({ only: toRef(props, 'only'), outer: flow });
    const { chart, own, top, bottom, reveal } = graph;
    const picked = shallowRef<PickedSegment | null>(null);
    // A reloaded or hidden row must not leave the previous segment on screen.
    watch([chart, own], ([{ blocks }, own]) => {
      if (!picked.value) return;
      const { row, category } = picked.value;
      const visible =
        own.categoryVisible(category) &&
        blocks.some((g) => g.rows.some((r) => r.row.source === row.source));
      if (!visible) picked.value = null;
    });
    const flashed = ref(0);
    let timer: ReturnType<typeof setTimeout>;
    const different = computed(() => differentColors(graph.legend.value));
    return {
      ...graph,
      p,
      root,
      body,
      enlarge,
      options,
      flow,
      large,
      setLarge,
      projectName: computed(() => project.value.name),
      ordering: ref(false),
      canOrder: computed(
        () => project.value.members.filter((m) => !m.secondOf).length > 1
      ),
      /** The buttons have their name when the bar has room for it. */
      labelled: computed(
        () =>
          graph.width.value >=
          (projectKind(project.value) === 'none' ? 720 : 1040)
      ),
      COMPACT_UNDER,
      colorNoteHidden,
      different,
      colorNote: computed(() => {
        const names = different.value.map((n) => n.name);
        return t(
          'compare.colorsDiffer',
          { names: quotedList(names) },
          names.length
        );
      }),
      /** Everything on the screen, as far as the smallest height allows. */
      async fit() {
        const found = graph.fitHeight();
        if (!found) return true;
        await p.save(({ display }) => ({
          display: withGraphScale(display, found.percent),
        }));
        return found.fits;
      },
      date,
      label,
      picked,
      inspect: (data: PickedSegment) => (picked.value = data),
      AXIS_HEIGHT,
      display: computed(() => project.value.display),
      setBase: (base: string) =>
        p.save(({ display }) => ({
          display: { ...display, base: base as ProjectDisplay['base'] },
        })),
      bases: computed(() => [
        {
          id: 'start',
          icon: 'mdi-align-horizontal-left',
          label: t('projects.start'),
          hint: t('compare.startHint'),
          testid: 'base-start',
        },
        {
          id: 'clock',
          icon: 'mdi-clock-outline',
          label: t('projects.clock'),
          hint: t('compare.clockHint'),
          testid: 'base-clock',
        },
      ]),
      shows: (r: { y: number; height: number }) =>
        r.y + r.height >= top.value - 120 && r.y < bottom.value + 120,
      flash: computed(() =>
        chart.value.blocks
          .flatMap((g) => g.rows)
          .find((r) => r.row.observationId === flashed.value)
      ),
      /** Called by the page: brings the graphs, or one of them, into view. */
      goTo(id?: number) {
        clearTimeout(timer);
        flashed.value = id ?? 0;
        timer = setTimeout(() => (flashed.value = 0), 2000);
        if (id === undefined && flow.value)
          root.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else void reveal(id);
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.graphs {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.graphs__bar {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-height: 52px;
  padding: 5px 8px 5px 12px;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}
.graphs__btn {
  min-width: 40px;
  min-height: 40px;
}
.graphs__project {
  flex: 0 1 auto;
  min-width: 80px;
  max-width: 100%;
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.graphs__body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
// Over the whole application, under the menus and the windows of Quasar.
.graphs--large {
  position: fixed;
  inset: 0;
  z-index: 5900;
  padding: env(safe-area-inset-top) env(safe-area-inset-right)
    env(safe-area-inset-bottom) env(safe-area-inset-left);
  background: var(--surface);
}
.graphs__colors {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 8px;
  padding: 2px 8px 2px 12px;
  border-bottom: 1px solid var(--line);
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
  > span {
    flex: 1 1 260px;
  }
  .q-btn {
    min-height: 40px;
    color: var(--accent-text);
  }
}
.graphs__note {
  padding: 6px 12px;
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.graphs__empty {
  flex: 1;
  display: grid;
  place-items: center;
  padding: 24px 16px;
  text-align: center;
}
// The graphs are a white sheet in both themes, as in the graph of a chronicle.
.canvas {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #fff;
  color: #1f2937;
  overflow: hidden;
}
.canvas__scroll {
  flex: 0 1 auto;
  min-height: 0;
  overflow: auto;
  scrollbar-gutter: stable;
}
// What is drawn must follow the width of the page, never decide it.
.canvas__scroll,
.legend {
  width: 0;
  min-width: 100%;
}
.graphs:not(.graphs--inline) :deep(.seg-card) {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 0;
}
// In a longer page, titles and times stick to the page, not to a box of their own.
.graphs--inline {
  .canvas,
  .canvas__scroll:not(.canvas__scroll--wide) {
    overflow: visible;
  }
  .graphs__body,
  .canvas {
    flex: none;
  }
  &.graphs--large .graphs__body {
    flex: 1;
    overflow: hidden auto;
  }
}
.canvas__mark {
  position: sticky;
  top: 0;
  height: 0;
  z-index: 2;
  pointer-events: none;
  div {
    position: relative;
    height: 60vh;
    overflow: hidden;
  }
}
.canvas__axis {
  position: sticky;
  bottom: 0;
  z-index: 1;
  width: max-content;
  background: #fff;
}
.sheet {
  position: relative;
}
.project-svg {
  display: block;
  flex: none;
  font: 12px Arial, Helvetica, sans-serif;
  fill: #111;
  :deep([role='button']) {
    cursor: pointer;
  }
  :deep([role='button']:focus) {
    outline: none;
  }
  :deep([role='button']:focus-visible) {
    outline: 2px solid #993000;
  }
}
.block {
  position: absolute;
  left: 0;
  width: 100%;
  pointer-events: none;
  button {
    pointer-events: auto;
    border: 0;
    font: inherit;
    text-align: left;
    color: inherit;
    cursor: pointer;
    &:focus-visible {
      outline: 2px solid #993000;
      outline-offset: -2px;
    }
  }
}
.block__head {
  position: sticky;
  top: 0;
  left: 0;
  z-index: 1;
  width: var(--view);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px 0 6px;
  background: #eef1f6;
  font-size: 0.8125rem;
  b {
    min-width: 0;
    font-size: 0.9375rem;
    font-weight: 600;
  }
}
.block__head b,
.name__open,
.name__note {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.block__count {
  flex: none;
  color: #4b5563;
}
.block__range {
  flex: none;
  margin-left: auto;
  font-weight: 600;
}
.name {
  position: absolute;
  left: 0;
  right: 0;
  max-width: var(--view);
  display: flex;
  align-items: center;
  gap: 0 10px;
  padding: 0 12px 0 8px;
  font-size: 0.75rem;
}
.name .name__open {
  flex: 0 1 auto;
  min-width: 60px;
  padding: 5px 0;
  background: none;
  font-size: 0.8125rem;
  font-weight: 600;
  &:hover {
    text-decoration: underline;
  }
}
.name__more {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.name__note {
  min-width: 0;
  color: #586474;
}
.name__value {
  flex: none;
  margin-left: auto;
  font-weight: 600;
}
.name--second .name__open {
  padding-left: 16px;
}
// Small graphs: their names take less room too.
.name--tight {
  line-height: 16px;
  &.name--narrow {
    line-height: 18px;
  }
  .name__open {
    padding-top: 0;
    padding-bottom: 0;
  }
}
.name--narrow {
  flex-direction: column;
  align-items: stretch;
  .name__more {
    flex: none;
  }
}
.again {
  position: absolute;
  padding: 0 6px;
  font-size: 0.8125rem;
  color: #586474;
}
.again button {
  min-height: 40px;
  padding: 0 10px;
  background: none;
  font-weight: 600;
  text-decoration: underline;
}
.flash {
  position: absolute;
  left: 0;
  right: 0;
  pointer-events: none;
  background: rgba(249, 115, 22, 0.14);
  box-shadow: inset 0 0 0 2px #f97316;
}
.below {
  position: relative;
  height: 0;
  z-index: 1;
  display: flex;
  justify-content: center;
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
    font: inherit;
    font-size: 0.75rem;
    font-weight: 500;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.16);
    cursor: pointer;
  }
}
.legend {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 2px 18px;
  max-height: 76px;
  padding: 2px 10px 8px;
  overflow-y: auto;
  font-size: 0.75rem;
  &__cat {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 10px;
  }
  i {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 4px;
    border-radius: 2px;
    vertical-align: -1px;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    vertical-align: 0;
  }
}
// A short screen keeps the time range on one line.
@media (max-height: 500px) {
  .graphs :deep(.time-range-slider) {
    flex-wrap: nowrap;
    overflow-x: auto;
  }
  .graphs :deep(.time-range-slider .time-range-field) {
    width: 172px;
  }
  .graphs :deep(.time-range-slider .time-range-track-wrapper) {
    flex: 1 0 120px;
    min-width: 120px;
    order: 0;
  }
}
</style>
