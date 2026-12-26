import { computed, ref, watch, nextTick } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLicense } from 'src/composables/use-license';
import { CHRONOMETER_T0 } from 'src/utils/chronometer.constants';
import { useProjects } from 'src/composables/use-projects';
import { view, project } from 'src/composables/use-projects/data';
import { layout, axis, bounds, position, type Range } from './layout';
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
  const chart = computed(() =>
    layout(view.value, display.value, exporting.value ? new Set() : closed.value, t('projects.unset'))
  );
  const scale = computed(() => axis(width.value, range.value ?? all.value));
  const scroller = ref<HTMLElement>(),
    top = ref(0),
    bottom = ref(700);
  const seen = () => {
    const el = scroller.value;
    if (el) {
      top.value = el.scrollTop;
      bottom.value = el.scrollTop + el.clientHeight;
    }
  };
  const resize = (s: { width: number }) => {
    width.value = Math.max(s.width, 225);
    seen();
  };
  watch(chart, seen, { flush: 'post' });
  const below = computed(
    () => chart.value.blocks.flatMap((g) => g.rows).filter((r) => r.y > bottom.value).length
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
      if (svg.value)
        await exportGraph(
          project.value.name,
          svg.value,
          format,
          view.value.protocol.categories.filter((c) => display.value.categories[c.key]?.visible !== false),
          isStudentAccess.value ? t('licenseUi.studentWatermark') : ''
        );
    } catch (e) {
      p.report(e);
    } finally {
      exporting.value = false;
    }
  }

  return {
    rows,
    hiddenRows,
    scale,
    all,
    shift,
    width,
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
  };
}
