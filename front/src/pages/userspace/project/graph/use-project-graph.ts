import { computed, ref, watch, nextTick } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectRow } from '@actograph/core';
import { useLicense } from 'src/composables/use-license';
import { CHRONOMETER_T0 } from 'src/utils/chronometer.constants';
import { useProjects } from 'src/composables/use-projects';
import { view, project } from 'src/composables/use-projects/data';
import { chronicleDisplay } from './chronicle';
import { AXIS_HEIGHT, layout, axis, bounds, position, shortNames, type Range } from './layout';
import { useChronicleGraphs } from './use-chronicle-graphs';
import { exportGraph } from './export';
export function useProjectGraph() {
  const { t } = useI18n(),
    p = useProjects(),
    { isStudentAccess } = useLicense();
  const display = computed(() => project.value.display);
  const exporting = ref(false);
  const eligible = computed(() =>
    view.value.rows.filter((r) => r.status === 'ready' || r.status === 'unset')
  );
  const rows = computed(() => eligible.value.filter((r) => position(r, display.value.base, 0) !== null));
  const hiddenRows = computed(() => eligible.value.length - rows.value.length);
  const closed = ref(new Set<string | null>());
  watch(
    () => [project.value.id, project.value.groupBy, view.value.collapse].join(),
    () => {
      closed.value = new Set(view.value.collapse ? [...view.value.groups.map((g) => g.key), ''] : []);
    },
    { immediate: true }
  );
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
    const unset = { name: null, items: view.value.unset.filter((r) => position(r, display.value.base, 0) !== null) };
    return shortNames([...view.value.groups, unset]);
  });
  const graphs = useChronicleGraphs();
  const own = computed(() => chronicleDisplay(view.value, display.value));
  // Everything a drawing depends on, apart from the time scale.
  const settings = computed(() => {
    const { friezeHeight, colors, categories } = display.value;
    const ids = view.value.rows.map((r) => r.observationId);
    return JSON.stringify([friezeHeight, colors, categories, view.value.protocol.data.links, ids]);
  });
  const sizeOf = (row: ProjectRow) => graphs.size(row, own.value, settings.value);
  const chart = computed(() =>
    layout(
      view.value,
      display.value.base,
      exporting.value ? new Set() : closed.value,
      t('projects.unset'),
      (row) => (graphs.engine.value ? sizeOf(row).bottom : 0),
      exporting.value ? undefined : labels.value
    )
  );
  const placed = computed(() => chart.value.blocks.flatMap((g) => g.rows));
  // One vertical axis for all: the widest names decide.
  const left = computed(() =>
    graphs.engine.value ? placed.value.reduce((n, r) => Math.max(n, sizeOf(r.row).left), 80) : 80
  );
  // The names of the lines never eat up the graph: a narrow screen scrolls sideways.
  const drawWidth = computed(() =>
    Math.max(width.value, left.value + 24 + 200, exporting.value ? 900 : 0)
  );
  const scale = computed(() => axis(drawWidth.value, range.value ?? all.value, left.value));
  const scroller = ref<HTMLElement>(),
    top = ref(0),
    bottom = ref(700);
  const seen = () => {
    const el = scroller.value;
    if (el) {
      if (el.clientWidth) width.value = Math.max(el.clientWidth, 225);
      top.value = el.scrollTop;
      bottom.value = el.scrollTop + el.clientHeight - AXIS_HEIGHT;
    }
  };
  const resize = (s: { width: number }) => {
    width.value = Math.max(s.width, 225);
    seen();
  };
  watch(chart, seen, { flush: 'post' });
  const below = computed(() => placed.value.filter((r) => r.y > bottom.value).length);
  const near = computed(() =>
    placed.value.filter((r) => r.y + r.height >= top.value - 200 && r.y < bottom.value + 200)
  );
  const drawRows = (list: ProjectRow[]) =>
    graphs.draw(list, { base: display.value.base, scale: scale.value, display: own.value, settings: settings.value });
  watch(
    [() => near.value.map((r) => r.row.observationId).join(), scale, own, graphs.engine],
    () => {
      if (graphs.engine.value && !exporting.value)
        void drawRows(near.value.map((r) => r.row)).catch(p.report);
    },
    { immediate: true }
  );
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
  const svg = ref<SVGSVGElement>();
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
    closed,
    toggle,
    scroller,
    top,
    bottom,
    seen,
    resize,
    below,
    down,
    svg,
    download,
    exporting,
    zoom,
    zoomed: computed(() => range.value !== null),
  };
}
