<template>
  <section class="pick">
    <button
      v-if="folded && current"
      type="button"
      class="pick__current"
      aria-expanded="false"
      @click="open = true"
    >
      <i
        v-if="colourful"
        class="pick__dot"
        :style="{ background: colorOf(current.code) }"
      />
      <b class="col">{{ label(current.code) }}</b>
      {{ $t('compare.pickOther') }}
      <q-icon name="mdi-chevron-down" size="20px" />
    </button>
    <template v-else>
      <h3>{{ $t('compare.pickCode') }}</h3>
      <p v-if="!current">{{ $t('compare.pickCodeHint') }}</p>
      <div v-for="(set, i) in sets" :key="set.key" class="pick__set">
        <h4 v-if="set.name" :id="'pick-' + i">{{ set.name }}</h4>
        <div
          class="pick__codes"
          role="group"
          :aria-labelledby="set.name ? 'pick-' + i : undefined"
        >
          <button
            v-for="g in set.gaps"
            :key="g.code"
            type="button"
            class="pick__code"
            :aria-pressed="g.code === chosen"
            @click="choose(g.code)"
          >
            <i
              v-if="colourful"
              class="pick__dot"
              :style="{ background: colorOf(g.code) }"
            />{{ label(g.code) }}
            <small v-if="sorted && g.pairs.length">{{ distance(g) }}</small>
          </button>
        </div>
      </div>
      <q-btn
        v-if="sortable"
        flat
        dense
        no-caps
        class="pick__sort"
        :icon="sorted ? 'mdi-format-list-bulleted' : 'mdi-sort'"
        :label="$t(sorted ? 'compare.sortProtocol' : 'compare.sortGap')"
        @click="sorted = !sorted"
      />
      <p v-if="waiting.length && !current">
        {{
          $t('compare.waiting', { names: quotedList(waiting) }, waiting.length)
        }}
        <router-link :to="{ name: 'project_protocol' }">{{
          $t('compare.toWords')
        }}</router-link>
      </p>
    </template>
  </section>
</template>
<script lang="ts">
import { computed, defineComponent, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { sortProjectGaps, type ProjectGap } from '@actograph/core';
import { view } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import type { ComparisonWriter } from './sentence';

/** The user says what to look at. Nothing is chosen or put forward beforehand. */
export default defineComponent({
  props: {
    gaps: { type: Array as PropType<ProjectGap[]>, required: true },
    chosen: { type: String, default: '' },
    writer: { type: Object as PropType<ComparisonWriter>, required: true },
    /** Names that need an answer before they can be compared. */
    waiting: { type: Array as PropType<string[]>, required: true },
    colorOf: {
      type: Function as PropType<(code: string) => string | undefined>,
      required: true,
    },
    /** Little room: the list gives way to the figures once something is chosen. */
    narrow: Boolean,
  },
  emits: ['pick'],
  setup(props, { emit }) {
    const { t } = useI18n(),
      { label, quotedList } = useProjectFormat();
    const sorted = ref(false),
      open = ref(false);
    const sets = computed(() =>
      sorted.value
        ? // Points and times per hour cannot be ranked together.
          [false, true].flatMap((discrete) => {
            const gaps = sortProjectGaps(props.gaps).filter(
              (g) => g.discrete === discrete
            );
            const key = discrete ? 'gapRate' : 'gapTime';
            return gaps.length
              ? [{ key, name: t('compare.' + key), gaps }]
              : [];
          })
        : view.value.protocol.categories.flatMap((c) => {
            const gaps = props.gaps.filter((g) => g.category === c.key);
            return gaps.length ? [{ key: c.key, name: c.name, gaps }] : [];
          })
    );
    return {
      /** Between the two closest values of the most separated groups. */
      distance({ discrete, pairs: [{ distance }] }: ProjectGap) {
        const n = Math.round(distance);
        return discrete
          ? t('compare.gapTimes', { v: props.writer.single(distance, true) })
          : t('compare.gapPoints', { n }, n);
      },
      label,
      quotedList,
      sorted,
      open,
      sets,
      // One colour for all says nothing.
      colourful: computed(
        () => new Set(props.gaps.map((g) => props.colorOf(g.code))).size > 1
      ),
      current: computed(() => props.gaps.find((g) => g.code === props.chosen)),
      folded: computed(
        () => !open.value && (props.narrow || props.gaps.length > 20)
      ),
      sortable: computed(() => props.gaps.some((g) => g.pairs.length)),
      choose(code: string) {
        open.value = false;
        emit('pick', code);
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.pick {
  margin-bottom: 16px;
  p {
    margin: 0 0 8px;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }
  a {
    color: var(--accent-text);
  }
  .pick__dot {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    box-shadow: 0 0 0 1px
      color-mix(in srgb, var(--text-strong) 45%, transparent);
  }
  h3 {
    margin: 0 0 4px;
    font-size: 1rem;
    font-weight: 600;
    line-height: 1.35;
    letter-spacing: normal;
  }
  h4 {
    margin: 10px 0 5px;
    font-size: 0.8125rem;
    font-weight: 500;
    line-height: 1.3;
    letter-spacing: normal;
    color: var(--text-muted);
  }
}
.pick__codes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.pick__code,
.pick__current {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 3px 13px;
  border: 1px solid var(--line);
  border-radius: 20px;
  background: var(--surface);
  color: var(--text-strong);
  font: inherit;
  font-size: 0.875rem;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
  &:hover {
    background: var(--tint);
  }
  &[aria-pressed='true'] {
    border-color: var(--accent-text);
    box-shadow: inset 0 0 0 1px var(--accent-text);
    font-weight: 600;
  }
  @media (pointer: coarse), (max-width: 599px) {
    min-height: 40px;
  }
}
.pick__current {
  width: 100%;
  min-height: 44px;
  border-radius: 10px;
  font-size: 0.8125rem;
  color: var(--text-muted);
  b {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-strong);
  }
}
.pick__code small {
  font-size: 0.75rem;
  font-weight: 400;
  color: var(--text-muted);
}
.pick__sort {
  min-height: 40px;
  margin: 8px 0 4px -4px;
  padding: 0 8px;
  color: var(--accent-text);
}
.pick__sort + p {
  margin-top: 4px;
}
</style>
