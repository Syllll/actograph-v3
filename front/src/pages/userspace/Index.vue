<template>
  <StandardLayout v-if="!isWeb">
    <ProjectDialogs />
    <template #drawer>
      <Drawer />
    </template>
    <div class="actograph-userspace">
      <router-view v-if="showPage" :key="editorKey" />
      <McpChangeNotice />
      <MiniGraphHost :active="route.name === 'user_observation'" />
    </div>
  </StandardLayout>
  <div v-else-if="resume && resume.phase.value !== 'ready'" class="fit flex flex-center q-pa-md">
    <q-spinner
      v-if="resume.phase.value === 'loading'"
      size="lg"
      :aria-label="$t('homePage.loadingChronicle')"
    />
    <q-banner v-else rounded role="alert">
      {{ $t('web.restoreObservationFailed') }}
      <template #action>
        <q-btn flat no-caps :label="$t('chronicle.home')" @click="resume.abandon" />
        <q-btn
          no-caps
          class="bg-accent-strong text-white"
          :label="$t('miniGraph.retry')"
          @click="resume.restore"
        />
      </template>
    </q-banner>
  </div>
  <template v-else>
    <Drawer />
    <div class="actograph-userspace">
      <router-view v-if="showPage" :key="editorKey" />
      <ReadOnlyObservation />
      <ProjectDialogs />
      <McpChangeNotice />
      <MiniGraphHost :active="route.name === 'user_observation'" />
    </div>
  </template>
</template>

<script lang="ts">
import { current } from 'src/composables/use-projects/data';
import { useProjectContext } from 'src/composables/use-projects';
import { computed, defineComponent } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useObservationSession } from 'src/platform/observation-session';
import { useChronicleTypeChangeDialog } from 'src/chronicle-types/use-type-change-dialog';
import { useObservation } from 'src/composables/use-observation';
import { isWeb } from 'src/platform/runtime';
import { useRecordingClose } from 'src/platform/recording-close';
import ProjectDialogs from 'src/pages/userspace/project/ProjectDialogs.vue';
import ReadOnlyObservation from './observation/ReadOnlyObservation.vue';
import MiniGraphHost from 'src/components/mini-graph/MiniGraphHost.vue';
import StandardLayout from '@lib-improba/components/layouts/standard/Index.vue';
import McpChangeNotice from './_components/mcp/McpChangeNotice.vue';
import Drawer from './_components/drawer/Index.vue';

export default defineComponent({
  components: {
    ProjectDialogs,
    StandardLayout,
    Drawer,
    McpChangeNotice,
    MiniGraphHost,
    ReadOnlyObservation,
  },
  setup() {
    const route = useRoute();
    useProjectContext();
    const observation = useObservation();
    const showPage = computed(() => !!current.value || !String(route.name).startsWith('project_'));
    // Changer de membre ou ouvrir une copie peut garder la même route. L'arbre,
    // les brouillons et les identifiants de l'éditeur appartiennent à une seule chronique.
    const editorKey = computed(() => route.name === 'user_protocol'
      ? observation.sharedState.currentObservation?.id
      : undefined);
    // Seul branchement du changement de type : cette mise en page vit autant que
    // la session, sur toutes les pages et dans les deux versions. Les fenêtres
    // détachées (`/popup/…`) ne la montent pas : la puce n'y est pas cliquable.
    useChronicleTypeChangeDialog();
    if (!isWeb) {
      useRecordingClose();
      return { route, showPage, editorKey, isWeb, resume: null };
    }

    const router = useRouter();
    const resume = useObservationSession(
      String(route.name),
      observation.sharedState,
      observation.methods.loadObservation,
      () => {
        void router.replace({ name: 'user_home' });
      },
      observation.updateTimeFromSource,
      (name) => {
        void router.replace({ name });
      }
    );
    return { route, showPage, editorKey, isWeb, resume };
  },
});
</script>

<style lang="scss">
.actograph-userspace
  :is(
    .project-nav-block,
    .project-header-bar,
    .project-return,
    .active-project,
    .protocol-workspace,
    .statistics-workspace,
    .project-graph
  )
  :focus-visible,
.project-nav-block :focus-visible,
.project-choices :focus-visible {
  outline: 2px solid var(--accent-text);
  outline-offset: -2px;
}
.project-card,
.project-choices,
.project-header-bar {
  overflow-wrap: anywhere;
}
</style>
