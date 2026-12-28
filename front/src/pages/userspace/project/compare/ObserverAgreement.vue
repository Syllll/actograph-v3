<template>
  <section>
    <h3 v-if="categories.length > 1" class="agree__ask">
      {{ $t('compare.pickCat') }}
    </h3>
    <div class="agree__cats">
      <button
        v-for="c in categories"
        :key="c.key"
        type="button"
        class="agree__cat"
        :aria-pressed="c.key === category"
        @click="$emit('pick', c.key)"
      >
        {{ label(c.key) }}
      </button>
    </div>
    <p v-if="!categories.length">{{ $t('compare.agreeNone') }}</p>
    <div v-if="results.length" aria-live="polite">
      <article v-for="r in results" :key="r.id" class="agree__one">
        <button
          v-if="pairs.length > 1"
          type="button"
          class="agree__who"
          :title="name(r.first)"
          :aria-label="name(r.first)"
          @click="$emit('see', r.first)"
        >
          {{ nameOf(r.first) }}
        </button>
        <p class="agree__say">{{ r.text }}</p>
        <p v-if="r.worst">{{ r.worst }}</p>
        <p v-if="r.onlyOne">
          {{ $t('projects.onlyOne', { names: r.onlyOne }) }}
        </p>
        <p v-if="r.elapsed">{{ $t('projects.alignElapsed') }}</p>
      </article>
    </div>
  </section>
</template>
<script lang="ts">
import { computed, defineComponent, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectAgreement, type ProjectRow } from '@actograph/core';
import { view } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import type { ComparisonWriter } from './sentence';

/** Did two observers of one session record the same thing? Never says who is right. */
export default defineComponent({
  props: {
    pairs: {
      type: Array as PropType<{ first: ProjectRow; second: ProjectRow }[]>,
      required: true,
    },
    category: { type: String, default: '' },
    tolerance: { type: Number, required: true },
    writer: { type: Object as PropType<ComparisonWriter>, required: true },
    nameOf: {
      type: Function as PropType<(id: number) => string>,
      required: true,
    },
  },
  emits: ['pick', 'see'],
  setup(props, { emit }) {
    const { t } = useI18n(),
      { label, name, fd, quotedList } = useProjectFormat();
    // In the order of the protocol.
    const categories = computed(() =>
      view.value.protocol.categories.filter(
        (c) =>
          c.kind === 'continuous' &&
          props.pairs.some(
            ({ first, second }) =>
              first.segments[c.key] && second.segments[c.key]
          )
      )
    );
    // Nothing to choose between when there is only one.
    watch(
      categories,
      ([one, ...others]) => {
        if (one && !others.length && props.category !== one.key)
          emit('pick', one.key);
      },
      { immediate: true }
    );
    const results = computed(() =>
      categories.value
        .filter((c) => c.key === props.category)
        .flatMap((c) =>
          props.pairs.flatMap(({ first, second }) => {
            const found = projectAgreement(
              view.value,
              c.key,
              second.observationId,
              props.tolerance
            );
            if (!found || found.po === null) return [];
            const [top] = found.top,
              cat = label(c.key);
            return [
              {
                id: second.observationId,
                first: first.observationId,
                text: found.diff.length
                  ? t('compare.agree', {
                      cat,
                      v: props.writer.agreement(found.po),
                    })
                  : t('compare.agreeFull', { cat }),
                worst: top
                  ? t(
                      'compare.agreeWorst',
                      {
                        a: label(top.a),
                        b: label(top.b),
                        d: fd(top.duration * 1000),
                        n: top.count,
                      },
                      top.count
                    )
                  : '',
                onlyOne: found.onlyOne.length
                  ? quotedList(found.onlyOne.map((o) => o.name))
                  : '',
                elapsed: found.alignment === 'elapsed',
              },
            ];
          })
        )
    );
    return { categories, results, label, name };
  },
});
</script>
<style lang="scss" scoped>
.agree__ask {
  margin: 0 0 10px;
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.35;
  letter-spacing: normal;
}
.agree__cats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.agree__cat {
  min-height: 40px;
  padding: 0 14px;
  border: 1px solid var(--line);
  border-radius: 20px;
  background: var(--surface);
  color: var(--text-strong);
  font: inherit;
  font-size: 0.875rem;
  cursor: pointer;
  &[aria-pressed='true'] {
    border-color: var(--accent-text);
    box-shadow: inset 0 0 0 1px var(--accent-text);
    font-weight: 600;
  }
}
.agree__one {
  margin-top: 14px;
  p {
    margin: 0 0 6px;
    font-size: 0.875rem;
    color: var(--text-muted);
  }
  & + & {
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
}
.agree__one .agree__say {
  font-size: 1.0625rem;
  font-weight: 600;
  color: var(--text-strong);
}
.agree__who {
  min-height: 32px;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--accent-text);
  text-align: left;
  cursor: pointer;
}
</style>
