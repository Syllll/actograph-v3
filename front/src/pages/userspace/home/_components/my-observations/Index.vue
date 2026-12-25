<template>
  <div class="my-observations fit column">
    <component :is="compactWorkspace ? 'div' : QScrollArea" class="col">
      <ChronicleListStatus
        v-if="state.failed || !state.recentObservations.length"
        :loading="state.loading"
        :failed="state.failed"
        @retry="methods.fetchRecent()"
      />
      <q-list dense separator>
        <q-item
          v-for="obs in state.recentObservations"
          :key="obs.id"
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
            <q-item-label class="text-weight-medium" :class="{ 'text-weight-bold': methods.isActive(obs.id) }">
              {{ obs.name }}
            </q-item-label>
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
      </q-list>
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
          {{ $t('observationsList.totalCount', { count: state.totalCount }) }}
        </div>
      </div>
    </div>

    <AllChroniclesDialog
      v-model="state.showAllDialog"
      @selected="methods.onChronicleSelected"
    />
  </div>
</template>

<script lang="ts">
import { compactWorkspace } from 'src/composables/use-drawer';
import { QScrollArea } from 'quasar';
import { defineComponent, reactive, watch, computed, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAppResume } from 'src/composables/use-app-resume';
import { observationService } from '@services/observations/index.service';
import { IObservation } from '@services/observations/interface';
import { useObservation } from 'src/composables/use-observation';
import { useLeaveRecording } from 'src/composables/use-leave-recording';
import { useChronicleNavigation } from 'src/composables/use-chronicle-navigation';
import { useRelativeDay } from 'src/composables/use-relative-day';
import AllChroniclesDialog from './AllChroniclesDialog.vue';
import ChronicleListStatus from './ChronicleListStatus.vue';
import ChronicleActionsMenu from './ChronicleActionsMenu.vue';
import ChronicleTypeChip from 'src/components/chronicle-type/ChronicleTypeChip.vue';
import { deletingObservationIds, externalChangeRevision, observationDeletionRevision, isObservationDeleted } from 'src/utils/observation-mutation-guard';

const MAX_RECENT_ITEMS = 8;

export default defineComponent({
  name: 'MyObservations',
  components: {
    AllChroniclesDialog,
    ChronicleActionsMenu,
    ChronicleListStatus,
    ChronicleTypeChip,
  },
  setup() {
    const observation = useObservation();
    const { isRecording, leaveRecording } = useLeaveRecording();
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
          const response = await observationService.findWithPagination({
            limit: MAX_RECENT_ITEMS,
            offset: 0,
            orderBy: 'updatedAt',
            order: 'DESC',
          });
          if (generation !== fetchGeneration) return;
          state.failed = false;
          state.recentObservations = response.results.filter((obs) => !isObservationDeleted(obs.id));
          state.totalCount = Math.max(0, response.count - (response.results.length - state.recentObservations.length));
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
          if (!await leaveRecording()) return;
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

    return {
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

  .observation-item :deep(.q-item__label--caption) {
    color: var(--text-muted);
  }
}
</style>
