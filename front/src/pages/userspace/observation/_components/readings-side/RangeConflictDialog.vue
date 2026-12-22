<template>
  <q-dialog ref="dialogRef" class="actograph-dialog" @hide="onDialogHide">
    <q-card class="range-conflict-dialog" data-test="range-conflict-dialog">
      <q-card-section class="q-pb-none">
        <h5 class="range-conflict-dialog__title q-ma-none">{{ t('rangesUi.conflictTitle') }}</h5>
        <div class="text-body2 q-mt-sm">{{ t(messageKey) }}</div>
      </q-card-section>

      <q-card-section v-if="alternative" class="q-pb-none">
        <q-option-group
          v-model="state.choice"
          :options="choiceOptions"
          type="radio"
          dense
          color="accent"
          data-test="range-conflict-choice"
        />
      </q-card-section>

      <q-card-section class="range-conflict-dialog__columns">
        <div>
          <div class="text-subtitle2 q-mb-xs">{{ t('rangesUi.conflictBefore') }}</div>
          <ul class="range-conflict-dialog__list" data-test="range-conflict-before">
            <li v-for="range in beforeRows" :key="range.key">
              <span class="text-weight-medium">{{ range.observableName }}</span>
              <span class="text-grey-7"> · {{ range.categoryName }}</span><br />
              <span>{{ range.period }}</span>
            </li>
          </ul>
        </div>
        <div>
          <div class="text-subtitle2 q-mb-xs">{{ t('rangesUi.conflictAfter') }}</div>
          <ul class="range-conflict-dialog__list" data-test="range-conflict-after">
            <li v-for="range in afterRows" :key="range.key">
              <span class="text-weight-medium">{{ range.observableName }}</span>
              <span class="text-grey-7"> · {{ range.categoryName }}</span><br />
              <span>{{ range.period }}</span>
            </li>
          </ul>
        </div>
      </q-card-section>

      <q-card-actions align="right" class="q-gutter-md q-px-md q-pb-md">
        <q-btn flat unelevated no-caps rounded :label="t('dialogs.cancel')" data-test="range-conflict-cancel"
          @click="onDialogCancel" />
        <q-btn
          unelevated
          no-caps
          rounded
          color="accent"
          text-color="white"
          :label="t('rangesUi.applyAdjustment')"
          data-test="range-conflict-apply"
          @click="onApplyClick"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent, reactive, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDialogPluginComponent } from 'quasar';
import type { RangeAdjustment, StateRange } from '@actograph/core';
import { formatRangeTime, type RangeTimeKind } from './range-time-text';

/**
 * Aperçu d'un ajustement de plages (avant, après) et accord explicite.
 * Ne lit ni n'écrit aucun état : `ok` renvoie l'ajustement choisi
 * (`adjustment` ou `alternative`) et l'appelant applique ses opérations.
 */
export default defineComponent({
  name: 'RangeConflictDialog',
  props: {
    adjustment: { type: Object as PropType<RangeAdjustment>, required: true },
    /** Variante proposée en second choix (plage englobante raccourcie au lieu d'être découpée). */
    alternative: { type: Object as PropType<RangeAdjustment | null>, default: null },
    timeKind: { type: String as PropType<RangeTimeKind>, default: 'calendar' },
    timeZone: { type: String, required: true },
    durationOrigin: { type: Date as PropType<Date | null>, default: null },
  },
  emits: [...useDialogPluginComponent.emits],
  setup(props) {
    const { t } = useI18n();
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    const state = reactive({ choice: 'adjustment' as 'adjustment' | 'alternative' });

    const chosen = computed(() =>
      state.choice === 'alternative' && props.alternative ? props.alternative : props.adjustment);

    const messageKey = computed(() => `rangesUi.conflictMessage_${chosen.value.kind}`);

    const choiceOptions = computed(() => [
      { label: t('rangesUi.choiceSplit'), value: 'adjustment' },
      { label: t('rangesUi.choiceShorten'), value: 'alternative' },
    ]);

    const timeOptions = computed(() => ({
      kind: props.timeKind,
      timeZone: props.timeZone,
      durationOrigin: props.durationOrigin,
    }));
    const toRows = (ranges: StateRange[], prefix: string) => ranges.map((range, index) => ({
      key: `${prefix}-${index}-${range.id}`,
      observableName: range.observableName,
      categoryName: range.categoryName,
      period: range.end
        ? t('rangesUi.period', {
          start: formatRangeTime(range.start, timeOptions.value),
          end: formatRangeTime(range.end, timeOptions.value),
        })
        : t('rangesUi.periodOpen', { start: formatRangeTime(range.start, timeOptions.value) }),
    }));
    const beforeRows = computed(() => toRows(chosen.value.before, 'before'));
    const afterRows = computed(() => toRows(chosen.value.after, 'after'));

    const onApplyClick = () => onDialogOK(chosen.value);

    return {
      t,
      dialogRef,
      onDialogHide,
      onDialogCancel,
      state,
      messageKey,
      choiceOptions,
      beforeRows,
      afterRows,
      onApplyClick,
    };
  },
});
</script>

<style scoped lang="scss">
.range-conflict-dialog {
  width: min(620px, 94vw);
}

.range-conflict-dialog__title {
  font-size: 1.15rem;
  font-weight: 500;
}

.range-conflict-dialog__columns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.range-conflict-dialog__list {
  margin: 0;
  padding-left: 1.1em;
  line-height: 1.35;

  li + li {
    margin-top: 6px;
  }
}
</style>
