<template>
  <div class="my-observations fit column no-wrap">
    <list-filters
      v-model="filter"
      :rows="chronicles"
      :projects="summaries.length"
      class="col-auto q-px-sm q-pb-sm"
    />
    <component :is="compactWorkspace ? 'div' : QScrollArea" class="col">
      <ChronicleListStatus
        v-if="state.failed || !matching"
        :loading="state.loading"
        :failed="state.failed"
        @retry="methods.fetchRecent()"
      />
      <q-list dense separator>
        <template v-for="{ key, project: item, chronicle: obs } in recent" :key="key">
          <q-item
            v-if="item"
            clickable
            :ripple="false"
            class="observation-item"
            :active="current?.id === item.id"
            active-class="active-item"
            @click="projects.open(item.id)"
          >
            <q-item-section side><project-chip icon-only /></q-item-section>
            <q-item-section>
              <q-item-label class="text-weight-medium">{{ item.name }}</q-item-label>
              <q-item-label caption>{{ count(item) }}</q-item-label>
            </q-item-section>
            <q-item-section v-if="!compactWorkspace" side><project-chip /></q-item-section>
            <q-item-section side
              ><q-item-label caption>{{ methods.formatDate(item.updatedAt) }}</q-item-label></q-item-section
            >
            <q-item-section side><ProjectActionsMenu :project="item" /></q-item-section>
          </q-item>
          <q-item
            v-else-if="obs"
            clickable
            :ripple="false"
            @click="methods.loadObservation(obs.id)"
            :active="methods.isActive(obs.id)"
            active-class="active-item"
            class="observation-item"
          >
            <q-item-section side>
              <!-- Avec la puce à libellé à droite, la pastille est décorative pour un lecteur d'écran. -->
              <chronicle-type-chip
                :observation="obs"
                icon-only
                class="q-ma-none"
                :aria-hidden="compactWorkspace ? undefined : 'true'"
              />
            </q-item-section>
            <q-item-section>
              <q-item-label
                class="text-weight-medium"
                :class="{ 'text-weight-bold': methods.isActive(obs.id) }"
              >
                {{ obs.name }}
              </q-item-label>
              <q-item-label v-if="owners(obs.id)" caption
                ><q-icon name="mdi-folder-outline" /> {{ owners(obs.id) }}</q-item-label
              >
            </q-item-section>
            <q-item-section v-if="!compactWorkspace" side>
              <chronicle-type-chip :observation="obs" class="q-ma-none" />
            </q-item-section>
            <q-item-section side>
              <q-item-label caption>{{ methods.formatDate(obs.updatedAt) }}</q-item-label>
            </q-item-section>
            <q-item-section side>
              <ChronicleActionsMenu :observation="obs" />
            </q-item-section>
          </q-item>
        </template>
      </q-list>
      <p v-if="storedCount" class="stored-note" role="note">
        {{ $t('projects.stored', storedCount) }}
        <button type="button" class="stored-note__link" @click="methods.openAllChronicles">
          {{ $t('projects.seeAll') }}
        </button>
      </p>
    </component>

    <div class="col-auto q-pa-sm">
      <div class="row items-center justify-between">
        <q-btn
          flat
          dense
          no-caps
          color="primary"
          :label="viewAllLabel"
          icon="mdi-magnify"
          @click="methods.openAllChronicles"
          class="text-body2"
        />
        <div v-if="!state.failed && !state.loading" class="text-caption text-neutral-high">
          {{
            filter.length
              ? $t('projects.outOf', { n: shownProjects.length + shownChronicles.length, total: matching })
              : $t('observationsList.totalCount', { count: matching })
          }}
        </div>
      </div>
    </div>

    <AllChroniclesDialog
      v-model="state.showAllDialog"
      :initial-filter="filter"
      @selected="methods.onChronicleSelected"
    />
  </div>
</template>

<script lang="ts">
import { compactWorkspace } from 'src/composables/use-drawer';
import { QScrollArea } from 'quasar';
import { defineComponent, reactive, ref, watch, computed, onMounted } from 'vue';
import { resolveChronicleType } from '@actograph/core';
import { useI18n } from 'vue-i18n';
import { useAppResume } from 'src/composables/use-app-resume';
import { catalogue, type Summary } from '@services/projects/index.service';
import { catalogueRows, recentRows } from './catalogue-rows';
import { IObservation } from '@services/observations/interface';
import { useObservation } from 'src/composables/use-observation';
import { useLeaveRecording } from 'src/composables/use-leave-recording';
import { useChronicleNavigation } from 'src/composables/use-chronicle-navigation';
import { useRelativeDay } from 'src/composables/use-relative-day';
import ProjectChip from 'src/pages/userspace/project/ProjectChip.vue';
import ProjectActionsMenu from 'src/pages/userspace/project/ProjectActionsMenu.vue';
import ListFilters from 'src/pages/userspace/project/ListFilters.vue';
import { current, summaries, projectsOf, chronicleCount } from 'src/composables/use-projects/data';
import { useProjects } from 'src/composables/use-projects';
import AllChroniclesDialog from './AllChroniclesDialog.vue';
import ChronicleListStatus from './ChronicleListStatus.vue';
import ChronicleActionsMenu from './ChronicleActionsMenu.vue';
import ChronicleTypeChip from 'src/components/chronicle-type/ChronicleTypeChip.vue';
import {
  deletingObservationIds,
  externalChangeRevision,
  observationDeletionRevision,
  isObservationDeleted,
} from 'src/utils/observation-mutation-guard';

const MAX_RECENT_ITEMS = 8;

export default defineComponent({
  name: 'MyObservations',
  components: {
    ListFilters,
    ProjectChip,
    ProjectActionsMenu,
    AllChroniclesDialog,
    ChronicleActionsMenu,
    ChronicleListStatus,
    ChronicleTypeChip,
  },
  setup() {
    const observation = useObservation();
    const { isRecording } = useLeaveRecording();
    const chronicleNav = useChronicleNavigation();
    const { t, locale } = useI18n();
    const relativeDay = useRelativeDay();

    const state = reactive({
      recentObservations: [] as IObservation[],
      totalCount: 0,
      loading: true,
      failed: false,
      showAllDialog: false,
    });

    const viewAllLabel = computed(() => {
      void locale.value;
      if (!state.failed && state.totalCount > MAX_RECENT_ITEMS) {
        return t('observationsList.viewAllWithCount', {
          count: state.totalCount,
        });
      }
      return t('observationsList.searchChronicle');
    });

    let fetchGeneration = 0;
    const methods = {
      async fetchRecent(options?: { silent?: boolean }) {
        const generation = ++fetchGeneration;
        const silent = options?.silent === true;
        if (!silent) {
          state.loading = true;
        }
        try {
          const rows = await catalogue('updatedAt', undefined, () => generation === fetchGeneration);
          if (generation !== fetchGeneration) return;
          state.failed = false;
          state.recentObservations = rows.filter((obs) => !isObservationDeleted(obs.id));
          state.totalCount = state.recentObservations.length;
        } catch {
          if (generation === fetchGeneration) state.failed = true;
        } finally {
          if (generation === fetchGeneration) {
            state.loading = false;
          }
        }
      },

      async loadObservation(id: number) {
        if (deletingObservationIds.size) return;
        // La chronique enregistrée est déjà ouverte : la recharger couperait la séance.
        const alreadyRecording = isRecording() && observation.sharedState.currentObservation?.id === id;
        if (!alreadyRecording) {
          if (!(await projects.leave())) return;
          await observation.methods.loadObservation(id);
        }
        // Une chronique dont l'interface a sa propre page d'arrivée s'y ouvre (choix fait par la navigation).
        if (observation.sharedState.currentObservation?.id === id) await chronicleNav.openPreferredScreen();
      },

      openAllChronicles() {
        state.showAllDialog = true;
      },

      async onChronicleSelected(id: number) {
        state.showAllDialog = false;
        await methods.loadObservation(id);
      },

      isActive(id: number): boolean {
        return observation.sharedState.currentObservation?.id === id;
      },

      formatDate(val: Date | string | undefined): string {
        return relativeDay(val);
      },
    };

    onMounted(() => {
      void projects.refresh();
      methods.fetchRecent();
    });

    watch(observationDeletionRevision, (revision, previous) => {
      state.recentObservations = state.recentObservations.filter((obs) => !isObservationDeleted(obs.id));
      state.totalCount = Math.max(0, state.totalCount - (revision - previous));
      void methods.fetchRecent();
    });

    watch(externalChangeRevision, () => {
      void methods.fetchRecent({ silent: true });
    });

    useAppResume(() => {
      methods.fetchRecent({ silent: true });
    });

    watch(
      () => observation.sharedState.loading,
      (newVal) => {
        if (!newVal) {
          methods.fetchRecent();
        }
      }
    );

    const projects = useProjects();
    const filter = ref<string[]>([]);
    const shownProjects = computed(() =>
      !filter.value.length || filter.value.includes('project') ? summaries.value : []
    );
    const chronicles = computed(() => catalogueRows(state.recentObservations, observation.sharedState.currentObservation));
    const kept = computed(() =>
      chronicles.value.filter(
        (o) => !filter.value.length || filter.value.includes(resolveChronicleType(o))
      )
    );
    // « Tout » leaves out the chronicles already stored in a project. Filters and search keep them.
    const stored = computed(() =>
      filter.value.length ? [] : kept.value.filter((o) => projectsOf(o.id).length)
    );
    const shownChronicles = computed(() => {
      const hidden = new Set(stored.value.map((o) => o.id));
      return kept.value.filter((o) => !hidden.has(o.id)).slice(0, MAX_RECENT_ITEMS);
    });
    const recent = computed(() => recentRows(shownProjects.value, shownChronicles.value));
    const matching = computed(() => shownProjects.value.length + kept.value.length);
    const owners = (id: number) =>
      projectsOf(id)
        .map((p) => p.name)
        .join(', ');
    const count = (item: Summary) => chronicleCount((key, n) => t(key, n), item);
    return {
      current,
      summaries,
      filter,
      shownProjects,
      shownChronicles,
      recent,
      chronicles,
      matching,
      storedCount: computed(() => stored.value.length),
      owners,
      projects,
      count,
      compactWorkspace,
      QScrollArea,
      state,
      viewAllLabel,
      methods,
    };
  },
});
</script>

<style lang="scss" scoped>
.my-observations {
  .observation-item {
    overflow-wrap: anywhere;
    border-radius: 0.25rem;
    color: var(--text-strong);
    transition: background 0.15s ease;
    min-height: 40px;
    padding-top: 4px;
    padding-bottom: 4px;

    &:hover {
      background: var(--button-rest-bg);
    }
  }

  /* Quasar $primary is unset → Material blue on .q-item--active. Match drawer .active. */
  .observation-item.active-item {
    color: var(--accent-text);
    background: var(--button-rest-bg);
    box-shadow: inset 3px 0 0 var(--accent);
  }

  .stored-note {
    margin: 8px 12px;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }
  .stored-note__link {
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    font-weight: 600;
    color: var(--accent-text);
    cursor: pointer;
    text-decoration: underline;
  }

  .observation-item :deep(.q-item__label--caption) {
    color: var(--text-muted);
  }
}
</style>
