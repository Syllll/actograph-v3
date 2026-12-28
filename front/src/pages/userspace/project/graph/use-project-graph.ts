import { computed, onBeforeUnmount, ref, watch, nextTick, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { PROJECT_GRAPH_SCALE_MIN, projectGraphScale, type ProjectRow } from '@actograph/core';
import { useLicense } from 'src/composables/use-license';
import { CHRONOMETER_T0 } from 'src/utils/chronometer.constants';
import { useProjects } from 'src/composables/use-projects';
import { view, project } from 'src/composables/use-projects/data';
import { chronicleDisplay } from './chronicle';
import {
  AXIS_HEIGHT,
  axis,
  bounds,
  fitScale,
  graphGroups,
  headsFor,
  layout,
  position,
  shortLabels,
  type Range,
} from './layout';
import { useChronicleGraphs } from './use-chronicle-graphs';
import { exportGraph } from './export';
interface Options {
  /** Category shown alone, or an empty string for the whole graphs. */
  only: Ref<string>;
  /** What scrolls, when the graphs are part of a longer page. */
  outer: Ref<HTMLElement | undefined>;
}
export function useProjectGraph({ only, outer }: Options) {
  const { t } = useI18n(),
    p = useProjects(),
    { isStudentAccess } = useLicense();
  const display = computed(() => project.value.display);
  const exporting = ref(false);
  const eligible = computed(() =>
    view.value.rows.filter((r) => r.status === 'ready' || r.status === 'unset' || r.status === 'second')
  );
  const rows = computed(() => eligible.value.filter((r) => position(r, display.value.base, 0) !== null));
  const hiddenRows = computed(() => eligible.value.length - rows.value.length);
  const closed = ref(new Set<string | null>());
  watch(
    () => [project.value.id, project.value.groupBy].join(),
    () => (closed.value = new Set())
  );
  const foldAll = () => {
    closed.value = new Set(closed.value.size ? [] : chart.value.blocks.map((g) => g.key));
  };
  const toggle = (key: string | null) =>
    closed.value.has(key) ? closed.value.delete(key) : closed.value.add(key);
  const width = ref(600),
    range = ref<Range | null>(null);
  const all = computed(() => bounds(rows.value, display.value.base));
  watch(
    () => display.value.base,
    () => (range.value = null)
  );
  const labels = computed(() => {
    return shortLabels(graphGroups(view.value, display.value.base));
  });
  const graphs = useChronicleGraphs();
  // An exported image always holds the whole graphs.
  const alone = computed(() => (exporting.value ? '' : only.value));
  const own = computed(() => chronicleDisplay(view.value, display.value, alone.value));
  /** Height of the graphs, in percent of their own. */
  const percent = computed(() => projectGraphScale(display.value));
  // Everything a drawing depends on, apart from the time scale.
  const settings = computed(() => {
    const { friezeHeight, colors, categories } = display.value;
    const height = percent.value;
    const ids = view.value.rows.map((r) => r.observationId);
    return JSON.stringify([height, friezeHeight, colors, categories, view.value.protocol.data.links, ids, alone.value]);
  });
  const sizeOf = (row: ProjectRow) => graphs.size(row, own.value, settings.value, percent.value / 100);
  /** A chronicle name and its figures no longer fit on one line. */
  const narrow = computed(() => width.value < 520);
  const place = (percent: number, heightOf: (row: ProjectRow) => number) =>
    layout(
      view.value,
      display.value.base,
      exporting.value ? new Set() : closed.value,
      { unset: t('compare.unsorted'), left: t('projects.leftOut') },
      heightOf,
      exporting.value ? undefined : labels.value,
      headsFor(percent, { narrow: narrow.value, printed: exporting.value })
    );
  const chart = computed(() =>
    place(percent.value, (row) => (graphs.engine.value ? sizeOf(row).bottom : 0))
  );
  const placed = computed(() => chart.value.blocks.flatMap((g) => g.rows));
  // One vertical axis for all: the widest names decide.
  const left = computed(() =>
    graphs.engine.value ? placed.value.reduce((n, r) => Math.max(n, sizeOf(r.row).left), 80) : 80
  );
  // The names of the lines never eat up the graph: a narrow screen scrolls sideways.
  const drawWidth = computed(() =>
    Math.max(width.value, left.value + 24 + (outer.value ? 110 : 200), exporting.value ? 900 : 0)
  );
  const scale = computed(() => axis(drawWidth.value, range.value ?? all.value, left.value));
  const scroller = ref<HTMLElement>(),
    /** The white sheet, and the legend at its bottom. */
    sheet = ref<HTMLElement>(),
    key = ref<HTMLElement>(),
    svg = ref<SVGSVGElement>(),
    top = ref(0),
    bottom = ref(700);
  const seen = () => {
    const el = outer.value ?? scroller.value,
      drawing = svg.value;
    if (el && drawing) {
      if (scroller.value?.clientWidth) width.value = Math.max(scroller.value.clientWidth, 225);
      top.value = el.getBoundingClientRect().top - drawing.getBoundingClientRect().top;
      bottom.value = top.value + el.clientHeight - AXIS_HEIGHT;
    }
  };
  const resize = (s: { width: number }) => {
    width.value = Math.max(s.width, 225);
    seen();
  };
  /** Scroll position of the top of the graphs. */
  const start = (el: HTMLElement, drawing: Element) =>
    el.scrollTop + drawing.getBoundingClientRect().top - el.getBoundingClientRect().top;
  // Another height keeps the same chronicle at the top of the screen.
  watch(
    [percent, chart],
    ([now, { blocks }], [before, old]) => {
      const el = outer.value ?? scroller.value;
      if (now === before || !el || !svg.value || top.value <= 0) return;
      const first = old.blocks.flatMap((g) => g.rows).find((r) => r.y + r.height > top.value);
      const row = blocks
        .flatMap((g) => g.rows)
        .find((r) => r.row.observationId === first?.row.observationId);
      if (!first || !row) return;
      const part = Math.max(0, (top.value - first.y) / first.height);
      el.scrollTop = start(el, svg.value) + row.y + part * row.height;
    },
    { flush: 'post' }
  );
  watch(chart, seen, { flush: 'post' });
  /** Height at which every chronicle can be seen without scrolling. */
  function fitHeight() {
    const el = outer.value ?? sheet.value;
    if (!graphs.engine.value || !el) return;
    // Below the graphs: the time axis, then the legend when it does not scroll with them.
    const bar = (scroller.value?.offsetHeight ?? 0) - (scroller.value?.clientHeight ?? 0);
    const under = AXIS_HEIGHT + 6 + bar + (outer.value ? 0 : key.value?.offsetHeight ?? 0);
    return fitScale(
      el.clientHeight - under,
      (n) => place(n, (row) => graphs.bottomAt(row, own.value, n / 100)).height,
      PROJECT_GRAPH_SCALE_MIN
    );
  }
  const follow = (el: HTMLElement | undefined, on: boolean) =>
    el?.[on ? 'addEventListener' : 'removeEventListener']('scroll', seen, { passive: true });
  watch(
    () => outer.value ?? scroller.value,
    (el, before) => {
      follow(before, false);
      follow(el, true);
      seen();
    },
    { flush: 'post' }
  );
  onBeforeUnmount(() => follow(outer.value ?? scroller.value, false));
  /** Brings one chronicle right under the title of its group, or the first graphs. */
  async function reveal(id?: number) {
    const holder = graphGroups(view.value, display.value.base).find((g) =>
      g.rows.some((r) => r.observationId === id)
    );
    if (holder) closed.value.delete(holder.key);
    await nextTick();
    const el = outer.value ?? scroller.value,
      row = placed.value.find((r) => r.row.observationId === id);
    if (!el || !svg.value) return;
    el.scrollTo({ top: start(el, svg.value) + (row ? row.y - 44 : 0), behavior: 'smooth' });
  }
  const below = computed(() => placed.value.filter((r) => r.y > bottom.value).length);
  const near = computed(() =>
    placed.value.filter((r) => r.y + r.height >= top.value - 200 && r.y < bottom.value + 200)
  );
  const drawRows = (list: ProjectRow[]) =>
    graphs.draw(list, {
      base: display.value.base,
      scale: scale.value,
      display: own.value,
      settings: settings.value,
      height: percent.value / 100,
    });
  watch(
    [() => near.value.map((r) => r.row.observationId).join(), scale, own, graphs.engine],
    () => {
      if (graphs.engine.value && !exporting.value)
        void drawRows(near.value.map((r) => r.row)).catch(p.report);
    },
    { immediate: true }
  );
  /** Draws again what could not be: the server was busy, for example. */
  function retry() {
    const failed = near.value.filter((r) => graphs.drawn.get(r.row.observationId)?.failed);
    for (const { row } of failed) graphs.drawn.delete(row.observationId);
    void drawRows(near.value.map((r) => r.row)).catch(p.report);
  }
  /** On the time of day, sessions held at different hours are drawn small. */
  const scattered = computed(() => {
    if (display.value.base !== 'clock' || range.value || !rows.value.length) return false;
    const longest = Math.max(...rows.value.map((r) => r.source.elapsed));
    return longest < (all.value.endMs - all.value.startMs) / 4;
  });
  const down = () =>
    scroller.value?.scrollBy({ top: scroller.value.clientHeight * 0.8, behavior: 'smooth' });
  const shift = (r: Range | null, k: number) =>
    r && { startMs: r.startMs + k * +CHRONOMETER_T0, endMs: r.endMs + k * +CHRONOMETER_T0 };
  function zoom(k: number) {
    const r = range.value ?? all.value;
    const span = Math.max(1, Math.round((r.endMs - r.startMs) * k));
    const startMs = Math.max(
      all.value.startMs,
      Math.min(all.value.endMs - span, Math.round((r.startMs + r.endMs - span) / 2))
    );
    range.value =
      !k || span >= all.value.endMs - all.value.startMs ? null : { startMs, endMs: startMs + span };
  }
  async function download(format: 'svg' | 'png') {
    exporting.value = true;
    try {
      await nextTick();
      if (!(await drawRows(placed.value.map((r) => r.row)))) return;
      const missing = placed.value.find((r) => graphs.drawn.get(r.row.observationId)?.failed);
      if (missing) throw new Error('PROJECT_GRAPH_NOT_DRAWN');
      await nextTick();
      if (svg.value)
        await exportGraph(
          project.value.name,
          svg.value,
          format,
          legend.value,
          isStudentAccess.value ? t('licenseUi.studentWatermark') : ''
        );
    } catch (e) {
      p.report(e);
    } finally {
      exporting.value = false;
    }
  }

  // Colours as drawn: an observable can have several when the chronicles differ.
  const legend = computed(() => {
    const colors = own.value.colors(rows.value);
    return view.value.protocol.categories
      .filter((c) => own.value.categoryVisible(c.key) && c.codes.some((n) => colors.has(n.key)))
      .map((c) => ({
        key: c.key,
        name: c.name,
        kind: c.kind,
        codes: c.codes.map((n) => ({ key: n.key, name: n.name, colors: colors.get(n.key) ?? [] })),
      }));
  });

  return {
    own,
    drawn: graphs.drawn,
    engineFailed: graphs.failed,
    engineReady: computed(() => !!graphs.engine.value),
    legend,
    rows,
    hiddenRows,
    scale,
    all,
    shift,
    width,
    drawWidth,
    range,
    chart,
    narrow,
    closed,
    toggle,
    foldAll,
    reveal,
    percent,
    fitHeight,
    scroller,
    sheet,
    key,
    top,
    bottom,
    seen,
    resize,
    below,
    down,
    retry,
    scattered,
    svg,
    download,
    exporting,
    zoom,
    zoomed: computed(() => range.value !== null),
  };
}
