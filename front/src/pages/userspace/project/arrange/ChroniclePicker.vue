<template>
  <div class="picker">
    <q-input
      v-if="items.length > 8"
      v-model="search"
      type="search"
      dense
      outlined
      :label="$t('observationsList.searchChronicle')"
    />
    <div v-if="free.length" class="picker__bar">
      <span role="status">{{
        $t('projects.selected', { n: modelValue.length })
      }}</span>
      <button
        v-if="!parts"
        type="button"
        class="picker__all"
        @click="toggle(free)"
      >
        {{ tickLabel(free) }}
      </button>
    </div>
    <p v-if="!found.length" class="picker__none">
      {{ $t(items.length ? 'projects.noResults' : 'projects.none') }}
    </p>
    <q-virtual-scroll
      v-else
      v-slot="{ item: o }"
      :items="lines"
      :virtual-scroll-item-size="56"
      :virtual-scroll-slice-size="40"
      class="picker__list"
    >
      <div v-if="'part' in o" :key="o.part" class="picker__part">
        <b>{{ $t('compare.' + o.part) }}</b>
        <button
          v-if="o.ids.length"
          type="button"
          class="picker__all"
          :aria-label="tickLabel(o.ids) + ' : ' + $t('compare.' + o.part)"
          @click="toggle(o.ids)"
        >
          {{ tickLabel(o.ids) }}
        </button>
      </div>
      <q-item
        v-else
        :key="o.id"
        tag="label"
        class="picker__row"
        :disable="!!closed(o)"
      >
        <q-item-section side>
          <q-checkbox
            :model-value="modelValue"
            :val="o.id"
            dense
            color="accent"
            :aria-label="o.name"
            :disable="!!closed(o)"
            @update:model-value="$emit('update:modelValue', $event)"
          />
        </q-item-section>
        <q-item-section>
          <q-item-label>{{ o.name }}</q-item-label>
          <q-item-label caption>{{
            [when(o), closed(o), where(o)].filter(Boolean).join(' · ')
          }}</q-item-label>
        </q-item-section>
      </q-item>
    </q-virtual-scroll>
  </div>
</template>
<script lang="ts">
import { computed, defineComponent, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Arrangement, ProjectCandidate } from '@actograph/core';
import { useWhen } from './use-board';

/** Chronicles to tick. None is ticked beforehand, each one says where it is now. */
export default defineComponent({
  props: {
    modelValue: { type: Array as PropType<number[]>, required: true },
    items: { type: Array as PropType<ProjectCandidate[]>, required: true },
    a: { type: Object as PropType<Arrangement>, required: true },
    /** The chronicles without a group apart from the others. */
    parts: Boolean,
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const { t, locale } = useI18n(),
      when = useWhen();
    const search = ref('');
    const closed = (o: ProjectCandidate) =>
      o.parcours
        ? t('projects.parcoursNoProject')
        : o.empty
        ? t('projects.empty')
        : '';
    const placed = (o: ProjectCandidate) => {
      const box = props.a.place[o.id];
      return props.a.boxes.find((b) => b.id === box)?.name;
    };
    // First those waiting for a group, last those that cannot be chosen.
    const rank = (o: ProjectCandidate) =>
      closed(o) ? 3 : placed(o) ? 2 : props.a.place[o.id] === undefined ? 1 : 0;
    const sorted = computed(() =>
      [...props.items].sort(
        (x, y) =>
          rank(x) - rank(y) ||
          x.name.localeCompare(y.name, locale.value, { numeric: true })
      )
    );
    const found = computed(() =>
      sorted.value.filter((o) =>
        o.name.toLowerCase().includes(search.value.trim().toLowerCase())
      )
    );
    const open = (list: ProjectCandidate[]) =>
      list.filter((o) => !closed(o)).map((o) => o.id);
    const free = computed(() => open(found.value));
    const lines = computed(() => {
      if (!props.parts) return found.value;
      const loose = found.value.filter((o) => !placed(o));
      const others = found.value.filter((o) => placed(o));
      return [
        ...(loose.length
          ? [{ part: 'partLoose', ids: open(loose) }, ...loose]
          : []),
        ...(others.length
          ? [{ part: 'partPlaced', ids: open(others) }, ...others]
          : []),
      ];
    });
    const ticked = (ids: number[]) =>
      ids.every((id) => props.modelValue.includes(id));
    return {
      search,
      closed,
      when,
      found,
      free,
      lines,
      /** Only what the search shows is ticked, and the button says so. */
      tickLabel: (ids: number[]) => {
        const key = ticked(ids) ? 'untick' : 'tick';
        return search.value.trim()
          ? t(`compare.${key}Found`, ids.length)
          : t(`compare.${key}All`);
      },
      where: (o: ProjectCandidate) => {
        const name = placed(o);
        if (name) return t('compare.elsewhere', { name });
        if (props.parts || props.a.place[o.id] !== '') return '';
        return t('compare.noBox' + (props.a.kind === 'duo' ? 'Duo' : ''));
      },
      toggle: (ids: number[]) => {
        const shown = new Set(ids);
        const others = props.modelValue.filter((id) => !shown.has(id));
        emit('update:modelValue', ticked(ids) ? others : [...others, ...shown]);
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.picker__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 12px;
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.picker__all {
  min-height: 40px;
  padding: 0 4px;
  border: 0;
  background: none;
  font: inherit;
  font-weight: 600;
  color: var(--accent-text);
  cursor: pointer;
}
.picker__part {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 44px;
  padding: 0 12px;
  background: var(--tint);
}
.picker__none {
  margin: 12px 0;
}
.picker__list {
  max-height: min(380px, 44vh);
  border: 1px solid var(--line);
  border-radius: 8px;
}
.picker__row {
  min-height: 48px;
  padding: 6px 12px;
  overflow-wrap: anywhere;
}
</style>
