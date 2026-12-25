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
            :label="$t('observationsList.searchChronicle')"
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
      </q-card-section>

      <q-card-section class="col q-pt-sm scroll" style="min-height: 0">
        <ChronicleListStatus
          v-if="state.loading || state.failed || !state.rows.length"
          :loading="state.loading"
          :failed="state.failed"
          :filtered="!!state.searchText.trim()"
          @retry="methods.fetchAll()"
        />
        <q-table
          v-else
          class="fit virtual-table"
          flat
          dense
          :rows="state.rows"
          :columns="tableColumns"
          row-key="id"
          virtual-scroll
          :virtual-scroll-sticky-size-start="40"
          table-style="max-height: 100%"
          :rows-per-page-options="[0]"
          hide-pagination
          hide-bottom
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
                    'text-weight-bold all-chronicles-dialog__active-name':
                      methods.isActive(cellProps.row.id),
                  }"
                >
                  {{ cellProps.row.name }}
                  <span v-if="narrow" class="block text-caption text-neutral-high">
                    {{ methods.typeLabel(cellProps.row) }} · {{ methods.formatDate(cellProps.row.updatedAt) }}
                  </span>
                </button>
              </div>
            </q-td>
          </template>

          <template v-slot:body-cell-type="cellProps">
            <q-td :props="cellProps">
              <chronicle-type-chip :observation="cellProps.row" class="q-ma-none" />
            </q-td>
          </template>

          <template v-slot:body-cell-updatedAt="cellProps">
            <q-td :props="cellProps">
              {{ methods.formatDate(cellProps.row.updatedAt) }}
            </q-td>
          </template>

          <template v-slot:body-cell-actions="cellProps">
            <q-td :props="cellProps" @click.stop>
              <ChronicleActionsMenu :observation="cellProps.row" @copied="methods.handleHide" />
            </q-td>
          </template>
        </q-table>
      </q-card-section>

      <q-card-section class="col-auto q-pt-none">
        <div class="row items-center justify-between">
          <div v-if="!state.failed && !state.loading" class="text-body2 text-neutral-high">
            {{ state.totalCount }}
            {{
              state.totalCount === 1
                ? $t('observationsList.chronicleWordSingular')
                : $t('observationsList.chronicleWordPlural')
            }}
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
import { defineComponent, reactive, watch, computed, onUnmounted } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { isWeb } from 'src/platform/runtime';
import { useAppResume } from 'src/composables/use-app-resume';
import { observationService } from '@services/observations/index.service';
import { IObservation } from '@services/observations/interface';
import { useObservation } from 'src/composables/use-observation';
import { useRelativeDay } from 'src/composables/use-relative-day';
import { resolveChronicleType } from '@actograph/core';
import { CHRONICLE_TYPE_PRESENTATION } from 'src/chronicle-types/presentation';
import ChronicleTypeChip from 'src/components/chronicle-type/ChronicleTypeChip.vue';
import ChronicleListStatus from './ChronicleListStatus.vue';
import ChronicleActionsMenu from './ChronicleActionsMenu.vue';
import { deletingObservationIds, externalChangeRevision, observationDeletionRevision, isObservationDeleted } from 'src/utils/observation-mutation-guard';

export default defineComponent({
  name: 'AllChroniclesDialog',
  components: {
    ChronicleActionsMenu,
    ChronicleListStatus,
    ChronicleTypeChip,
  },
  props: {
    modelValue: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['update:modelValue', 'selected'],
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
          const response = await observationService.findWithPagination(
            {
              limit: 500,
              offset: 0,
              orderBy: state.sortField,
              order: state.sortField === 'name' ? 'ASC' : 'DESC',
            },
            {
              searchString: searchString || undefined,
            }
          );
          if (generation !== fetchGeneration) return;
          state.failed = false;
          state.rows = response.results.filter((obs) => !isObservationDeleted(obs.id));
          state.totalCount = Math.max(0, response.count - (response.results.length - state.rows.length));
        } catch {
          if (generation === fetchGeneration) state.failed = true;
        } finally {
          if (generation === fetchGeneration) {
            state.loading = false;
          }
        }
      },

      handleRowClick(_evt: Event, row: IObservation) {
        if (deletingObservationIds.size) return;
        emit('selected', row.id);
      },

      handleHide() {
        localShow.value = false;
      },

      isActive(id: number): boolean {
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

    return {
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
    :deep(td:last-child .q-btn) { width: 44px; height: 44px; }
    :deep(td:last-child) { padding-inline: 8px; }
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
