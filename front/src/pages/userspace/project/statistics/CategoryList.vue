<template>
  <graph-segmented
    v-if="sortable"
    v-model="sort"
    small
    density="medium"
    class="self-start"
    :options="sorts"
    :aria-label="$t('projects.sortBy')"
  />
  <!-- A project can have thousands of points: a category is drawn when it comes into view. -->
  <div
    v-for="(c, i) in ordered"
    :key="c.key"
    v-intersection.once="{ handler: seen(c.key), cfg: { rootMargin: '600px' } }"
    :class="{ 'category-wait': !drawn(c.key, i) }"
  >
    <category-panel v-if="drawn(c.key, i)" :cat="c" :sorted="sort === 'gap'" />
    <h2 v-else class="text-h6 q-my-none">{{ c.name }}</h2>
  </div>
</template>
<script lang="ts">
import { computed, defineComponent, reactive, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectCategory } from '@actograph/core';
import { view } from 'src/composables/use-projects/data';
import GraphSegmented from 'src/components/graph-tools/GraphSegmented.vue';
import CategoryPanel from './CategoryPanel.vue';
import { byGap, gapOf } from './gap';
export default defineComponent({
  components: { GraphSegmented, CategoryPanel },
  props: { categories: { type: Array as PropType<ProjectCategory[]>, required: true } },
  setup(props) {
    const { t } = useI18n();
    const sort = ref<'protocol' | 'gap'>('protocol');
    const visible = reactive(new Set<string>());
    const greatest = (c: ProjectCategory) => {
      const codes = new Set(c.codes.map((n) => n.key));
      const gaps = view.value.shared.flatMap((l) =>
        codes.has(l.code) ? gapOf(c.kind === 'continuous' ? l.shares : l.rates) ?? [] : []
      );
      return gaps.length ? Math.max(...gaps) : null;
    };
    const ordered = computed(() => {
      if (sort.value === 'protocol') return props.categories;
      // Points of percentage and times per hour cannot be put in one order.
      const of = (kind: string) => byGap(props.categories.filter((c) => c.kind === kind), greatest);
      return [...of('continuous'), ...of('discrete')];
    });
    return {
      sort,
      ordered,
      sortable: computed(
        () =>
          view.value.groups.length > 1 &&
          (props.categories.length > 1 || (props.categories[0]?.codes.length ?? 0) > 1)
      ),
      sorts: computed(() => [
        { id: 'protocol', icon: '', label: t('projects.byProtocol'), testid: 'category-by-protocol' },
        { id: 'gap', icon: '', label: t('projects.byGap'), testid: 'category-by-gap' },
      ]),
      drawn: (key: string, i: number) => i < 2 || visible.has(key),
      seen: (key: string) => (entry?: IntersectionObserverEntry) => {
        if (!entry?.isIntersecting) return true;
        visible.add(key);
        return false;
      },
    };
  },
});
</script>
<style scoped>
.category-wait {
  min-height: 320px;
}
</style>
