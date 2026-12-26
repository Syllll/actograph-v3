<template>
  <!-- Une barre par groupe (la moyenne), un point par chronique. -->
  <div class="group-bars" :class="{ 'group-bars--bare': bare }" role="list">
    <div v-for="row in rows" :key="row.code" class="group-bars__row" role="listitem">
      <div v-if="!bare" class="group-bars__name">
        {{ label(row.code) }}
        <div v-if="row.own" class="group-bars__note">{{ $t('projects.own') }}</div>
      </div>
      <div class="group-bars__lines">
        <div v-for="g in row.groups" :key="g.key ?? 0" class="group-bars__line">
          <span v-if="many" class="group-bars__group ellipsis"
            >{{ group(g.key) }} <small v-if="g.n !== g.size">{{ g.n }}/{{ g.size }}</small></span
          >
          <div class="group-bars__track">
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
              :style="{ left: pos(v.value) }"
              :aria-label="`${name(v.observationId)} : ${format(v.value)}`"
            >
              <q-tooltip v-if="!$q.platform.has.touch" :delay="100"
                >{{ name(v.observationId) }} : {{ format(v.value) }}</q-tooltip
              >
              <q-menu anchor="top middle" self="bottom middle"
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
          <span class="group-bars__value">{{ g.mean == null ? '-' : format(g.mean) }}</span>
        </div>
      </div>
    </div>
    <div v-if="!noLegend" class="group-bars__legend">
      <span><i class="bar" />{{ $t('projects.mean') }}</span
      ><span><i class="dot" />{{ $t('projects.dot') }}</span>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import type { ProjectAnalysis } from '@actograph/core';
import { useProjects } from 'src/composables/use-projects';
import { useProjectFormat } from 'src/composables/use-projects/format';
type Groups = ProjectAnalysis['lines'][number]['rates'];
type Line = { code: string; groups: Groups; own?: boolean };
export default defineComponent({
  props: {
    rows: { type: Array as PropType<Line[]>, required: true },
    format: { type: Function as PropType<(v: number) => string>, required: true },
    bare: Boolean,
    noLegend: Boolean,
  },
  setup(props) {
    const max = computed(() =>
      props.rows.reduce(
        (a, r) => r.groups.reduce((b, g) => g.values.reduce((c, v) => Math.max(c, v.value ?? 0), b), a),
        1e-9
      )
    );
    return {
      p: useProjects(),
      ...useProjectFormat(),
      many: computed(() => props.rows.some((r) => r.groups.some((g) => g.key !== null))),
      pos: (v: number) => (v / max.value) * 100 + '%',
      points: (g: Groups[number]) =>
        g.values.flatMap((v) => (v.value === null ? [] : [{ ...v, value: v.value }])),
    };
  },
});
</script>
<style lang="scss" scoped>
.group-bars__row {
  display: grid;
  grid-template-columns: 170px minmax(0, 1fr);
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
  width: 76px;
  flex: none;
  font-size: 0.8125rem;
  color: var(--text-muted);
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
  &::after {
    content: '';
    position: absolute;
    inset: -8px -3px;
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
@media (max-width: 699px) {
  .group-bars__row {
    grid-template-columns: 1fr;
    gap: 2px;
  }
  .group-bars__group {
    width: 62px;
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
.group-bars__group {
  white-space: normal;
  overflow-wrap: anywhere;
}
</style>
