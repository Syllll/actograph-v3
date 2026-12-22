<template>
  <q-dialog ref="dialogRef" class="actograph-dialog" @hide="onDialogHide">
    <DDialogCard
      :title="$t('profileUi.applyTitle')"
      size="md"
      :cancelLabel="$t('dialogs.cancel')"
      :submitLabel="state.step === 'explain' ? $t('profileUi.continue') : $t('profileUi.applySubmit')"
      @cancel="onDialogCancel"
      @submit="onSubmit"
    >
      <div v-if="state.step === 'explain'" class="column q-gutter-sm" data-testid="apply-profile-explain">
        <div class="text-body2">{{ $t('profileUi.explainIntro') }}</div>
        <ul class="q-my-none q-pl-lg text-body2">
          <li class="text-weight-medium" data-testid="apply-profile-manual-entry">{{ $t('profileUi.explainManualEntry') }}</li>
          <li>{{ $t('profileUi.explainDates') }}</li>
          <li>{{ $t('profileUi.explainFriezes') }}</li>
          <li>{{ $t('profileUi.explainRanges') }}</li>
          <li>{{ $t('profileUi.explainVocabulary') }}</li>
        </ul>
        <div class="text-body2 text-weight-medium">{{ $t('profileUi.explainNothingDeleted') }}</div>
        <div class="text-caption text-grey-7">{{ $t('profileUi.explainRestore') }}</div>
      </div>

      <div v-else class="column q-gutter-md" data-testid="apply-profile-ends">
        <div class="text-body2">{{ $t('profileUi.endsIntro') }}</div>
        <div v-if="rows.length === 0" class="text-caption text-grey-7">
          {{ $t('profileUi.endsNone') }}
        </div>
        <div v-for="row in rows" :key="row.categoryId" class="column q-gutter-xs">
          <q-select
            :model-value="state.choices[row.categoryId] ?? row.defaultChoice"
            :options="choiceOptions(row)"
            :label="row.categoryName"
            :data-testid="`apply-profile-choice-${row.categoryId}`"
            emit-value
            map-options
            outlined
            dense
            @update:model-value="(value: string) => (state.choices[row.categoryId] = value)"
          />
          <div
            v-if="row.suggestedObservableId && (state.choices[row.categoryId] ?? row.defaultChoice) === row.suggestedObservableId"
            class="text-caption text-grey-7"
          >
            {{ $t('profileUi.endsSuggested', { category: row.categoryName }) }}
          </div>
        </div>
        <div class="text-caption text-grey-7">{{ $t('profileUi.endsRenameHint') }}</div>
        <div>
          <q-btn flat dense no-caps icon="arrow_back" :label="$t('profileUi.back')" @click="state.step = 'explain'" />
        </div>
      </div>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent, PropType, reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDialogPluginComponent } from 'quasar';
import { DDialogCard } from '@lib-improba/components';
import {
  buildApplyProfileRequest,
  STATE_END_CHOICE_NEW,
  STATE_END_CHOICE_NONE,
  type StateEndChoiceRow,
} from 'src/utils/apply-profile-plan';

/**
 * Application du modèle Parcours en deux temps : ce qui change, puis, pour
 * chaque catégorie continue, ce qui terminera ses plages (observable
 * existant, nouvelle fin ou aucune). Renvoie la requête ; rien n'est écrit ici.
 */
export default defineComponent({
  name: 'ApplyProfileDialog',
  components: { DDialogCard },
  props: {
    rows: {
      type: Array as PropType<StateEndChoiceRow[]>,
      required: true,
    },
  },
  emits: [...useDialogPluginComponent.emits],
  setup(props) {
    const { t } = useI18n();
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    const state = reactive({
      step: 'explain' as 'explain' | 'ends',
      choices: {} as Record<string, string>,
    });

    const choiceOptions = (row: StateEndChoiceRow) => [
      { label: t('profileUi.choiceNew'), value: STATE_END_CHOICE_NEW },
      ...row.observables.map((observable) => ({
        label: t('profileUi.choiceExisting', { name: observable.name }),
        value: observable.id,
      })),
      { label: t('profileUi.choiceNone'), value: STATE_END_CHOICE_NONE },
    ];

    const onSubmit = () => {
      if (state.step === 'explain') {
        state.step = 'ends';
        return;
      }
      onDialogOK(buildApplyProfileRequest(props.rows, state.choices));
    };

    return { dialogRef, onDialogHide, onDialogCancel, state, choiceOptions, onSubmit };
  },
});
</script>
