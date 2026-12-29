<template>
  <!-- Une barre par groupe (la moyenne), un point par chronique. -->
  <div class="group-bars" :class="{ 'group-bars--bare': bare, 'group-bars--dense': dense }" role="list">
    <div v-if="legendFirst && !noLegend" class="group-bars__legend group-bars__legend--first">
      <span><i class="bar" />{{ $t('projects.mean') }}</span
      ><span><i class="dot" />{{ $t('projects.dot') }}</span>
    </div>
    <!-- Read before the figures it explains. -->
    <p v-if="firstPartial && !noLegend" class="group-bars__legend group-bars__legend--fraction" data-testid="fraction-legend">
      {{ fractionText(firstPartial) }}
    </p>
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
          <div class="group-bars__track" role="group" :aria-label="label(row.code) ?? group(g.key)">
            <div
              v-if="g.mean != null"
              class="group-bars__bar"
              :style="{ width: pos(g.mean), background: color(row.code) }"
            />
            <button
              v-for="v in points(g)"
              :key="v.observationId"
              type="button"
              class="group-bars__dot"
              :data-id="v.observationId"
              :tabindex="stop(row.code, g) === v.observationId ? 0 : -1"
              :style="{ left: pos(v.value) }"
              :aria-label="`${name(v.observationId)} : ${format(v.value)}`"
              @focus="active[lineKey(row.code, g)] = v.observationId"
              @keydown="move($event, g, v.observationId)"
            >
              <q-tooltip v-if="!$q.platform.has.touch && menuOpen !== v.observationId" :delay="100"
                >{{ name(v.observationId) }} : {{ format(v.value) }}</q-tooltip
              >
              <q-menu
                anchor="top middle"
                self="bottom middle"
                @show="menuOpen = v.observationId"
                @hide="menuOpen = null"
                ><div class="q-pa-sm row items-center no-wrap q-gutter-sm">
                  <div>
                    <div class="text-weight-medium">{{ name(v.observationId) }}</div>
                    <div class="text-caption">{{ format(v.value) }}</div>
                  </div>
                  <q-btn
                    v-close-popup
                    flat
                    dense
                    no-caps
                    color="accent"
                    :label="$t('projects.open')"
                    @click="p.openChronicle(v.observationId, 'user_statistics')"
                  /></div
              ></q-menu>
            </button>
          </div>
          <span class="group-bars__value">{{ g.mean == null ? UNDEFINED_VALUE : format(g.mean) }}</span>
        </div>
      </div>
    </div>
    <div v-if="!legendFirst && !noLegend" class="group-bars__legend">
      <span><i class="bar" />{{ $t('projects.mean') }}</span
      ><span><i class="dot" />{{ $t('projects.dot') }}</span>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, reactive, ref, type PropType } from 'vue';
import type { ProjectAnalysis } from '@actograph/core';
import { useProjects } from 'src/composables/use-projects';
import { useProjectFormat, UNDEFINED_VALUE } from 'src/composables/use-projects/format';
import { useI18n } from 'vue-i18n';
type Groups = ProjectAnalysis['lines'][number]['rates'];
type Line = { code: string; groups: Groups; own?: boolean };
export default defineComponent({
  props: {
    rows: { type: Array as PropType<Line[]>, required: true },
    format: { type: Function as PropType<(v: number) => string>, required: true },
    bare: Boolean,
    noLegend: Boolean,
    /** The legend above the bars, when nothing else introduces them. */
    legendFirst: Boolean,
  },
  setup(props) {
    const { t } = useI18n();
    const max = computed(() =>
      props.rows.reduce(
        (a, r) => r.groups.reduce((b, g) => g.values.reduce((c, v) => Math.max(c, v.value ?? 0), b), a),
        1e-9
      )
    );
    const points = (g: Groups[number]) =>
      g.values.flatMap((v) => (v.value === null ? [] : [{ ...v, value: v.value }]));
    const partial = (g?: { n: number; size: number }) => !!g && g.n !== g.size;
    const fractionText = (g: { n: number; size: number }) =>
      t('projects.fraction', { n: g.n, size: g.size });
    // One tab stop per line: the arrow keys move from one point to the next.
    const active = reactive<Record<string, number>>({});
    const lineKey = (code: string, g: Groups[number]) => code + '|' + (g.key ?? '');
    const stop = (code: string, g: Groups[number]) => active[lineKey(code, g)] ?? points(g)[0]?.observationId;
    function move(e: KeyboardEvent, g: Groups[number], id: number) {
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(e.key)) return;
      const list = points(g).sort((a, b) => a.value - b.value);
      const at = list.findIndex((v) => v.observationId === id);
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
          ? list.length - 1
          : Math.min(list.length - 1, Math.max(0, at + (e.key === 'ArrowRight' ? 1 : -1)));
      e.preventDefault();
      const button = (e.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>(
        `[data-id="${list[next].observationId}"]`
      );
      button?.focus();
    }
    return {
      p: useProjects(),
      ...useProjectFormat(),
      UNDEFINED_VALUE,
      many: computed(() => props.rows.some((r) => r.groups.some((g) => g.key !== null))),
      // With many groups a line must stay short: ten and twenty of them are read at a glance.
      dense: computed(() => props.rows.some((r) => r.groups.length > 6)),
      firstPartial: computed(() => props.rows.flatMap((r) => r.groups).find(partial)),
      pos: (v: number) => (v / max.value) * 100 + '%',
      points,
      partial,
      fractionText,
      active,
      lineKey,
      stop,
      move,
      menuOpen: ref<number | null>(null),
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
.group-bars__legend--first {
  padding: 2px 0 6px;
}
.group-bars__track {
  position: relative;
  flex: 1;
  height: 16px;
  background: linear-gradient(to right, var(--line) 1px, transparent 1px) 0 0 / 25% 100%;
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
  gap: 16px;
  padding-top: 10px;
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
  .group-bars__value {
    width: 82px;
    font-size: 0.8125rem;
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
