<template>
  <q-dialog v-model="localShow" class="actograph-dialog" @hide="methods.handleHide">
    <q-card class="all-chronicles-dialog column no-wrap">
      <q-card-section class="col-auto row items-center no-wrap q-pb-none">
        <h5 class="all-chronicles-dialog__title q-ma-none">
          {{ $t('observationsList.dialogTitle') }}
        </h5>
        <q-space />
        <q-btn
          icon="mdi-close"
          flat
          round
          dense
          :aria-label="$t('observationsList.close')"
          @click="methods.handleHide"
        />
      </q-card-section>

      <q-card-section class="col-auto q-pb-none">
        <div class="chronicle-filters">
          <q-input
            v-model="state.searchText"
            type="search"
            :maxlength="isWeb ? 510 : undefined"
            dense
            outlined
            :label="$t('projects.search')"
            @update:model-value="methods.handleSearch"
          />
          <q-select
            v-model="state.sortField"
            :options="sortOptions"
            :label="$t('observationsList.sortBy')"
            dense
            outlined
            hide-bottom-space
            color="accent"
            emit-value
            map-options
            @update:model-value="methods.fetchAll()"
          />
        </div>
        <list-filters
          v-model="filter"
          :rows="chronicles"
          :projects="foundProjects.length"
          class="q-mt-sm"
        />
      </q-card-section>

      <q-card-section class="col q-pt-sm scroll" style="min-height: 0">
        <ChronicleListStatus
          v-if="state.loading || state.failed || !shown.length"
          :loading="state.loading"
          :failed="state.failed"
          :filtered="!!state.searchText.trim() || !!filter.length"
          @retry="methods.fetchAll()"
        />
        <q-table
          v-else
          class="fit virtual-table"
          flat
          dense
          :rows="shown"
          :columns="tableColumns"
          row-key="id"
          virtual-scroll
          :virtual-scroll-item-size="52"
          :virtual-scroll-sticky-size-start="40"
          table-style="max-height: 100%"
          :rows-per-page-label="$t('projects.pageSize')"
          :pagination-label="pageLabel"
          :rows-per-page-options="[25, 50, 100]"
          v-model:pagination="pagination"
          :hide-bottom="shown.length <= 25"
          :visible-columns="narrow ? ['name', 'actions'] : undefined"
          @row-click="methods.handleRowClick"
        >
          <template v-slot:body-cell-name="cellProps">
            <q-td :props="cellProps" class="cursor-pointer">
              <div class="row items-center no-wrap">
                <q-icon
                  v-if="methods.isActive(cellProps.row.id)"
                  name="mdi-check-circle"
                  color="accent"
                  size="xs"
                  class="q-mr-sm"
                />
                <button
                  type="button"
                  class="chronicle-name cursor-pointer"
                  :class="{
                    'text-weight-bold all-chronicles-dialog__active-name': methods.isActive(
                      cellProps.row.id
                    ),
                  }"
                >
                  {{ cellProps.row.name }}
                  <span v-if="narrow" class="block text-caption text-neutral-high">
                    {{ cellProps.row.project ? $t('projects.one') : methods.typeLabel(cellProps.row) }} ·
                    {{ methods.formatDate(cellProps.row.updatedAt) }}
                  </span>
                  <span v-if="cellProps.row.project" class="block text-caption text-neutral-high">{{
                    cellProps.row.about
                  }}</span>
                  <span v-else-if="owners(cellProps.row.id)" class="block text-caption text-neutral-high"
                    ><q-icon name="mdi-folder-outline" /> {{ owners(cellProps.row.id) }}</span
                  >
                </button>
              </div>
            </q-td>
          </template>

          <template v-slot:body-cell-type="cellProps">
            <q-td :props="cellProps">
              <project-chip v-if="cellProps.row.project" />
              <chronicle-type-chip v-else :observation="cellProps.row" class="q-ma-none" />
            </q-td>
          </template>

          <template v-slot:body-cell-updatedAt="cellProps">
            <q-td :props="cellProps">
              {{ methods.formatDate(cellProps.row.updatedAt) }}
            </q-td>
          </template>

          <template v-slot:body-cell-actions="cellProps">
            <q-td :props="cellProps" @click.stop>
              <project-actions-menu v-if="cellProps.row.project" :project="cellProps.row.project" />
              <ChronicleActionsMenu v-else :observation="cellProps.row" @copied="methods.handleHide" />
            </q-td>
          </template>
        </q-table>
      </q-card-section>

      <q-card-section class="col-auto q-pt-none">
        <div class="row items-center justify-between">
          <div v-if="!state.failed && !state.loading" class="text-body2 text-neutral-high">
            {{ summary }}
          </div>
          <q-btn
            unelevated
            no-caps
            class="q-ml-auto bg-accent-strong"
            text-color="white"
            :label="$t('observationsList.close')"
            @click="methods.handleHide"
          />
        </div>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent, type PropType, reactive, ref, watch, computed, onUnmounted } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { isWeb } from 'src/platform/runtime';
import { useAppResume } from 'src/composables/use-app-resume';
import { catalogue, type Summary } from '@services/projects/index.service';
import { catalogueRows } from './catalogue-rows';
import { IObservation } from '@services/observations/interface';
import { useObservation } from 'src/composables/use-observation';
import { useRelativeDay } from 'src/composables/use-relative-day';
import { resolveChronicleType } from '@actograph/core';
import { CHRONICLE_TYPE_PRESENTATION } from 'src/chronicle-types/presentation';
import ChronicleTypeChip from 'src/components/chronicle-type/ChronicleTypeChip.vue';
import ListFilters from 'src/pages/userspace/project/ListFilters.vue';
import ProjectActionsMenu from 'src/pages/userspace/project/ProjectActionsMenu.vue';
import ProjectChip from 'src/pages/userspace/project/ProjectChip.vue';
import { current, summaries, projectsOf, chronicleCount } from 'src/composables/use-projects/data';
import { useProjects } from 'src/composables/use-projects';
import ChronicleListStatus from './ChronicleListStatus.vue';
import ChronicleActionsMenu from './ChronicleActionsMenu.vue';
import {
  deletingObservationIds,
  externalChangeRevision,
  observationDeletionRevision,
  isObservationDeleted,
} from 'src/utils/observation-mutation-guard';

export default defineComponent({
  name: 'AllChroniclesDialog',
  components: {
    ListFilters,
    ProjectActionsMenu,
    ProjectChip,
    ChronicleActionsMenu,
    ChronicleListStatus,
    ChronicleTypeChip,
  },
  emits: ['update:modelValue', 'selected'],
  props: {
    initialFilter: { type: Array as PropType<string[]>, default: () => [] },
    modelValue: {
      type: Boolean,
      default: false,
    },
  },

  setup(props, { emit }) {
    const $q = useQuasar();
    const narrow = computed(() => $q.screen.width < 600);
    const observation = useObservation();
    const { t, locale } = useI18n();
    const relativeDay = useRelativeDay();

    const tableColumns = computed(() => {
      void locale.value;
      return [
        {
          name: 'name',
          align: 'left' as const,
          label: t('observationsList.colName'),
          field: 'name',
        },
        {
          name: 'type',
          align: 'left' as const,
          label: t('observationsList.colType'),
          // Le type se déduit de la ligne entière (voir la cellule).
          field: 'id',
          headerStyle: 'width: 160px',
        },
        {
          name: 'updatedAt',
          align: 'left' as const,
          label: t('observationsList.colUpdatedAt'),
          field: 'updatedAt',
          headerStyle: 'width: 168px',
        },
        { name: 'actions', label: '', field: 'id', align: 'right' as const, headerStyle: 'width: 60px' },
      ];
    });

    const sortOptions = computed(() => {
      void locale.value;
      return [
        { label: t('observationsList.sortUpdatedAt'), value: 'updatedAt' },
        { label: t('observationsList.sortName'), value: 'name' },
        { label: t('observationsList.sortCreatedAt'), value: 'createdAt' },
      ];
    });

    const state = reactive({
      rows: [] as IObservation[],
      loading: true,
      failed: false,
      searchText: '',
      sortField: 'updatedAt',
      totalCount: 0,
    });

    const localShow = computed({
      get: () => props.modelValue,
      set: (value) => emit('update:modelValue', value),
    });

    let fetchGeneration = 0;
    let searchTimer: ReturnType<typeof setTimeout> | undefined;
    function cancelSearch() {
      clearTimeout(searchTimer);
      fetchGeneration += 1;
    }

    const methods = {
      handleSearch() {
        cancelSearch();
        state.loading = true;
        searchTimer = setTimeout(() => methods.fetchAll(), 300);
      },

      async fetchAll(options?: { silent?: boolean }) {
        clearTimeout(searchTimer);
        const generation = ++fetchGeneration;
        const silent = options?.silent === true;
        if (!silent) {
          state.loading = true;
        }
        try {
          // The API looks for the whole name unless the term has wildcard
          // markers (512 characters at most on the web). It escapes literal SQL wildcards in the term.
          const term = state.searchText.trim();
          const searchString = term ? `*${term}*` : term;
          const rows = await catalogue(
            state.sortField,
            searchString || undefined,
            () => generation === fetchGeneration
          );
          if (generation !== fetchGeneration) return;
          state.failed = false;
          state.rows = rows.filter((obs) => !isObservationDeleted(obs.id));
          state.totalCount = state.rows.length;
        } catch {
          if (generation === fetchGeneration) state.failed = true;
        } finally {
          if (generation === fetchGeneration) {
            state.loading = false;
          }
        }
      },

      handleRowClick(_evt: Event, row: IObservation | { project: Summary }) {
        if ('project' in row) {
          methods.handleHide();
          void projects.open(row.project.id);
          return;
        }
        if (deletingObservationIds.size) return;
        emit('selected', row.id);
      },

      handleHide() {
        localShow.value = false;
      },

      isActive(id: number | string): boolean {
        if (typeof id === 'string') return id === 'p' + current.value?.id;
        return observation.sharedState.currentObservation?.id === id;
      },

      typeLabel(row: IObservation): string {
        return t(CHRONICLE_TYPE_PRESENTATION[resolveChronicleType(row)].labelKey);
      },

      formatDate(val: string): string {
        return relativeDay(val);
      },
    };

    watch(
      () => props.modelValue,
      (newVal) => {
        if (newVal) {
          state.searchText = '';
          filter.value = [...props.initialFilter];
          state.sortField = 'updatedAt';
          methods.fetchAll();
        } else {
          cancelSearch();
        }
      }
    );

    watch(externalChangeRevision, () => {
      if (props.modelValue) void methods.fetchAll({ silent: true });
    });

    useAppResume(() => {
      if (props.modelValue) {
        methods.fetchAll({ silent: true });
      }
    });

    watch(observationDeletionRevision, (revision, previous) => {
      state.rows = state.rows.filter((obs) => !isObservationDeleted(obs.id));
      state.totalCount = Math.max(0, state.totalCount - (revision - previous));
      if (props.modelValue) void methods.fetchAll();
    });

    onUnmounted(cancelSearch);

    const projects = useProjects();
    const pagination = ref({ rowsPerPage: 25, page: 1 });

    const filter = ref<string[]>([]);
    const owners = (id: number) =>
      projectsOf(id)
        .map((p) => p.name)
        .join(', ');
    /** Les projets répondent à la même recherche que les chroniques. */
    const foundProjects = computed(() => {
      const term = state.searchText.trim().toLowerCase();
      return summaries.value
        .filter((p) => !term || p.name.toLowerCase().includes(term))
        .map((p) => {
          return {
            id: `p${p.id}`,
            name: p.name,
            project: p,
            updatedAt: p.updatedAt,
            about: chronicleCount((key, k) => t(key, k), p),
          };
        });
    });
    const chronicles = computed(() => catalogueRows(state.rows, observation.sharedState.currentObservation));
    const shown = computed(() => {
      const f = filter.value,
        by = state.sortField as 'name' | 'updatedAt' | 'createdAt';
      const rows = [
        ...(!f.length || f.includes('project') ? foundProjects.value : []),
        ...chronicles.value.filter((o) => !f.length || f.includes(resolveChronicleType(o))),
      ];
      return rows.sort((a, b) => {
        if (by === 'name') return a.name.localeCompare(b.name, locale.value);
        if (by === 'createdAt') {
          // L'API ne donne pas la date de création des projets. Les regrouper
          // dans leur ordre de création sans leur attribuer une date fictive.
          if ('project' in a) return 'project' in b ? b.project.id - a.project.id : -1;
          if ('project' in b) return 1;
          return +new Date(b.createdAt) - +new Date(a.createdAt);
        }
        return +new Date(b.updatedAt) - +new Date(a.updatedAt);
      });
    });
    watch(shown, () => {
      pagination.value.page = 1;
    });
    const summary = computed(() => {
      const n = shown.value.filter((r) => 'project' in r).length,
        m = shown.value.length - n;
      return [n && t('projects.number', n), (m || !n) && t('projects.count', m)].filter(Boolean).join(', ');
    });
    return {
      pageLabel: (start: number, end: number, total: number) =>
        t('projects.outOf', { n: start + ' - ' + end, total }),
      pagination,
      filter,
      foundProjects,
      chronicles,
      shown,
      summary,
      owners,
      isWeb,
      narrow,
      tableColumns,
      sortOptions,
      state,
      localShow,
      methods,
    };
  },
});
</script>

<style lang="scss" scoped>
.all-chronicles-dialog {
  width: 90vw;
  max-width: 900px;
  height: 85vh;
  border: 1px solid var(--neutral-low);
  border-radius: 12px;
  box-shadow: 0 16px 36px var(--neutral-high-20);
  overflow: hidden;

  @media (max-width: 599px) {
    :deep(td:last-child .q-btn) {
      width: 44px;
      height: 44px;
    }
    :deep(td:last-child) {
      padding-inline: 8px;
    }
  }

  .chronicle-filters {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 220px;
    gap: 8px;

    @media (max-width: 599px) {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .chronicle-name {
    background: none;
    border: 0;
    padding: 6px 0;
    color: inherit;
    font: inherit;
    text-align: left;
    white-space: normal;
    overflow-wrap: anywhere;
    min-width: 0;
  }

  &__title {
    font-size: 1rem;
    line-height: 1.35;
    font-weight: 700;
    text-transform: uppercase;
  }

  .chronicle-name.all-chronicles-dialog__active-name {
    color: var(--text-link);
  }

  .virtual-table {
    :deep(.q-table__middle) {
      max-height: 100%;
    }

    :deep(table) {
      table-layout: fixed;
    }

    :deep(thead tr th) {
      position: sticky;
      z-index: 1;
      background: var(--tint);
    }

    :deep(tbody tr) {
      cursor: pointer;

      &:hover td {
        background: var(--button-rest-bg);
      }
    }
  }
}
</style>
