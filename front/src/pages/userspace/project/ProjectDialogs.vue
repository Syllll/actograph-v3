<template>
  <q-dialog
    :model-value="!!editor"
    class="actograph-dialog"
    :persistent="saving"
    @update:model-value="editor = undefined"
  >
    <DDialogCard
      v-if="editor"
      :title="$t('projects.' + (editor.mode === 'add' ? 'toProject' : editor.mode))"
      size="md"
      :cancel-label="$t('dialogs.cancel')"
      :submit-label="$t('projects.' + (editor.mode === 'edit' ? 'save' : editor.mode + 'Submit'))"
      :submit-disable="loading || saving || invalid"
      @cancel="!saving && (editor = undefined)"
      @submit="submit"
    >
      <q-spinner v-if="loading" />
      <template v-else>
        <template v-if="editor.mode !== 'add'">
          <q-input
            v-model="form.name"
            maxlength="256"
            dense
            outlined
            autofocus
            :label="$t('projects.name')"
            class="q-mb-md"
          />
          <q-input
            v-model="form.description"
            maxlength="10000"
            autogrow
            dense
            outlined
            :label="$t('projects.description')"
            class="q-mb-md"
          />
        </template>
        <template v-if="editor.mode !== 'edit'">
          <div class="field-label">{{ target?.name || $t('projects.choices') }}</div>
          <div class="field-hint">{{ $t('projects.hint') }}</div>
          <q-input
            v-if="available.length > 10"
            v-model="search"
            type="search"
            dense
            outlined
            :label="$t('observationsList.searchChronicle')"
            class="q-mb-sm"
          />
          <div v-if="available.length" role="status" class="text-caption q-mb-xs">
            {{ $t('projects.selected', { n: selected.length }) }}
          </div>
          <q-list v-if="choices.length" dense separator bordered class="rounded-borders project-choices">
            <q-item v-for="o in choices" :key="o.id" tag="label">
              <q-item-section side
                ><q-checkbox
                  v-model="form.ids"
                  :aria-label="o.name"
                  :val="o.id"
                  dense
                  color="accent"
                  :disable="o.parcours"
              /></q-item-section>
              <q-item-section
                ><q-item-label>{{ o.name }}</q-item-label
                ><q-item-label caption>{{
                  o.parcours
                    ? messages.PROJECT_PARCOURS
                    : o.unreadable
                    ? $t('projects.unreadableChoice')
                    : projectsOf(o.id)
                        .map((x) => x.name)
                        .join(', ')
                }}</q-item-label>
                <q-item-label v-if="dates.get(o.id)" caption>{{
                  $t('projects.modifiedOn', { date: dates.get(o.id) })
                }}</q-item-label>
                <q-item-label caption class="project-match">{{
                  matches.get(o.id)
                }}</q-item-label></q-item-section
              >
            </q-item>
          </q-list>
          <div v-else>{{ $t(available.length ? 'projects.noResults' : 'projects.none') }}</div>
        </template>
      </template>
    </DDialogCard>
  </q-dialog>
</template>
<script lang="ts">
import { computed, defineComponent, reactive, ref, shallowRef, watch } from 'vue';
import { DDialogCard } from '@lib-improba/components/app/modals';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { projectDuplicateGroups, type Project } from '@actograph/core';
import { OverlapTally, projectChoice, type ProjectChoice } from './overlap';
import { useI18n } from 'vue-i18n';
import { observationService } from '@services/observations/index.service';
import { projectService } from '@services/projects/index.service';
import { editor, useProjects } from 'src/composables/use-projects';
import { projectsOf, notice } from 'src/composables/use-projects/data';
import { confirmDialog } from 'src/utils/dialog-promise';
export default defineComponent({
  components: { DDialogCard },
  setup() {
    const p = useProjects(),
      { t, locale } = useI18n(),
      { quotedList } = useProjectFormat();
    const target = shallowRef<Project>(),
      sources = shallowRef<ProjectChoice[]>([]);
    const form = reactive({ name: '', description: '', ids: [] as number[] });
    const dates = shallowRef(new Map<number, string>());
    const loading = ref(false),
      saving = ref(false);
    const existing = computed(() => target.value?.members.map((m) => m.observationId) ?? []);
    const search = ref('');
    const available = computed(() => sources.value.filter((o) => !existing.value.includes(o.id)));
    const choices = computed(() =>
      available.value.filter((o) => o.name.toLowerCase().includes(search.value.trim().toLowerCase()))
    );
    const selected = computed(() => [...existing.value, ...form.ids]);
    const invalid = computed(
      () =>
        (editor.value?.mode !== 'edit' && selected.value.length > 300) ||
        (editor.value?.mode === 'add' ? !form.ids.length : !form.name.trim())
    );
    watch(editor, async (request) => {
      if (!request) return;
      loading.value = true;
      try {
        const project = request.id ? await projectService.read(request.id) : undefined;
        const list: ProjectChoice[] = [];
        const days = new Map<number, string>();
        if (request.mode !== 'edit') {
          // Protocols alone suffice here. Preview readings only for the chosen members.
          const rows = await observationService.findAllForCurrentUser();
          for (const row of rows) {
            if (row.updatedAt)
              days.set(
                row.id,
                new Date(row.updatedAt).toLocaleDateString(locale.value, { dateStyle: 'medium' })
              );
            list.push(projectChoice(row));
          }
        }
        if (editor.value !== request) return;
        search.value = '';
        dates.value = days;
        sources.value = list;
        target.value = project;
        form.name = project?.name ?? '';
        form.description = project?.description ?? '';
        form.ids = available.value.filter((o) => o.id === request.preset && !o.parcours).map((o) => o.id);
        if (list.some((o) => o.id === request.preset && o.parcours))
          p.report(new Error('PROJECT_PARCOURS'));
      } catch (e) {
        if (editor.value === request) {
          p.report(e);
          editor.value = undefined;
        }
      } finally {
        if (editor.value === request) loading.value = false;
      }
    });
    const selectedSources = computed(() =>
      sources.value.filter(
        (o) =>
          selected.value.includes(o.id) &&
          !o.parcours &&
          !o.unreadable &&
          !target.value?.members.find((m) => m.observationId === o.id)?.secondOf
      )
    );
    // Counted once per selection: each choice is compared with the others by tallies.
    const matches = computed(() => {
      const tally = new OverlapTally();
      for (const o of selectedSources.value) tally.add(o);
      const chosen = new Set(selectedSources.value.map((o) => o.id));
      const result = new Map<number, string>();
      for (const o of choices.value) {
        const included = chosen.has(o.id);
        if (o.parcours || o.unreadable || selectedSources.value.length - (included ? 1 : 0) < 1) continue;
        const { same, common, differences } = tally.overlap(o, included);
        result.set(
          o.id,
          same
            ? t('projects.same')
            : common.length && common.length === o.items.length && differences.length
            ? t('projects.nearlySame', {
                names:
                  differences.slice(0, 4).join(', ') +
                  (differences.length > 4 ? ' +' + (differences.length - 4) : ''),
              })
            : common.length
            ? t('projects.common', { names: common.join(', ') })
            : t('projects.different')
        );
      }
      return result;
    });
    async function submit() {
      if (invalid.value || saving.value) return;
      saving.value = true;
      try {
        const fields = { name: form.name.trim(), description: form.description.trim() };
        if (form.ids.length) {
          const { duplicates, sources } = await projectService.preview(selected.value);
          const names = (ids: number[]) =>
            quotedList(ids.map((id) => sources.find((o) => o.id === id)?.name ?? ''));
          const secondary = new Set(
            target.value?.members.filter((m) => m.secondOf).map((m) => m.observationId)
          );
          const conflicts = duplicates.filter(
            (d) =>
              !secondary.has(d.sourceId) &&
              !secondary.has(d.mergedId) &&
              [d.sourceId, d.mergedId].some((id) => form.ids.includes(id))
          );
          if (
            conflicts.length &&
            !(await confirmDialog({
              title: t('projects.dupTitle'),
              message: [
                ...projectDuplicateGroups(conflicts).map((g) =>
                  g.kind === 'same'
                    ? t('projects.dupSameNames', { names: names(g.ids) })
                    : t('projects.dupInsideNames', { name: names([g.into]), names: names(g.ids) })
                ),
                t('projects.dupCount'),
              ].join('\n\n'),
              style: 'white-space: pre-line',
              cancel: t('dialogs.cancel'),
              ok: t('projects.addSubmit'),
            }))
          )
            return;
        }
        if (!target.value) {
          if (!(await p.leave())) return;
          const created = await projectService.create({ ...fields, add: form.ids });
          await p.refresh();
          await p.open(created.id, 'project_chronicles');
        } else if (
          !(await p.save(editor.value?.mode === 'edit' ? fields : { add: form.ids }, target.value))
        )
          return;
        else if (editor.value?.mode === 'add') notice(t('projects.addedTo', form.ids.length));
        editor.value = undefined;
      } catch (e) {
        p.report(e);
      } finally {
        saving.value = false;
      }
    }
    return {
      editor,
      form,
      invalid,
      loading,
      saving,
      target,
      search,
      available,
      selected,
      choices,
      projectsOf,
      messages: p.messages,
      matches,
      dates,
      submit,
    };
  },
});
</script>
<style lang="scss" scoped>
.field-label {
  font-weight: 500;
  margin-bottom: 4px;
}
.field-hint {
  font-size: 0.75rem;
  color: var(--text-muted);
  margin-bottom: 6px;
}
.project-match {
  color: var(--text-strong);
}
.project-choices {
  max-height: min(320px, 42vh);
  overflow: auto;
}
</style>
