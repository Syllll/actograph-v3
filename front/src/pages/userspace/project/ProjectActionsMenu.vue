<template>
  <q-btn
    flat
    round
    dense
    size="sm"
    icon="more_vert"
    :aria-label="$t('projects.menuLabel', { name: project.name })"
    @click.stop
    @keydown.enter.stop
    @keydown.space.stop
  >
    <q-menu @click.stop
      ><q-list dense>
        <q-item v-for="item in items" :key="item.key" clickable v-close-popup @click="item.run()">
          <q-item-section avatar><q-icon :name="item.icon" /></q-item-section
          ><q-item-section>{{ $t('projects.' + item.key) }}</q-item-section>
        </q-item>
      </q-list></q-menu
    >
  </q-btn>
</template>
<script lang="ts">
import { defineComponent, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectService, type Summary } from '@services/projects/index.service';
import { editor, useProjects } from 'src/composables/use-projects';
import { current, notice } from 'src/composables/use-projects/data';
import { askDialog, confirmDialog } from 'src/utils/dialog-promise';
export default defineComponent({
  props: { project: { type: Object as PropType<Summary>, required: true } },
  setup(props) {
    const p = useProjects(),
      { t } = useI18n();
    async function act(copy: boolean) {
      try {
        const project = await projectService.read(props.project.id);
        if (copy) {
          const name = await askDialog<string>({
            title: t('projects.copy'),
            message: t('projects.copyInfo'),
            prompt: {
              model: t('projects.copyName', { name: project.name.slice(0, 240) }),
              type: 'text',
              isValid: (v: string) => !!v.trim() && v.length <= 256,
            },
            cancel: t('dialogs.cancel'),
          });
          if (!name) return;
          const result = await projectService.copy(project, name.trim());
          await p.open(result.id);
        } else {
          if (
            !(await confirmDialog({
              title: t('projects.remove'),
              message: t('projects.confirm', { name: project.name }),
              cancel: t('dialogs.cancel'),
              ok: { color: 'negative', label: t('chronicleActions.deleteConfirm') },
            }))
          )
            return;
          await projectService.remove(project);
          if (project.id === current.value?.id) p.forget();
          notice(t('projects.deleted'));
        }
        await p.refresh();
      } catch (e) {
        p.report(e);
      }
    }
    return {
      items: [
        {
          key: 'add',
          icon: 'mdi-playlist-plus',
          run: () => (editor.value = { mode: 'add', id: props.project.id }),
        },
        {
          key: 'edit',
          icon: 'mdi-pencil-outline',
          run: () => (editor.value = { mode: 'edit', id: props.project.id }),
        },
        { key: 'copy', icon: 'mdi-content-duplicate', run: () => act(true) },
        { key: 'export', icon: 'mdi-download', run: () => p.exportProject(props.project) },
        { key: 'remove', icon: 'delete_outline', run: () => act(false) },
      ],
    };
  },
});
</script>
