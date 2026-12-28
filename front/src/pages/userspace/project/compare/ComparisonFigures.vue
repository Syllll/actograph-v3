<template>
  <section class="fig">
    <p class="fig__say" aria-live="polite">
      {{ writer.sentence(gap, kind, code) }}
    </p>
    <p class="fig__how">
      {{ $t(ranges ? 'compare.dots' : 'compare.dotsOne') }}
    </p>
    <div class="fig__sides" :class="{ 'fig__sides--compact': compact }">
      <div v-for="s in gap.sides" :key="s.key ?? ''" class="side">
        <b class="side__name" :title="s.name ?? ''">{{ s.name }}</b>
        <dot-strip
          class="side__dots"
          :values="dotsOf(s)"
          :max="max"
          :color="color"
          :mean="mean ? s.mean : undefined"
          :picked="picked"
          :label="(s.name ?? '') + ', ' + writer.spanOf(s, gap.discrete)"
          :text-of="
            (d) => name(d.id) + ', ' + writer.valueOf(d.value, gap.discrete)
          "
          @pick="pick"
        />
        <span class="side__range"
          >{{
            compact
              ? writer.span(s, gap.discrete)
              : writer.spanOf(s, gap.discrete)
          }}<small v-if="mean">{{
            $t('compare.meanIs', { v: writer.single(s.mean, gap.discrete) })
          }}</small></span
        >
      </div>
      <div class="side side--scale" aria-hidden="true">
        <span /><span class="side__dots"
          ><span>{{ writer.single(0, gap.discrete) }}</span
          ><span>{{ writer.single(max, gap.discrete) }}</span></span
        >
      </div>
    </div>
    <p v-if="pickedText" class="fig__picked" role="status">
      <span class="col" :title="name(picked)">{{ pickedText }}</span>
      <q-btn
        flat
        dense
        no-caps
        class="q-px-sm"
        :label="$t('compare.seeGraph')"
        @click="$emit('see', picked)"
      />
    </p>
    <p v-for="text in absent" :key="text" class="fig__note">{{ text }}</p>
    <div class="fig__acts">
      <slot />
      <q-btn
        flat
        no-caps
        :label="$t(mean ? 'compare.meanHide' : 'compare.mean')"
        @click="mean = !mean"
      />
    </div>
    <section v-if="mark" class="mark">
      <h3>{{ $t('compare.mark') }}</h3>
      <p>{{ mark.text }}</p>
      <ul v-if="mark.lines.length">
        <li
          v-for="line in whole ? mark.lines : mark.lines.slice(0, 3)"
          :key="line"
        >
          {{ line }}
        </li>
      </ul>
      <details v-for="g in mark.groups" :key="g.text">
        <summary>{{ g.text }}</summary>
        <ul>
          <li v-for="line in g.lines" :key="line">{{ line }}</li>
        </ul>
      </details>
      <q-btn
        v-if="mark.lines.length > 3 && !whole"
        flat
        dense
        no-caps
        class="q-px-sm"
        :label="$t('compare.markMore', { n: mark.lines.length })"
        @click="whole = true"
      />
      <p>{{ $t('compare.markNote') }}</p>
      <details>
        <summary>{{ $t('compare.why') }}</summary>
        <p>{{ $t('compare.whyText') }}</p>
        <ol>
          <li v-for="key in ['whySize', 'whyAbove', 'whyDistance']" :key="key">
            {{ $t('compare.' + key) }}
          </li>
        </ol>
        <p>{{ $t('compare.whyException') }}</p>
      </details>
    </section>
  </section>
</template>
<script lang="ts">
import { computed, defineComponent, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectGap, ProjectGapSide, ProjectKind } from '@actograph/core';
import { view } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import DotStrip from './DotStrip.vue';
import { dotScale } from './dots';
import type { ComparisonWriter } from './sentence';

/** The figures of the observable the user chose: they come first, then a point of reference. */
export default defineComponent({
  components: { DotStrip },
  props: {
    gap: { type: Object as PropType<ProjectGap>, required: true },
    kind: { type: String as PropType<ProjectKind>, required: true },
    writer: { type: Object as PropType<ComparisonWriter>, required: true },
    color: { type: String, default: undefined },
    nameOf: {
      type: Function as PropType<(id: number, group?: string) => string>,
      required: true,
    },
    /** The graphs are in view: a dot leads straight to its own. */
    beside: Boolean,
  },
  emits: ['see'],
  setup(props, { emit }) {
    const { t } = useI18n(),
      { label, name, quotedList } = useProjectFormat();
    const mean = ref(false),
      whole = ref(false),
      picked = ref(0);
    const code = computed(() => label(props.gap.code) ?? '');
    watch(
      () => props.gap.code,
      () => {
        picked.value = 0;
        whole.value = false;
      }
    );
    /** Who has no figure, and why. Never zero for what could not be observed. */
    const absent = computed(() => {
      const { gap, nameOf } = props;
      const say = (key: string, ids: number[], cat: string) =>
        ids.length
          ? [
              t(
                'compare.noCat',
                { names: quotedList(ids.map((id) => nameOf(id))), cat },
                ids.length
              ),
            ]
          : [];
      const groups: string[] = [],
        category: number[] = [],
        observable: number[] = [];
      for (const { name, items } of view.value.groups) {
        const without = items.filter((r) => !r.metrics[gap.code]);
        if (without.length === items.length) groups.push(name ?? '');
        else
          for (const r of without)
            (r.segments[gap.category] ? observable : category).push(
              r.observationId
            );
      }
      const names = groups.length > 1 ? quotedList(groups) : groups[0];
      return [
        ...(groups.length
          ? [t('compare.absent', { names, code: code.value }, groups.length)]
          : []),
        ...say('category', category, label(gap.category) ?? ''),
        ...say('observable', observable, code.value),
      ];
    });
    return {
      mean,
      whole,
      picked,
      code,
      name: (id: number) => name(id) ?? '',
      absent,
      /** At least one group shows two figures. */
      ranges: computed(() => {
        const { gap, writer } = props;
        return gap.sides.some(
          (s) =>
            writer.single(s.min, gap.discrete) !==
            writer.single(s.max, gap.discrete)
        );
      }),
      compact: computed(() => props.gap.sides.length > 3),
      max: computed(() =>
        dotScale(
          Math.max(...props.gap.sides.map((s) => s.max)),
          props.gap.discrete
        )
      ),
      mark: computed(() => props.writer.landmark(props.gap, props.nameOf)),
      dotsOf: (s: ProjectGapSide) =>
        s.values.map((v) => ({ id: v.observationId, value: v.value })),
      pickedText: computed(() => {
        for (const s of props.gap.sides) {
          const found = s.values.find((v) => v.observationId === picked.value);
          if (found)
            return (
              props.nameOf(picked.value) +
              ', ' +
              props.writer.valueOf(found.value, props.gap.discrete)
            );
        }
        return '';
      }),
      pick(id: number) {
        picked.value = id;
        if (props.beside) emit('see', id);
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.fig {
  p {
    margin: 0;
  }
}
.fig .fig__say {
  font-size: 1.125rem;
  font-weight: 600;
  line-height: 1.4;
}
.fig .fig__how {
  margin: 8px 0 12px;
  font-size: 0.75rem;
  color: var(--text-muted);
}
.side {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 10px;
  margin-bottom: 6px;
  font-size: 0.875rem;
}
.side__name {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.side__range {
  grid-area: 1 / 2;
  text-align: right;
  font-variant-numeric: tabular-nums;
  small {
    display: block;
    font-size: 0.75rem;
    color: var(--text-muted);
  }
}
.side__dots {
  grid-area: 2 / 1 / auto / -1;
}
.side--scale {
  margin: -6px 0 0;
  font-size: 0.6875rem;
  color: var(--text-muted);
  .side__dots {
    display: flex;
    justify-content: space-between;
  }
}
// Many groups: one line each.
.fig__sides--compact {
  display: grid;
  grid-template-columns: minmax(70px, max-content) minmax(110px, 1fr) max-content;
  gap: 0 10px;
  align-items: center;
  .side {
    display: contents;
  }
  .side__name {
    max-width: 130px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.8125rem;
    font-weight: 500;
  }
  .side__range {
    grid-area: auto / 3;
    font-size: 0.8125rem;
    text-align: left;
  }
  .side__dots {
    grid-area: auto / 2;
  }
}
.fig .fig__picked {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  padding: 2px 2px 2px 10px;
  border-radius: 8px;
  background: var(--tint);
  font-size: 0.875rem;
  .q-btn {
    min-height: 40px;
    color: var(--accent-text);
  }
}
.fig .fig__note {
  margin-top: 8px;
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.fig__acts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 14px 0 0;
  :deep(.q-btn) {
    min-height: 40px;
  }
}
.mark {
  margin-top: 18px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  font-size: 0.8125rem;
  color: var(--text-muted);
  h3 {
    margin: 0 0 4px;
    font-size: 0.8125rem;
    font-weight: 600;
    line-height: 1.4;
    letter-spacing: normal;
  }
  p {
    margin: 0 0 6px;
  }
  h3 + p {
    color: var(--text-strong);
  }
  ul,
  ol {
    margin: 0 0 6px;
    padding-left: 18px;
    color: var(--text-strong);
  }
  details[open] > summary {
    list-style-type: disclosure-open;
  }
  summary {
    display: list-item;
    list-style: disclosure-closed inside;
    padding: 7px 0;
    cursor: pointer;
  }
}
</style>
