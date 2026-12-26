<template>
  <q-dialog :model-value="true" @hide="$emit('close')" class="actograph-dialog">
    <DDialogCard
      :title="$t(adding ? 'projects.addCriterion' : 'projects.criterion')"
      :cancel-label="$t('dialogs.cancel')"
      :submit-label="$t('projects.save')"
      :submit-disable="invalid || busy"
      @cancel="$emit('close')"
      @submit="submit(false)"
    >
      <q-input
        outlined
        dense
        autofocus
        v-model="draft.name"
        maxlength="256"
        :label="$t('projects.criterion')"
      />
      <q-btn
        v-for="suggestion in messages.PROJECT_CRITERIA"
        :key="suggestion"
        no-caps
        dense
        flat
        :label="suggestion"
        @click="draft.name = suggestion"
      />
      <div v-for="(v, i) in draft.values" :key="v.id" class="row items-center q-mt-sm">
        <q-input
          dense
          outlined
          class="col"
          v-model="v.name"
          maxlength="256"
          :label="$t('projects.value') + ' ' + (i + 1)"
        />
        <q-btn
          round
          flat
          icon="close"
          :aria-label="$t('projects.removeValue', { name: v.name })"
          @click="draft.values.splice(i, 1)"
        />
      </div>
      <q-btn
        no-caps
        flat
        icon="add"
        :label="$t('projects.addValue')"
        :disable="draft.values.length >= 500"
        @click="addValue"
      />
      <q-btn
        v-if="!adding"
        no-caps
        flat
        color="negative"
        :label="$t('projects.removeCriterion')"
        @click="submit(true)"
      />
    </DDialogCard>
  </q-dialog>
</template>
<script lang="ts">
import { computed, defineComponent, reactive } from 'vue';
import { v4 } from 'uuid';
import { useI18n } from 'vue-i18n';
import { projectName, type ProjectCriterion } from '@actograph/core';
import { DDialogCard } from '@lib-improba/components/app/modals';
import { project, useProjectData } from 'src/composables/use-projects/data';
import { confirmDialog } from 'src/utils/dialog-promise';
export default defineComponent({
  components: { DDialogCard },
  props: { id: String },
  emits: ['close'],
  setup(props, { emit }) {
    const { t } = useI18n(),
      p = useProjectData();
    const base = project.value,
      original = base.criteria.find((c) => c.id === props.id);
    const draft = reactive<ProjectCriterion>(
      original ? structuredClone(original) : { id: v4(), name: '', values: [] }
    );
    const addValue = () => draft.values.push({ id: v4(), name: '' });
    const invalid = computed(() => {
      const values = draft.values.map((v) => projectName(v.name));
      return (
        !draft.name.trim() ||
        base.criteria.some((c) => c.id !== draft.id && projectName(c.name) === projectName(draft.name)) ||
        values.includes('') ||
        values.length !== new Set(values).size
      );
    });
    async function submit(remove: boolean) {
      if (
        original &&
        (remove || original.values.some((a) => !draft.values.some((v) => a.id === v.id))) &&
        !(await confirmDialog({ message: t('projects.lose'), cancel: t('dialogs.cancel') }))
      )
        return;
      const criteria = base.criteria
        .filter((c) => !remove || c.id !== draft.id)
        .map((c) => (c.id === draft.id ? draft : c));
      if (!original) criteria.push(draft);
      if (await p.save({ criteria }, base)) emit('close');
    }
    return { ...p, draft, adding: !original, addValue, invalid, submit };
  },
});
</script>
