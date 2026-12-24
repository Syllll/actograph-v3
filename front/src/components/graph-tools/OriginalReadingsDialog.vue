<template>
  <q-dialog
    ref="dialogRef"
    class="actograph-dialog"
    data-testid="original-readings-dialog"
    :aria-label="t('graphTools.original.title')"
    @hide="onDialogHide"
  >
    <DDialogCard :title="t('graphTools.original.title')" size="xl">
      <div v-if="!snapshot" class="text-body2" role="alert">{{ t('graphTools.original.unreadable') }}</div>
      <template v-else>
        <div class="text-body2">{{ t('graphTools.original.frozenAt', frozenAt) }}</div>
        <div class="text-body2 q-mt-xs" data-testid="original-readings-summary">{{ summary }}</div>
        <div v-if="changed" class="text-caption text-grey-8">{{ t('graphTools.original.modifiedHint') }}</div>
        <q-table
          class="original-readings__table q-mt-md"
          flat
          bordered
          dense
          virtual-scroll
          hide-pagination
          :rows="rows"
          :columns="columns"
          :rows-per-page-options="[0]"
          row-key="index"
        />
      </template>
      <template #actions>
        <DCancelBtn :label="t('graphTools.original.close')" @click="onDialogCancel" />
        <DSubmitBtn
          :label="t('graphTools.original.restore')"
          :disable="!canRestore || !changed"
          data-testid="original-readings-restore"
          @click="onDialogOK('restore')"
        />
      </template>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useDialogPluginComponent, type QTableColumn } from 'quasar';
import { useI18n } from 'vue-i18n';
import { ReadingTypeEnum } from '@actograph/core';
import { DCancelBtn, DDialogCard, DSubmitBtn } from '@lib-improba/components';
import { useAdjustSummaryText } from 'src/composables/graph-tools/use-adjust-summary-text';
import { useOriginalReadings } from 'src/composables/graph-tools/use-original-readings';

const TYPE_KEYS: Record<string, string> = {
  [ReadingTypeEnum.START]: 'readingsUi.readingTypeStart',
  [ReadingTypeEnum.STOP]: 'readingsUi.readingTypeStop',
  [ReadingTypeEnum.PAUSE_START]: 'readingsUi.readingTypePauseStart',
  [ReadingTypeEnum.PAUSE_END]: 'readingsUi.readingTypePauseEnd',
  [ReadingTypeEnum.DATA]: 'readingsUi.readingTypeData',
};

interface OriginalRow {
  index: number;
  type: string;
  name: string;
  instant: string;
  description: string;
  status: string;
}

/**
 * Relevés d'origine en lecture seule, avec ce qu'ils sont devenus. `ok` rend
 * `restore` : l'appelant ouvre la confirmation (`RestoreOriginalDialog`).
 */
export default defineComponent({
  name: 'OriginalReadingsDialog',
  components: { DCancelBtn, DDialogCard, DSubmitBtn },
  emits: [...useDialogPluginComponent.emits],
  setup() {
    const { t, locale } = useI18n();
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    const { snapshot, diff, canRestore } = useOriginalReadings();
    const { formatInstant } = useAdjustSummaryText();

    const frozenAt = computed(() => ({
      date: snapshot.value?.frozenAt.toLocaleDateString(locale.value) ?? '',
      time: snapshot.value?.frozenAt.toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' }) ?? '',
    }));
    const changed = computed(() => diff.value.missing.length > 0 || diff.value.extra.length > 0);
    const summary = computed(() => {
      const counts = { kept: diff.value.kept, missing: diff.value.missing.length, extra: diff.value.extra.length };
      const text = (['kept', 'missing', 'extra'] as const)
        .map((name) => t(`graphTools.original.${name}`, { count: counts[name] }, counts[name]))
        .join(', ');
      return `${text.charAt(0).toLocaleUpperCase(locale.value)}${text.slice(1)}.`;
    });

    const columns = computed<QTableColumn<OriginalRow>[]>(() => [
      { name: 'type', field: 'type', label: t('graphTools.original.colType'), align: 'left' },
      { name: 'name', field: 'name', label: t('graphTools.original.colName'), align: 'left' },
      { name: 'instant', field: 'instant', label: t('graphTools.original.colInstant'), align: 'left' },
      { name: 'description', field: 'description', label: t('graphTools.original.colDescription'), align: 'left' },
      { name: 'status', field: 'status', label: t('graphTools.original.colStatus'), align: 'left' },
    ]);
    const rows = computed<OriginalRow[]>(() => {
      const missing = new Set(diff.value.missing);
      return (snapshot.value?.readings ?? []).map((reading, index) => ({
        index,
        type: TYPE_KEYS[reading.type] ? t(TYPE_KEYS[reading.type]) : reading.type,
        name: reading.name ?? '',
        instant: formatInstant(reading.ms),
        description: reading.description ?? '',
        status: t(missing.has(reading) ? 'graphTools.original.statusMissing' : 'graphTools.original.statusKept'),
      }));
    });

    return {
      t,
      dialogRef,
      onDialogHide,
      onDialogOK,
      onDialogCancel,
      snapshot,
      canRestore,
      frozenAt,
      summary,
      changed,
      columns,
      rows,
    };
  },
});
</script>

<style scoped lang="scss">
.original-readings__table {
  max-height: 50vh;

  :deep(thead tr th) {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--secondary, #fff);
  }
}
</style>
