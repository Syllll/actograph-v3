<template>
  <div class="state-ranges column no-wrap" data-test="state-ranges">
    <div class="row items-center q-mb-xs">
      <q-btn
        dense
        flat
        no-caps
        color="accent"
        icon="add"
        :label="t('rangesUi.add')"
        data-test="state-ranges-add"
        @click="$emit('add')"
      />
    </div>

    <div v-if="rows.length === 0" class="text-grey-7 q-pa-md" data-test="state-ranges-empty">
      {{ t('rangesUi.empty') }}
    </div>

    <q-markup-table v-else flat dense bordered separator="horizontal" class="state-ranges__table">
      <thead>
        <tr>
          <th class="text-left">{{ t('rangesUi.category') }}</th>
          <th class="text-left">{{ t('rangesUi.observable') }}</th>
          <th class="text-left">{{ t('rangesUi.start') }}</th>
          <th class="text-left">{{ t('rangesUi.end') }}</th>
          <th class="text-right">{{ t('rangesUi.duration') }}</th>
          <th class="state-ranges__actions" />
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in rows"
          :key="row.range.id"
          class="state-ranges__row cursor-pointer"
          data-test="state-ranges-row"
          @dblclick="$emit('edit', row.range)"
        >
          <td class="text-left">
            <div>{{ row.range.categoryName }}</div>
            <div v-if="row.group" class="text-caption text-grey-7">{{ row.group }}</div>
          </td>
          <td class="text-left">
            <span v-if="row.color" class="state-ranges__swatch" :style="{ backgroundColor: row.color }" />
            {{ row.range.observableName }}
          </td>
          <td class="text-left state-ranges__time">{{ row.start }}</td>
          <td class="text-left state-ranges__time">
            <span v-if="row.end">{{ row.end }}</span>
            <span v-else class="text-grey-7 text-italic">{{ t('rangesUi.ongoing') }}</span>
          </td>
          <td class="text-right state-ranges__time">{{ row.duration }}</td>
          <td class="state-ranges__actions text-right">
            <q-btn flat round dense size="sm" icon="edit" :aria-label="t('rangesUi.edit')"
              data-test="state-ranges-edit" @click.stop="$emit('edit', row.range)" />
            <q-btn flat round dense size="sm" icon="delete" :aria-label="t('rangesUi.delete')"
              data-test="state-ranges-delete" @click.stop="$emit('delete', row.range)" />
          </td>
        </tr>
      </tbody>
    </q-markup-table>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { getRangeDuration, type CategoryStateRanges, type StateRange } from '@actograph/core';
import { formatRangeTime, type RangeTimeKind } from './range-time-text';

/**
 * Liste des plages (catégorie et groupe, observable, début, fin, durée).
 * Composant d'affichage : les actions sont émises, l'appelant les traite.
 */
export default defineComponent({
  name: 'StateRangesTable',
  props: {
    categories: { type: Array as PropType<CategoryStateRanges[]>, required: true },
    timeKind: { type: String as PropType<RangeTimeKind>, default: 'calendar' },
    timeZone: { type: String, required: true },
    durationOrigin: { type: Date as PropType<Date | null>, default: null },
    /** Durée d'une plage ; `range` permet une différence civile entre ses deux dates. */
    formatDuration: {
      type: Function as PropType<(ms: number, range?: { start: Date; end: Date }) => string>,
      required: true,
    },
    /** Couleur d'un observable (pastille), facultative. */
    colorOf: {
      type: Function as PropType<(categoryId: string, observableName: string) => string | null | undefined>,
      default: null,
    },
  },
  emits: ['add', 'edit', 'delete'],
  setup(props) {
    const { t } = useI18n();
    const options = computed(() => ({
      kind: props.timeKind,
      timeZone: props.timeZone,
      durationOrigin: props.durationOrigin,
    }));

    const rows = computed(() => {
      const order = new Map(props.categories.map((category, index) => [category.categoryId, index]));
      const groups = new Map(props.categories.map((category) => [category.categoryId, category.group]));
      return props.categories
        .flatMap((category) => category.ranges)
        .sort((a: StateRange, b: StateRange) => a.start.getTime() - b.start.getTime() ||
          (order.get(a.categoryId) ?? 0) - (order.get(b.categoryId) ?? 0))
        .map((range) => {
          const duration = getRangeDuration(range);
          return {
            range,
            group: groups.get(range.categoryId) ?? null,
            color: props.colorOf?.(range.categoryId, range.observableName) ?? null,
            start: formatRangeTime(range.start, options.value),
            end: range.end ? formatRangeTime(range.end, options.value) : '',
            duration: duration === null || !range.end
              ? ''
              : props.formatDuration(duration, { start: range.start, end: range.end }),
          };
        });
    });

    return { t, rows };
  },
});
</script>

<style scoped lang="scss">
.state-ranges__table {
  font-size: 0.85rem;
}

.state-ranges__time {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.state-ranges__actions {
  width: 64px;
  white-space: nowrap;
}

.state-ranges__swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  margin-right: 6px;
  vertical-align: middle;
  background: transparent;
  border: 1px solid rgba(0, 0, 0, 0.2);
}
</style>
