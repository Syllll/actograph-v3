<template>
  <q-dialog
    :model-value="modelValue"
    class="actograph-dialog"
    :persistent="saving"
    :aria-label="$t('compare.orderTitle')"
    @before-show="read"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <DDialogCard
      class="order"
      size="md"
      :title="$t('compare.orderTitle')"
      :cancel-label="$t('compare.cancel')"
      :cancel-disable="saving"
      :submit-label="$t('compare.orderSave')"
      :submit-loading="saving"
      @cancel="$emit('update:modelValue', false)"
      @submit="submit"
    >
      <p class="order__hint">
        {{ $t('compare.orderHint') }}
        <template v-if="project.groupBy">{{
          $t('compare.orderHintGroups')
        }}</template>
      </p>
      <div class="order__sorts">
        <q-btn
          outline
          no-caps
          color="accent"
          icon="mdi-sort-alphabetical-ascending"
          :label="$t('compare.orderByName')"
          @click="sort('Name')"
        />
        <q-btn
          outline
          no-caps
          color="accent"
          icon="mdi-sort-calendar-ascending"
          :label="$t('compare.orderByStart')"
          @click="sort('Start')"
        />
      </div>
      <div class="order__said" role="status">{{ said }}</div>
      <ol ref="list" class="order__list">
        <li v-for="(r, i) in rows" :key="r.observationId">
          <span class="order__text">
            <b>{{ r.source.name }}</b>
            <span>{{ date(r.source) }}</span>
          </span>
          <q-btn
            v-for="b in buttons"
            :key="b.step"
            flat
            round
            :icon="b.icon"
            :data-move="r.observationId + ' ' + b.step"
            :disable="b.step < 0 ? !i : i === rows.length - 1"
            :aria-label="$t(b.label, { name: r.source.name })"
            @click="move(r, b.step)"
          />
        </li>
      </ol>
    </DDialogCard>
  </q-dialog>
</template>
<script lang="ts">
import { computed, defineComponent, nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectRow } from '@actograph/core';
import { DDialogCard } from '@lib-improba/components/app/modals';
import {
  project,
  useProjectData,
  view,
} from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { trackOpenEditor } from 'src/utils/open-editors';
import { byName, byStart, moved, wholeOrder } from './order';

const BUTTONS = [
  { step: -1, icon: 'mdi-arrow-up', label: 'compare.orderUp' },
  { step: 1, icon: 'mdi-arrow-down', label: 'compare.orderDown' },
] as const;
/** The order in which the chronicles of the project are shown. Nothing changes before
 * the user saves it. */
export default defineComponent({
  components: { DDialogCard },
  props: { modelValue: Boolean },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const { t, locale } = useI18n(),
      { save } = useProjectData(),
      { date } = useProjectFormat();
    trackOpenEditor(() => props.modelValue);
    const ids = ref<number[]>([]);
    const said = ref(''),
      saving = ref(false),
      list = ref<HTMLElement>();
    // The other observers follow their reference: they have no line.
    const counted = () => view.value.rows.filter((r) => !r.secondOf);
    const rows = computed(() => {
      const byId = new Map(counted().map((r) => [r.observationId, r]));
      return ids.value.flatMap((id) => byId.get(id) ?? []);
    });
    function read() {
      ids.value = counted().map((r) => r.observationId);
      said.value = '';
    }
    async function move(
      { observationId: id, source }: ProjectRow,
      step: -1 | 1
    ) {
      ids.value = moved(ids.value, id, step);
      said.value = t('compare.orderMoved', {
        name: source.name,
        n: ids.value.indexOf(id) + 1,
        total: ids.value.length,
      });
      await nextTick();
      // The focus follows the line. At one end, only the other button is left.
      const button = (to: number) =>
        list.value?.querySelector<HTMLElement>(
          `[data-move="${id} ${to}"]:not([disabled])`
        );
      (button(step) ?? button(-step))?.focus();
    }
    return {
      project,
      date,
      buttons: BUTTONS,
      rows,
      said,
      saving,
      list,
      read,
      move,
      sort(by: 'Name' | 'Start') {
        ids.value =
          by === 'Name'
            ? byName(rows.value, locale.value)
            : byStart(rows.value);
        said.value = t('compare.orderSorted' + by);
      },
      async submit() {
        if (saving.value) return;
        const chosen = ids.value;
        const same = counted().every((r, i) => r.observationId === chosen[i]);
        saving.value = true;
        try {
          if (
            same ||
            (await save(({ members }) => ({
              order: wholeOrder(members, chosen),
            })))
          )
            emit('update:modelValue', false);
        } finally {
          saving.value = false;
        }
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.order {
  :deep(.q-btn) {
    min-height: 40px;
  }
  :deep(.text-uppercase) {
    text-transform: none !important;
  }
}
.order__hint {
  margin: 0 0 12px;
}
.order__sorts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.order__said {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.order__list {
  margin: 0;
  padding: 0;
  list-style: none;
  li {
    display: flex;
    align-items: center;
    min-height: 52px;
    padding: 4px 0;
    border-top: 1px solid var(--line);
  }
  .q-btn {
    flex: none;
    width: 40px;
    height: 40px;
  }
}
.order__text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
  b {
    font-weight: 600;
  }
  span {
    font-size: 0.8125rem;
    color: var(--text-muted);
  }
}
</style>
