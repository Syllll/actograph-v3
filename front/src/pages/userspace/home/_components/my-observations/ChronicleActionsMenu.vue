<template>
  <q-btn
    flat
    round
    dense
    size="sm"
    icon="more_vert"
    :aria-label="$t('chronicleActions.menuLabel', { name: observation.name })"
    :loading="actions.deletingObservationIds.has(observation.id)"
    :disable="actions.deletingObservationIds.size > 0"
    @click.stop
    @keydown.enter.stop
    @keydown.space.stop
  >
    <q-menu @click.stop>
      <q-list dense>
        <slot name="before" />
        <q-item clickable v-close-popup data-testid="copy-chronicle" @click.stop="copy">
          <q-item-section avatar><q-icon name="mdi-content-duplicate" /></q-item-section>
          <q-item-section>{{ $t('chronicleActions.copyMenu') }}</q-item-section>
        </q-item>
        <q-item
          v-if="isOpenChronicle"
          clickable
          v-close-popup
          data-testid="change-type"
          @click.stop="requestChronicleTypeChange"
        >
          <q-item-section avatar><q-icon name="mdi-swap-horizontal" /></q-item-section>
          <q-item-section>{{ $t('chronicleTypes.change') }}</q-item-section>
        </q-item>
        <q-item v-if="chosen" clickable v-close-popup @click.stop="remove">
          <q-item-section avatar><q-icon name="mdi-folder-remove-outline" /></q-item-section>
          <q-item-section>{{ $t('projects.detach') }}</q-item-section>
        </q-item>
        <q-item :clickable="!parcours" :disable="parcours" v-close-popup @click.stop="toProject">
          <q-item-section avatar><q-icon name="mdi-folder-plus-outline" /></q-item-section>
          <q-item-section
            >{{ $t(owners.length ? 'projects.another' : 'projects.toProject') }}
            <q-item-label v-if="parcours" caption>{{ $t('projects.parcoursNoProject') }}</q-item-label>
          </q-item-section>
        </q-item>
        <q-item clickable v-close-popup @click.stop="actions.deleteObservation(observation)">
          <q-item-section avatar><q-icon name="delete_outline" color="negative" /></q-item-section>
          <q-item-section>{{ $t('chronicleActions.deleteMenu') }}</q-item-section>
        </q-item>
      </q-list>
    </q-menu>
  </q-btn>
</template>

<script lang="ts">
import { computed, defineComponent, PropType } from 'vue';
import { projectSource } from '@actograph/core';
import type { IObservation } from '@services/observations/interface';
import { requestChronicleTypeChange } from 'src/chronicle-types/type-change-request';
import { useObservation } from 'src/composables/use-observation';
import { useChronicleActions } from 'src/composables/use-chronicle-actions';
import { editor } from 'src/composables/use-projects';
import { useProjectData, projectsOf, current, summaries, notice } from 'src/composables/use-projects/data';
import { projectService } from '@services/projects/index.service';
import { useI18n } from 'vue-i18n';
import { reconcileProject } from '@actograph/core';
import { removalLoss } from 'src/composables/use-projects/removal';
import { askDialog, confirmDialog } from 'src/utils/dialog-promise';
export default defineComponent({
  name: 'ChronicleActionsMenu',
  props: {
    observation: {
      type: Object as PropType<Pick<IObservation, 'id' | 'name' | 'videoPath'> & Partial<Pick<IObservation, 'meta'>> & { parcours?: boolean }>,
      required: true,
    },
  },
  emits: ['copied'],
  setup(props, { emit }) {
    const { sharedState } = useObservation();
    // La conversion porte sur la chronique ouverte, dont l'état est chargé.
    const isOpenChronicle = computed(() => sharedState.currentObservation?.id === props.observation.id);
    const actions = useChronicleActions();
    const copy = async () => {
      if (await actions.saveAsObservation(props.observation)) emit('copied');
    };
    const { t } = useI18n();
    const { save, report } = useProjectData();
    const owners = computed(() => projectsOf(props.observation.id));
    const chosen = computed(
      () =>
        owners.value.find((p) => p.id === current.value?.id) ??
        (owners.value.length === 1 ? owners.value[0] : null)
    );
    async function remove() {
      const item = chosen.value;
      if (!item) return;
      try {
        const { project, sources } = await projectService.readSources(item.id);
        const loss = removalLoss(reconcileProject(project, sources), props.observation.id);
        const message = [t('projects.keep', { name: item.name }), loss && t(loss)].filter(Boolean).join(' ');
        const sure = await confirmDialog({
          title: t('projects.detach'),
          message,
          cancel: t('dialogs.cancel'),
          ok: { label: t('projects.detachOk'), color: 'negative', noCaps: true },
        });
        if (!sure) return;
        if (await save({ remove: [props.observation.id] }, await projectService.read(item.id)))
          notice(t('projects.detached', { name: props.observation.name }));
      } catch (e) {
        report(e);
      }
    }
    async function toProject() {
      const items = summaries.value
        .filter((p) => !p.observationIds.includes(props.observation.id))
        .map((p) => ({ label: p.name, value: String(p.id) }));
      const id = await askDialog<string>({
        title: t('projects.toProject'),
        message: props.observation.name,
        options: {
          type: 'radio',
          model: items[0]?.value ?? '0',
          items: [...items, { label: t('projects.new'), value: '0' }],
        },
        cancel: t('dialogs.cancel'),
      });
      if (id !== null)
        editor.value = {
          mode: Number(id) ? 'add' : 'create',
          id: Number(id),
          preset: props.observation.id,
        };
    }
    const parcours = computed(() =>
      props.observation.parcours ??
      projectSource({ ...props.observation, items: [] }).parcours
    );
    return {
      parcours,
      owners,
      chosen,
      remove,
      toProject,
      actions,
      copy,
      isOpenChronicle,
      requestChronicleTypeChange,
    };
  },
});
</script>
