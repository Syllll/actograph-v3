<template>
  <!-- Une barre par groupe (la moyenne), un point par chronique. -->
  <div class="group-bars" :class="{ 'group-bars--bare': bare, 'group-bars--dense': dense }">
    <div v-if="!noLegend" class="group-bars__legend">
      <span><i class="bar" />{{ $t('projects.mean') }}</span
      ><span><i class="dot" />{{ $t('projects.dot') }}</span>
    </div>
    <!-- Read before the figures it explains. -->
    <p v-if="firstPartial && !noLegend" class="group-bars__legend group-bars__legend--fraction" data-testid="fraction-legend">
      {{ fractionText(firstPartial) }}
    </p>
    <template v-for="part in long ? ['top', 'list', 'bottom'] : ['top', 'list']" :key="part">
      <div v-if="part === 'list'" role="list">
        <div v-for="row in rows" :key="row.code" class="group-bars__row" role="listitem">
          <div v-if="!bare" class="group-bars__name">
            {{ label(row.code) }}
            <template v-if="!many">
              <small v-if="partial(row.groups[0])" class="group-bars__fraction" :title="fractionText(row.groups[0])"
                >{{ row.groups[0].n }}/{{ row.groups[0].size }}</small
              >
            </template>
            <div v-if="row.own" class="group-bars__note">{{ $t('projects.noEquivalent') }}</div>
          </div>
          <div class="group-bars__lines">
            <div v-for="g in row.groups" :key="g.key ?? 0" class="group-bars__line">
              <span v-if="many" class="group-bars__group" :title="group(g.key)"
                ><span class="group-bars__label">{{ group(g.key) }}</span>
                <small v-if="partial(g)" class="group-bars__fraction" :title="fractionText(g)"
                  >{{ g.n }}/{{ g.size }}</small
                ></span
              >
              <small
                v-else-if="bare && partial(g)"
                class="group-bars__fraction group-bars__fraction--bare"
                :title="fractionText(g)"
                >{{ g.n }}/{{ g.size }}</small
              >
              <div
                class="group-bars__track"
                role="group"
                :aria-label="label(row.code) ?? group(g.key)"
                :style="{ backgroundSize: grid + ' 100%' }"
              >
                <div
                  v-if="g.mean != null"
                  class="group-bars__bar"
                  :style="{ width: pos(g.mean), background: color(row.code) ?? 'var(--control)' }"
                />
                <button
                  v-for="v in points(row, g)"
                  :key="v.id"
                  type="button"
                  class="group-bars__dot"
                  :data-id="v.id"
                  :tabindex="stop(row.code, g) === v.id ? 0 : -1"
                  :style="{ left: pos(v.value) }"
                  :aria-label="`${name(v.id)} : ${v.text}`"
                  aria-haspopup="dialog"
                  @focus="active[lineKey(row.code, g)] = v.id"
                  @keydown="move($event, g, v.id)"
                  @pointerenter="hover($event, v)"
                  @pointerleave="point?.hover()"
                  @click="point?.ask(at($event, v))"
                />
              </div>
              <span class="group-bars__figures">
                <span class="group-bars__value">{{ g.mean == null ? UNDEFINED_VALUE : format(g.mean) }}</span>
                <span v-if="beside" class="group-bars__beside">{{ besideMean(row, g) }}</span>
              </span>
            </div>
          </div>
        </div>
      </div>
      <!-- The scale. Read aloud, every point already says its own value. -->
      <div v-else class="group-bars__row group-bars__axis" :class="'group-bars__axis--' + part" aria-hidden="true">
        <div v-if="!bare" class="group-bars__name" />
        <div class="group-bars__line">
          <span v-if="many" class="group-bars__group" />
          <small v-else-if="bare && firstPartial" class="group-bars__fraction group-bars__fraction--bare"
            >{{ firstPartial.n }}/{{ firstPartial.size }}</small
          >
          <div class="group-bars__track">
            <span v-for="v in ticks" :key="v" class="group-bars__tick" :style="{ left: pos(v) }">{{
              tick(v)
            }}</span>
          </div>
          <span class="group-bars__figures">
            <span class="group-bars__value">{{ beside && part === 'top' ? $t('projects.meanShort') : '' }}</span>
            <span v-if="beside" class="group-bars__beside">{{ part === 'top' ? besideTitle : '' }}</span>
          </span>
        </div>
      </div>
    </template>
    <group-point ref="point" @open="p.openChronicle($event, 'user_statistics')" />
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, reactive, ref, watch, type PropType } from 'vue';
import type { ProjectAnalysis } from '@actograph/core';
import GroupPoint, { type Point } from './GroupPoint.vue';
import { axisTicks, type AxisUnit } from './axis';
import { useProjects } from 'src/composables/use-projects';
import { useProjectFormat, UNDEFINED_VALUE } from 'src/composables/use-projects/format';
import { useI18n } from 'vue-i18n';
type Groups = ProjectAnalysis['lines'][number]['rates'];
type Group = Groups[number];
type Line = {
  code: string;
  groups: Groups;
  own?: boolean;
  /** Another figure for the same chronicles: how long, beside how much. */
  beside?: Groups;
};
type Shown = { id: number; value: number; text: string };
/** Above this many lines, the scale is written again below them. */
const LONG = 12;
export default defineComponent({
  components: { GroupPoint },
  props: {
    rows: { type: Array as PropType<Line[]>, required: true },
    format: { type: Function as PropType<(v: number) => string>, required: true },
    unit: { type: String as PropType<AxisUnit>, default: 'number' },
    /** Writes the second figure, of which `besideTitle` is the name. */
    beside: Function as PropType<(v: number) => string>,
    besideTitle: String,
    bare: Boolean,
    noLegend: Boolean,
    /** What « 3/5 » means here. */
    fraction: { type: String, default: 'projects.fraction' },
  },
  setup(props) {
    const { t, locale } = useI18n();
    const formats = useProjectFormat();
    const max = computed(() =>
      props.rows.reduce(
        (a, r) => r.groups.reduce((b, g) => g.values.reduce((c, v) => Math.max(c, v.value ?? 0), b), a),
        1e-9
      )
    );
    const ticks = computed(() => axisTicks(max.value, props.unit));
    const pos = (v: number) => (v / max.value) * 100 + '%';
    const tick = (v: number) => {
      if (props.unit === 'time') return v ? formats.fd(v, v % 60000 !== 0) : '0';
      return props.unit === 'percent'
        ? (v / 100).toLocaleString(locale.value, { style: 'percent', maximumFractionDigits: 2 })
        : formats.dec(v, 3);
    };
    const besideOf = (row: Line, g: Group) => row.beside?.find((x) => x.key === g.key);
    const besideMean = (row: Line, g: Group) => {
      const mean = besideOf(row, g)?.mean;
      return mean == null || !props.beside ? UNDEFINED_VALUE : props.beside(mean);
    };
    const values = (g: Group) =>
      g.values.flatMap((v) => (v.value === null ? [] : [{ id: v.observationId, value: v.value }]));
    const points = (row: Line, g: Group): Shown[] => {
      const others = new Map(
        props.beside ? besideOf(row, g)?.values.map((v) => [v.observationId, v.value]) : []
      );
      return values(g).map((v) => {
        const other = others.get(v.id);
        const text = props.format(v.value);
        return { ...v, text: other == null || !props.beside ? text : `${text} (${props.beside(other)})` };
      });
    };
    const point = ref<{ hover: (point?: Point) => void; ask: (point: Point) => void }>();
    const at = (e: Event, v: Shown): Point => ({
      id: v.id,
      el: e.currentTarget as HTMLElement,
      name: formats.name(v.id),
      text: v.text,
    });
    // A finger opens the menu, which says the same thing.
    const hover = (e: PointerEvent, v: Shown) => {
      if (e.pointerType === 'mouse') point.value?.hover(at(e, v));
    };
    // A point that is redrawn elsewhere never says that the mouse left it.
    watch(
      () => props.rows,
      () => point.value?.hover()
    );
    const partial = (g?: { n: number; size: number }) => !!g && g.n !== g.size;
    const fractionText = (g: { n: number; size: number }) =>
      t(props.fraction, { n: g.n, size: g.size }, g.n);
    // One tab stop per line: the arrow keys move from one point to the next.
    const active = reactive<Record<string, number>>({});
    const lineKey = (code: string, g: Group) => code + '|' + (g.key ?? '');
    const stop = (code: string, g: Group) => {
      const list = values(g);
      return (list.find((v) => v.id === active[lineKey(code, g)]) ?? list[0])?.id;
    };
    function move(e: KeyboardEvent, g: Group, id: number) {
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(e.key)) return;
      const list = values(g).sort((a, b) => a.value - b.value);
      const now = list.findIndex((v) => v.id === id);
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
          ? list.length - 1
          : Math.min(list.length - 1, Math.max(0, now + (e.key === 'ArrowRight' ? 1 : -1)));
      e.preventDefault();
      const button = (e.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>(
        `[data-id="${list[next].id}"]`
      );
      button?.focus();
    }
    return {
      p: useProjects(),
      ...formats,
      UNDEFINED_VALUE,
      many: computed(() => props.rows.some((r) => r.groups.some((g) => g.key !== null))),
      // With many groups a line must stay short: ten and twenty of them are read at a glance.
      dense: computed(() => props.rows.some((r) => r.groups.length > 6)),
      firstPartial: computed(() => props.rows.flatMap((r) => r.groups).find(partial)),
      long: computed(() => props.rows.reduce((n, r) => n + r.groups.length, 0) > LONG),
      ticks,
      tick,
      grid: computed(() => (ticks.value.length > 1 ? pos(ticks.value[1]) : '100%')),
      pos,
      points,
      besideMean,
      point,
      at,
      hover,
      partial,
      fractionText,
      active,
      lineKey,
      stop,
      move,
    };
  },
});
</script>
<style lang="scss" scoped>
.group-bars__row {
  display: grid;
  grid-template-columns: 150px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
}
.group-bars--bare .group-bars__row {
  grid-template-columns: 1fr;
  border: 0;
}
.group-bars__name {
  font-size: 0.875rem;
  font-weight: 500;
}
.group-bars__note {
  font-size: 0.75rem;
  font-weight: 400;
  color: var(--text-muted);
}
.group-bars__line {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 24px;
}
.group-bars__group {
  width: 150px;
  flex: none;
  display: flex;
  align-items: baseline;
  white-space: nowrap;
  font-size: 0.8125rem;
  color: var(--text-muted);
}
// On one line: the full name is in the tooltip.
.group-bars__label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.group-bars__fraction {
  display: inline-block;
  margin-left: 4px;
  font-size: 0.7rem;
  font-weight: 400;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  cursor: help;
}
.group-bars__fraction--bare {
  flex: none;
  margin-left: 0;
}
.group-bars__legend--fraction {
  margin: 0 0 6px;
  padding-top: 0;
}
.group-bars__track {
  position: relative;
  flex: 1;
  height: 16px;
  // One line per step of the scale: the width of a step is set on the element.
  background: linear-gradient(to right, var(--line) 1px, transparent 1px) 0 0 / 100% 100%;
  margin-right: 6px;
}
.group-bars__bar {
  height: 100%;
  border-radius: 0 4px 4px 0;
}
.group-bars__dot {
  position: absolute;
  top: 50%;
  width: 11px;
  height: 11px;
  margin: -5.5px 0 0 -5.5px;
  padding: 0;
  border-radius: 50%;
  border: 2px solid #1f2937;
  background: #fff;
  cursor: pointer;
  opacity: 0.92;
  // A 29 px target around the point (the border is not part of the box that inset uses).
  &::after {
    content: '';
    position: absolute;
    inset: -11px;
  }
  &:hover {
    z-index: 2;
    background: var(--accent);
  }
}
.group-bars__axis {
  padding: 0;
  .group-bars__line {
    margin: 0;
    min-height: 20px;
  }
  .group-bars__track {
    height: 16px;
    background: none;
  }
  .group-bars__value,
  .group-bars__beside {
    font-size: 0.75rem;
    font-weight: 400;
    color: var(--text-muted);
  }
  // Keeps its place, shows nothing.
  .group-bars__fraction {
    visibility: hidden;
  }
}
.group-bars__axis--bottom {
  border: 0;
}
.group-bars__tick {
  position: absolute;
  transform: translateX(-50%);
  white-space: nowrap;
  font-size: 0.75rem;
  line-height: 16px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  &:first-child {
    transform: none;
  }
}
.group-bars__figures {
  display: flex;
  flex: none;
  gap: 10px;
}
.group-bars__beside {
  width: 92px;
  text-align: right;
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
}
.group-bars__value {
  width: 92px;
  white-space: nowrap;
  flex: none;
  text-align: right;
  font-size: 0.875rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.group-bars__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  padding: 2px 0 6px;
  font-size: 0.75rem;
  color: var(--text-muted);
  i {
    display: inline-block;
    margin-right: 6px;
  }
  .bar {
    width: 18px;
    height: 8px;
    background: var(--control);
    border-radius: 0 3px 3px 0;
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    border: 2px solid var(--text-strong);
    vertical-align: -1px;
  }
}
// Many groups: shorter lines, names on one line (the full name is in the tooltip).
.group-bars--dense {
  .group-bars__row {
    grid-template-columns: 1fr;
    gap: 4px;
  }
  .group-bars__line {
    min-height: 22px;
    margin-block: 2px;
  }
  .group-bars__group {
    width: 180px;
  }
  .group-bars__track {
    height: 12px;
  }
}
@media (max-width: 699px) {
  .group-bars__row {
    grid-template-columns: 1fr;
    gap: 2px;
  }
  // The name of a group has the whole width above its bar: it is never cut in the middle of a word.
  .group-bars__line {
    flex-wrap: wrap;
    gap: 0 10px;
  }
  .group-bars__group {
    flex: 1 0 100%;
    width: auto;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .group-bars--dense .group-bars__group {
    flex: none;
    width: 110px;
    white-space: normal;
  }
  .group-bars--dense .group-bars__label {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }
  .group-bars__axis .group-bars__name,
  .group-bars__axis .group-bars__group {
    display: none;
  }
  .group-bars--dense .group-bars__axis .group-bars__group {
    display: block;
  }
  // One above the other: the bar keeps its width.
  .group-bars__figures {
    flex-direction: column;
    gap: 0;
  }
  .group-bars__value,
  .group-bars__beside {
    width: 84px;
    font-size: 0.8125rem;
    line-height: 1.35;
  }
}
.group-bars__dot:focus-visible {
  outline: 3px solid var(--accent);
  z-index: 3;
}
.group-bars__line {
  margin-block: 4px;
}
</style>
