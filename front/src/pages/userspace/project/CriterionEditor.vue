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
          :ref="(el: any) => (fields[i] = el)"
          dense
          outlined
          class="col"
          v-model="v.name"
          @keydown.enter.prevent="addValue"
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
import { computed, defineComponent, nextTick, reactive } from 'vue';
import { v4 } from 'uuid';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { projectName, type ProjectCriterion } from '@actograph/core';
import { DDialogCard } from '@lib-improba/components/app/modals';
import { notice, project, useProjectData } from 'src/composables/use-projects/data';
import { confirmDialog } from 'src/utils/dialog-promise';
export default defineComponent({
  components: { DDialogCard },
  props: { id: String, compare: Boolean },
  emits: ['close'],
  setup(props, { emit }) {
    const { t } = useI18n(),
      p = useProjectData(),
      router = useRouter();
    const base = project.value,
      original = base.criteria.find((c) => c.id === props.id);
    const draft = reactive<ProjectCriterion>(
      original
        ? structuredClone(original)
        : { id: v4(), name: '', values: [{ id: v4(), name: '' }, { id: v4(), name: '' }] }
    );
    const fields: { focus?: () => void }[] = [];
    const addValue = async () => {
      if (draft.values.length >= 500) return;
      draft.values.push({ id: v4(), name: '' });
      await nextTick();
      fields[draft.values.length - 1]?.focus?.();
    };
    // A blank new value is dropped on saving. A blank existing one must be deleted on purpose.
    const known = new Set(original?.values.map((v) => v.id));
    const kept = () => draft.values.filter((v) => v.name.trim() || known.has(v.id));
    const invalid = computed(() => {
      const values = kept().map((v) => projectName(v.name));
      return (
        !draft.name.trim() ||
        base.criteria.some((c) => c.id !== draft.id && projectName(c.name) === projectName(draft.name)) ||
        values.includes('') ||
        values.length !== new Set(values).size
      );
    });
    async function submit(remove: boolean) {
      const values = kept();
      if (
        original &&
        (remove || original.values.some((a) => !values.some((v) => a.id === v.id))) &&
        !(await confirmDialog({
          title: remove ? t('projects.removeCriterion') : undefined,
          message: remove ? t('projects.loseCriterion', { name: original.name }) : t('projects.lose'),
          cancel: t('dialogs.cancel'),
          ok: remove ? { label: t('projects.delete'), color: 'negative', noCaps: true } : undefined,
        }))
      )
        return;
      const next = { ...draft, name: draft.name.trim(), values };
      const criteria = base.criteria
        .filter((c) => !remove || c.id !== draft.id)
        .map((c) => (c.id === draft.id ? next : c));
      if (!original) criteria.push(next);
      // The first criterion is created to compare: use it right away.
      const use = !original && (props.compare || !base.criteria.length);
      if (!(await p.save(use ? { criteria, groupBy: next.id } : { criteria }, base))) return;
      emit('close');
      if (original) return;
      // The next step is to give each chronicle a value.
      if (values.length) notice(t('projects.giveValues'));
      if (props.compare) await router.push({ name: 'project_chronicles' });
    }
    return { ...p, draft, fields, adding: !original, addValue, invalid, submit };
  },
});
</script>
