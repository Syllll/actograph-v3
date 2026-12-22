<template>
  <DPage>
    <div class="protocol-workspace fit row q-pa-md">
      <div class="col-12">
        <div v-if="state.currentProtocol">
          <q-card-section>
            <div class="protocol-heading row items-center no-wrap q-mb-md"><div class="text-h6 col">{{ computedState.pageHeading.value }}</div>
              <q-btn
                v-if="profileCanApply || chronicleProfileName"
                flat
                dense
                no-caps
                icon="mdi-timeline-text-outline"
                :label="$t('profileUi.menuLabel')"
                data-testid="chronicle-template-menu"
              >
                <q-menu>
                  <q-list dense>
                    <q-item
                      v-if="profileCanApply"
                      clickable
                      v-close-popup
                      :disable="profileApplyBlocked"
                      data-testid="apply-profile-action"
                      @click="methods.applyParcoursProfile"
                    >
                      <q-item-section>
                        <q-item-label>{{ $t('profileUi.applyAction') }}</q-item-label>
                        <q-item-label caption>
                          {{ $t(profileApplyBlocked ? 'profileUi.applyBlockedByRecording' : 'profileUi.applyCaption') }}
                        </q-item-label>
                      </q-item-section>
                    </q-item>
                    <q-item v-if="chronicleProfileName" clickable v-close-popup @click="removeChronicleProfile">
                      <q-item-section>
                        <q-item-label>{{ $t('profileUi.removeAction') }}</q-item-label>
                        <q-item-label caption>{{ $t('profileUi.removeCaption') }}</q-item-label>
                      </q-item-section>
                    </q-item>
                  </q-list>
                </q-menu>
              </q-btn>
              <tabular-exchange-actions kind="protocol" @applied="methods.loadProtocol" /></div>
            <unmatched-readings-banner class="q-mb-sm" />
            <p v-if="state.currentProtocol.description">
              {{ state.currentProtocol.description }}
            </p>

            <div class="row q-gutter-sm q-mb-md">
              <q-btn
                icon="mdi-plus"
                :label="vt('protocolUi.addCategory')"
                class="protocol-cta-btn"
                outline
                color="accent"
                no-caps
                :disable="!state.currentProtocol?.id"
                @click="methods.startInlineCategoryAdd(null)"
              />
              <q-btn
                icon="mdi-binoculars"
                :label="$t('protocolUi.goToObservation')"
                class="protocol-cta-btn"
                outline
                color="accent"
                no-caps
                :disable="!observation.sharedState.currentObservation?.id"
                @click="methods.goToObservation"
              />
            </div>

            <div v-if="state.treeData.length === 0" class="protocol-empty q-pa-md">
              <p class="text-body1 q-mb-md text-grey-8">
                {{ vt('protocolUi.emptyState') }}
              </p>
              <ProtocolInlineAddFields
                ref="emptyCategoryInlineRef"
                mode="category"
                :group-names="categoryGroupNames"
                :default-explicit-end="defaultExplicitEnd"
                :autofocus="true"
                @commit="methods.commitInlineCategory"
                @cancel="methods.cancelInlineCategory"
              />
            </div>

            <div v-if="state.treeData.length > 0">
              <q-tree
                :nodes="displayTreeData"
                node-key="id"
                label-key="name"
                v-model:expanded="state.expandedNodes"
              >
                <template v-slot:default-header="prop">
                  <div
                    v-if="prop.node.type === INLINE_OBSERVABLE_DRAFT_TYPE"
                    class="protocol-tree-header protocol-tree-header--draft row items-start no-wrap q-py-xs"
                  >
                    <div class="col min-width-0">
                      <ProtocolInlineAddFields
                        :ref="(el) => methods.setObservableInlineRef(prop.node.categoryId, el)"
                        mode="observable"
                        :autofocus="state.openObservableDraftCategoryId === prop.node.categoryId"
                        @commit="(payload) => methods.commitInlineObservable(prop.node.categoryId, payload)"
                        @cancel="methods.cancelInlineObservable(prop.node.categoryId)"
                      />
                    </div>
                  </div>
                  <div
                    v-else-if="prop.node.type === CATEGORY_GROUP_HEADER_TYPE"
                    class="protocol-tree-header protocol-group-header row items-center no-wrap"
                  >
                    <q-icon
                      name="mdi-folder-outline"
                      size="xs"
                      class="protocol-group-header__icon col-auto"
                    />
                    <div
                      class="col text-subtitle2 text-weight-bold ellipsis protocol-tree-header__name"
                      :title="prop.node.name"
                    >
                      {{ prop.node.name }}
                    </div>
                    <div class="protocol-group-header__actions col-auto row items-center no-wrap">
                      <q-toggle
                        :model-value="prop.node.showTitle"
                        dense
                        size="sm"
                        color="accent"
                        :label="$t('protocolUi.groups.showTitle')"
                        :disable="state.savingGroups"
                        class="q-mr-sm text-caption"
                        @click.stop
                        @update:model-value="(value: boolean) => methods.setGroupShowTitle(prop.node.name, value)"
                      />
                      <q-btn
                        flat
                        round
                        dense
                        size="xs"
                        color="accent"
                        icon="arrow_upward"
                        :disable="prop.node.groupIndex <= 0 || state.savingGroups"
                        :aria-label="vt('protocolUi.groups.moveUp')"
                        @click.stop="methods.moveGroup(prop.node.name, -1)"
                      >
                        <q-tooltip>{{ vt('protocolUi.groups.moveUp') }}</q-tooltip>
                      </q-btn>
                      <q-btn
                        flat
                        round
                        dense
                        size="xs"
                        color="accent"
                        icon="arrow_downward"
                        :disable="prop.node.groupIndex >= prop.node.groupTotal - 1 || state.savingGroups"
                        :aria-label="vt('protocolUi.groups.moveDown')"
                        @click.stop="methods.moveGroup(prop.node.name, 1)"
                      >
                        <q-tooltip>{{ vt('protocolUi.groups.moveDown') }}</q-tooltip>
                      </q-btn>
                      <q-btn
                        flat
                        round
                        dense
                        size="xs"
                        color="accent"
                        icon="mdi-plus"
                        data-testid="group-add-category"
                        :disable="state.savingGroups || !state.currentProtocol?.id"
                        :aria-label="vt('protocolUi.groups.addCategory', { name: prop.node.name })"
                        @click.stop="methods.startInlineCategoryAdd(prop.node.name)"
                      >
                        <q-tooltip>{{ vt('protocolUi.groups.addCategory', { name: prop.node.name }) }}</q-tooltip>
                      </q-btn>
                      <q-btn
                        flat
                        round
                        dense
                        size="xs"
                        color="primary"
                        icon="edit"
                        :disable="state.savingGroups"
                        :loading="state.savingGroups"
                        :aria-label="vt('protocolUi.groups.rename')"
                        @click.stop="methods.renameGroup(prop.node.name)"
                      >
                        <q-tooltip>{{ vt('protocolUi.groups.rename') }}</q-tooltip>
                      </q-btn>
                    </div>
                  </div>
                  <div
                    v-else
                    class="protocol-tree-header row items-center no-wrap"
                    :class="{
                      'protocol-tree-header--drop-target':
                        state.dropTargetKey === methods.dropTargetKey(prop.node),
                    }"
                    @dragover.prevent="methods.onRowDragOver(prop.node, $event)"
                    @dragleave="methods.onRowDragLeave(prop.node)"
                    @drop.prevent="methods.onRowDrop(prop.node, $event)"
                  >
                    <q-btn
                      flat
                      round
                      dense
                      size="xs"
                      icon="mdi-drag"
                      class="protocol-drag-handle col-auto"
                      :aria-label="$t('protocolUi.dragToReorder')"
                      draggable="true"
                      @dragstart="methods.onDragStart(prop.node, $event)"
                      @dragend="methods.onDragEnd"
                      @click.stop
                    />
                    <div
                      class="protocol-tree-header__label col row items-center min-width-0"
                    >
                      <div
                        class="text-weight-medium ellipsis protocol-tree-header__name"
                        :title="
                          methods.itemDescription(prop.node)
                            ? undefined
                            : prop.node.name
                        "
                      >
                        {{ prop.node.name }}
                        <q-tooltip
                          v-if="methods.itemDescription(prop.node)"
                          anchor="top middle"
                          self="bottom middle"
                          :offset="[0, 6]"
                        >
                          {{ methods.itemDescription(prop.node) }}
                        </q-tooltip>
                      </div>
                      <q-badge
                        v-if="prop.node.type === 'category' && prop.node.action"
                        color="primary"
                        class="q-ml-sm"
                      >
                        {{ methods.categoryActionLabel(prop.node.action) }}
                      </q-badge>
                      <q-icon
                        v-if="prop.node.type === 'category' && prop.node.keptStateEnd"
                        name="mdi-flag-checkered"
                        size="xs"
                        color="grey-6"
                        class="q-ml-sm"
                        :aria-label="$t('protocolUi.stateEnd.keptHint')"
                      >
                        <q-tooltip>{{ $t('protocolUi.stateEnd.keptHint') }}</q-tooltip>
                      </q-icon>
                    </div>

                    <div
                      v-if="prop.node.type === 'category'"
                      class="protocol-tree-header__actions col-auto"
                    >
                      <div class="protocol-tree-header__action-cell">
                        <q-btn
                          flat
                          round
                          dense
                          size="xs"
                          color="accent"
                          icon="mdi-plus"
                          :aria-label="$t('protocolUi.tooltipAddObservable')"
                          :aria-expanded="state.openObservableDraftCategoryId === prop.node.id ? 'true' : 'false'"
                          @click.stop="methods.toggleInlineObservable(prop.node.id)"
                        >
                          <q-tooltip>{{ $t('protocolUi.tooltipAddObservable') }}</q-tooltip>
                        </q-btn>
                      </div>
                      <div class="protocol-tree-header__action-cell">
                        <q-btn
                          flat
                          round
                          dense
                          size="xs"
                          color="accent"
                          icon="arrow_upward"
                          :disable="methods.categoryNeighborIndex(prop.node, -1) === -1 || state.movingCategory"
                          :loading="state.movingCategory"
                          :aria-label="$t('protocolUi.tooltipMoveUp')"
                          @click.stop="methods.moveCategoryUp(prop.node)"
                        >
                          <q-tooltip>{{ $t('protocolUi.tooltipMoveUp') }}</q-tooltip>
                        </q-btn>
                      </div>
                      <div class="protocol-tree-header__action-cell">
                        <q-btn
                          flat
                          round
                          dense
                          size="xs"
                          color="accent"
                          icon="arrow_downward"
                          :disable="
                            methods.categoryNeighborIndex(prop.node, 1) === -1 ||
                            state.movingCategory
                          "
                          :loading="state.movingCategory"
                          :aria-label="$t('protocolUi.tooltipMoveDown')"
                          @click.stop="methods.moveCategoryDown(prop.node)"
                        >
                          <q-tooltip>{{ $t('protocolUi.tooltipMoveDown') }}</q-tooltip>
                        </q-btn>
                      </div>
                      <div class="protocol-tree-header__action-cell">
                        <q-btn
                          flat
                          round
                          dense
                          size="xs"
                          icon="content_copy"
                          :disable="state.duplicatingCategory"
                          :loading="state.duplicatingCategory"
                          :aria-label="vt('protocolUi.tooltipDuplicateCategory')"
                          @click.stop="methods.duplicateCategory(prop.node)"
                        >
                          <q-tooltip>{{ vt('protocolUi.tooltipDuplicateCategory') }}</q-tooltip>
                        </q-btn>
                      </div>
                      <div class="protocol-tree-header__action-cell">
                        <q-btn
                          flat
                          round
                          dense
                          size="xs"
                          color="primary"
                          icon="edit"
                          :aria-label="$t('protocolUi.tooltipEdit')"
                          @click.stop="methods.openEditCategoryModal(prop.node)"
                        >
                          <q-tooltip>{{ $t('protocolUi.tooltipEdit') }}</q-tooltip>
                        </q-btn>
                      </div>
                      <div class="protocol-tree-header__action-cell">
                        <q-btn
                          flat
                          round
                          dense
                          size="xs"
                          color="dark"
                          icon="delete"
                          :aria-label="$t('protocolUi.tooltipRemove')"
                          @click.stop="methods.openRemoveCategoryModal(prop.node)"
                        >
                          <q-tooltip>{{ $t('protocolUi.tooltipRemove') }}</q-tooltip>
                        </q-btn>
                      </div>
                    </div>

                    <div
                      v-if="prop.node.type === 'observable'"
                      class="protocol-tree-header__actions col-auto"
                    >
                      <!-- Empty slot mirroring the category "+" so action columns stay aligned. -->
                      <div class="protocol-tree-header__action-cell" aria-hidden="true" />
                      <div class="protocol-tree-header__action-cell">
                        <q-btn
                          flat
                          round
                          dense
                          size="xs"
                          color="accent"
                          icon="arrow_upward"
                          :disable="!methods.canMoveObservableUp(prop.node) || state.movingObservable"
                          :loading="state.movingObservable"
                          :aria-label="$t('protocolUi.tooltipMoveUp')"
                          @click.stop="methods.moveObservableUp(prop.node)"
                        >
                          <q-tooltip>{{ $t('protocolUi.tooltipMoveUp') }}</q-tooltip>
                        </q-btn>
                      </div>
                      <div class="protocol-tree-header__action-cell">
                        <q-btn
                          flat
                          round
                          dense
                          size="xs"
                          color="accent"
                          icon="arrow_downward"
                          :disable="
                            !methods.canMoveObservableDown(prop.node) || state.movingObservable
                          "
                          :loading="state.movingObservable"
                          :aria-label="$t('protocolUi.tooltipMoveDown')"
                          @click.stop="methods.moveObservableDown(prop.node)"
                        >
                          <q-tooltip>{{ $t('protocolUi.tooltipMoveDown') }}</q-tooltip>
                        </q-btn>
                      </div>
                      <div class="protocol-tree-header__action-cell">
                        <q-btn
                          flat
                          round
                          dense
                          size="xs"
                          icon="drive_file_move_outline"
                          :aria-label="vt('protocolUi.tooltipMoveObservable')"
                          @click.stop="methods.openMoveObservableModal(prop.node)"
                        >
                          <q-tooltip>{{ vt('protocolUi.tooltipMoveObservable') }}</q-tooltip>
                        </q-btn>
                      </div>
                      <div class="protocol-tree-header__action-cell">
                        <q-btn
                          flat
                          round
                          dense
                          size="xs"
                          color="primary"
                          icon="edit"
                          :aria-label="$t('protocolUi.tooltipEdit')"
                          @click.stop="methods.openEditObservableModal(prop.node)"
                        >
                          <q-tooltip>{{ $t('protocolUi.tooltipEdit') }}</q-tooltip>
                        </q-btn>
                      </div>
                      <div class="protocol-tree-header__action-cell">
                        <q-btn
                          flat
                          round
                          dense
                          size="xs"
                          color="dark"
                          icon="delete"
                          :aria-label="$t('protocolUi.tooltipRemove')"
                          @click.stop="methods.openRemoveObservableModal(prop.node)"
                        >
                          <q-tooltip>{{ $t('protocolUi.tooltipRemove') }}</q-tooltip>
                        </q-btn>
                      </div>
                    </div>
                  </div>
                </template>
              </q-tree>

              <div v-if="state.addingCategoryInline" class="q-mt-md q-pl-lg">
                <ProtocolInlineAddFields
                  ref="extraCategoryInlineRef"
                  mode="category"
                  :group-names="categoryGroupNames"
                  :initial-group="state.inlineCategoryGroup"
                  :default-explicit-end="defaultExplicitEnd"
                  :autofocus="true"
                  @commit="methods.commitInlineCategory"
                  @cancel="methods.cancelInlineCategoryAdd"
                />
              </div>
            </div>
          </q-card-section>
        </div>
      </div>
    </div>

    <!-- Composants modales -->
    <EditCategoryModal
      v-model="state.editCategoryModal"
      :category="state.selectedCategory"
      :category-index="state.selectedCategoryIndex"
      @category-updated="methods.loadProtocol"
    />

    <RemoveCategoryModal
      v-model="state.removeCategoryModal"
      :category="state.selectedCategory"
      @category-removed="methods.onCategoryRemoved"
    />

    <EditObservableModal
      v-model="state.editObservableModal"
      :observable="state.selectedObservable"
      :category-id="state.selectedObservableCategoryId"
      @observable-updated="
        (categoryId) => {
          ensureCategoryExpanded(categoryId);
          methods.loadProtocol();
        }
      "
    />

    <RemoveObservableModal
      v-model="state.removeObservableModal"
      :observable="state.selectedObservable"
      :category-id="state.selectedObservableCategoryId"
      @observable-removed="
        (categoryId) => {
          ensureCategoryExpanded(categoryId);
          methods.loadProtocol();
        }
      "
    />

    <MoveObservableModal
      v-model="state.moveObservableModal"
      :observable="state.selectedObservable"
      :source-category-id="state.selectedObservableCategoryId"
      :categories="state.treeData"
      @observable-moved="
        (categoryId) => {
          ensureCategoryExpanded(categoryId);
          methods.loadProtocol();
        }
      "
    />
  </DPage>
</template>

<script lang="ts">
import {
  defineComponent,
  reactive,
  onMounted,
  ref,
  nextTick,
  watch,
  computed,
  type ComponentPublicInstance,
} from 'vue';
import {
  ProtocolItem,
  ProtocolItemTypeEnum,
  ProtocolItemActionEnum,
  protocolService,
  isObservableNameInUse,
  moveObservableToCategory,
  hasObservableGraphPreferences,
  type AddObservableDto,
} from '@services/observations/protocol.service';
import { useRouter } from 'vue-router';
import TabularExchangeActions from 'src/pages/userspace/_components/TabularExchangeActions.vue';
import UnmatchedReadingsBanner from 'src/pages/userspace/_components/UnmatchedReadingsBanner.vue';
import { useObservation } from 'src/composables/use-observation';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useChronicleVocabulary } from 'src/composables/use-chronicle-vocabulary';
import EditCategoryModal from './_components/EditCategoryModal.vue';
import RemoveCategoryModal from './_components/RemoveCategoryModal.vue';
import EditObservableModal from './_components/EditObservableModal.vue';
import ProtocolInlineAddFields from './_components/ProtocolInlineAddFields.vue';
import type {
  ProtocolInlineAddFieldsExpose,
  ProtocolInlineAddPayload,
} from './_components/ProtocolInlineAddFields.vue';
import RemoveObservableModal from './_components/RemoveObservableModal.vue';
import MoveObservableModal from './_components/MoveObservableModal.vue';
import { useCategoryGroups } from './_composables/use-category-groups';
import { useChronicleProfile } from './_composables/use-chronicle-profile';
import {
  getCategoryGroup,
  getStateEndObservable,
  hasExplicitStateEnd,
  isStateEndObservable,
  normalizeCategoryGroups,
  syncCategoryGroups,
  getNewCategoryDefaults,
} from '@actograph/core';
import {
  buildCategoryGroupSections,
  findSectionNeighborIndex,
  hasAnyCategoryGroup,
  isSameCategorySection,
  locateObservable,
  moveCategoryGroup,
  nextObservableInsertOrder,
  setCategoryGroupShowTitle,
  visibleObservables,
  listCategoryGroupNames,
  buildNewCategoryMeta,
} from 'src/utils/protocol-groups';

const INLINE_OBSERVABLE_DRAFT_TYPE = 'inline-observable-draft';
// Ligne d'en-tête de groupe (non déplaçable), affichée seulement s'il existe des groupes
const CATEGORY_GROUP_HEADER_TYPE = 'category-group-header';

const resolveInlineAddExpose = (
  el: Element | ComponentPublicInstance | null
): ProtocolInlineAddFieldsExpose | null => {
  if (!el || el instanceof Element) {
    return null;
  }
  const exposed = el as unknown as ProtocolInlineAddFieldsExpose;
  if (
    typeof exposed.reset === 'function' &&
    typeof exposed.focusName === 'function' &&
    typeof exposed.finishCommit === 'function'
  ) {
    return exposed;
  }
  return null;
};

export default defineComponent({
  components: {
    UnmatchedReadingsBanner,
    TabularExchangeActions,
    EditCategoryModal,
    RemoveCategoryModal,
    EditObservableModal,
    RemoveObservableModal,
    MoveObservableModal,
    ProtocolInlineAddFields,
  },

  setup() {
    const router = useRouter();
    const observation = useObservation();
    const protocol = observation.protocol;
    const $q = useQuasar();
    const { t, locale } = useI18n();
    const { vt } = useChronicleVocabulary();

    const emptyCategoryInlineRef = ref<ProtocolInlineAddFieldsExpose | null>(null);
    const extraCategoryInlineRef = ref<ProtocolInlineAddFieldsExpose | null>(null);
    const observableInlineRefs = new Map<string, ProtocolInlineAddFieldsExpose | null>();

    const categoryGroups = useCategoryGroups();
    const chronicleProfile = useChronicleProfile();

    // Groupes dans l'ordre d'affichage, alignés sur les catégories présentes
    const effectiveCategoryGroups = computed(() =>
      syncCategoryGroups(
        observation.sharedState.currentObservation?.meta?.categoryGroups,
        state.treeData
      )
    );

    const categoryGroupNames = computed(() =>
      listCategoryGroupNames(
        observation.sharedState.currentObservation?.meta?.categoryGroups,
        state.treeData
      )
    );

    // Fin explicite cochée par défaut si le profil de la chronique la prévoit
    const defaultExplicitEnd = computed(
      () =>
        getNewCategoryDefaults(observation.sharedState.currentObservation?.meta, {
          action: ProtocolItemActionEnum.Continuous,
        }).meta?.explicitEnd === true
    );

    const buildCategoryNode = (category: any) => {
      if (category.type !== ProtocolItemTypeEnum.Category) {
        return category;
      }
      // L'observable de fin n'est pas un observable de la liste : il est masqué
      const realChildren = visibleObservables(
        (category.children || []).filter(
          (child: { type?: string }) => child.type !== INLINE_OBSERVABLE_DRAFT_TYPE
        )
      );
      // Relevés de fin conservés alors que la fin explicite est désactivée
      const keptStateEnd =
        !hasExplicitStateEnd(category) && !!getStateEndObservable(category);
      // Draft row only on demand: an always-open input per category hides the tree
      // users need to scan and pollutes screenshots used in reports.
      if (category.id !== state.openObservableDraftCategoryId) {
        return { ...category, keptStateEnd, children: realChildren };
      }
      return {
        ...category,
        keptStateEnd,
        children: [
          ...realChildren,
          {
            id: `inline-obs-draft-${category.id}`,
            type: INLINE_OBSERVABLE_DRAFT_TYPE,
            categoryId: category.id,
            name: '',
          },
        ],
      };
    };

    const displayTreeData = computed(() => {
      // Sans groupe : rendu historique, ordre du protocole, aucune ligne en plus
      if (!hasAnyCategoryGroup(state.treeData)) {
        return state.treeData.map(buildCategoryNode);
      }
      const groups = effectiveCategoryGroups.value;
      const nodes: any[] = [];
      for (const section of buildCategoryGroupSections(state.treeData, groups)) {
        if (section.group) {
          const groupIndex = groups.findIndex((g) => g.name === section.group?.name);
          nodes.push({
            id: `${CATEGORY_GROUP_HEADER_TYPE}-${section.group.name}`,
            type: CATEGORY_GROUP_HEADER_TYPE,
            name: section.group.name,
            showTitle: section.group.showTitle,
            groupIndex,
            groupTotal: groups.length,
          });
        }
        nodes.push(...section.categories.map(buildCategoryNode));
      }
      return nodes;
    });

    const computedState = {
      pageHeading: computed(() => {
        void locale.value;
        const chronicleName =
          observation.sharedState.currentObservation?.name?.trim() ?? '';
        return t('protocolUi.pageHeading', { chronicleName });
      }),
    };

    // Validate protocol service
    if (!protocol || !protocol.methods) {
      throw new Error('Protocol service is not properly initialized');
    }

    const state = reactive({
      loading: true,
      currentProtocol: null as any,
      treeData: [] as any[],
      expandedNodes: [] as string[],

      addingCategoryInline: false,
      // Groupe proposé à la catégorie en cours d'ajout (ajout depuis une section)
      inlineCategoryGroup: null as string | null,
      // Single open draft at a time; '' = none.
      openObservableDraftCategoryId: '' as string,
      dropTargetKey: '' as string,
      dragPayload: null as {
        kind: 'category' | 'observable';
        id: string;
        categoryId?: string;
      } | null,

      editCategoryModal: false,
      removeCategoryModal: false,
      editObservableModal: false,
      removeObservableModal: false,
      moveObservableModal: false,

      // Pour la catégorie sélectionnée
      selectedCategory: null as ProtocolItem | null,
      selectedCategoryIndex: 0,
      // Pour l'observable sélectionné
      selectedObservable: null as ProtocolItem | null,
      selectedObservableCategoryId: '',

      // Protection contre les doubles clics
      movingCategory: false,
      movingObservable: false,
      duplicatingCategory: false,
      savingGroups: false,
    });

    // Initial expansion of all category nodes (only called once at load time)
    const initialExpandAllNodes = () => {
      // Collect all category node IDs into an array
      const expandedNodeIds: string[] = [];

      state.treeData.forEach((node) => {
        if (node.type === ProtocolItemTypeEnum.Category) {
          expandedNodeIds.push(node.id);
        }
      });

      state.expandedNodes = expandedNodeIds;
    };

    // Ensure specific category is expanded
    const ensureCategoryExpanded = (categoryId: string) => {
      if (categoryId && !state.expandedNodes.includes(categoryId)) {
        state.expandedNodes = [...state.expandedNodes, categoryId];
      }
    };

    const methods = {
      categoryActionLabel: (action: string | undefined): string => {
        if (action === ProtocolItemActionEnum.Continuous) {
          return t('protocolUi.actionTypeContinuous');
        }
        if (action === ProtocolItemActionEnum.Discrete) {
          return t('protocolUi.actionTypeDiscrete');
        }
        return action ?? '';
      },

      itemDescription: (node: { description?: string }): string => {
        const description = node.description?.trim();
        return description ?? '';
      },

      goToObservation: () => {
        if (!observation.sharedState.currentObservation?.id) {
          return;
        }
        router.push({ name: 'user_observation' });
      },

      findObservableById: (observableId: string): ProtocolItem | null => {
        for (const category of state.treeData) {
          if (
            category.type === ProtocolItemTypeEnum.Category &&
            category.children
          ) {
            const match = category.children.find(
              (child: ProtocolItem) => child.id === observableId
            );
            if (match) {
              return match;
            }
          }
        }
        return null;
      },

      // Index bruts (attendus par l'API) ; voisins calculés sans l'observable de fin
      getObservableLocation: (observableId: string) =>
        locateObservable(state.treeData, observableId),

      getCategoryIndex: (category: ProtocolItem): number => {
        return state.treeData.findIndex((c) => c.id === category.id);
      },

      /** Catégorie telle que chargée (avec l'observable de fin, masqué à l'affichage). */
      originalCategory: (category: ProtocolItem): ProtocolItem => {
        return state.treeData.find((c) => c.id === category.id) ?? category;
      },

      /**
       * Index (ordre du protocole) de la catégorie voisine dans la même section
       * (même groupe ou sans groupe), ou -1. Sans groupe : la voisine adjacente.
       */
      categoryNeighborIndex: (category: ProtocolItem, direction: -1 | 1): number => {
        return findSectionNeighborIndex(state.treeData, category.id, direction);
      },

      canMoveObservableUp: (observable: ProtocolItem): boolean => {
        const location = methods.getObservableLocation(observable.id);
        return !!location && location.previousIndex !== -1;
      },

      canMoveObservableDown: (observable: ProtocolItem): boolean => {
        const location = methods.getObservableLocation(observable.id);
        return !!location && location.nextIndex !== -1;
      },

      moveObservableUp: async (observable: ProtocolItem) => {
        if (state.movingObservable) return;
        const location = methods.getObservableLocation(observable.id);
        if (!location || location.previousIndex === -1) return;
        if (!protocol?.methods || !state.currentProtocol?.id) return;
        state.movingObservable = true;
        try {
          await protocol.methods.editProtocolItem({
            id: observable.id,
            protocolId: state.currentProtocol.id,
            type: ProtocolItemTypeEnum.Observable,
            order: location.previousIndex,
          });
          await methods.loadProtocol();
          ensureCategoryExpanded(location.categoryId);
        } catch (error) {
          console.error('Failed to move observable up:', error);
          $q.notify({ type: 'negative', message: t('protocolUi.moveObservableFailed') });
        } finally {
          state.movingObservable = false;
        }
      },

      moveObservableDown: async (observable: ProtocolItem) => {
        if (state.movingObservable) return;
        const location = methods.getObservableLocation(observable.id);
        if (!location || location.nextIndex === -1) return;
        if (!protocol?.methods || !state.currentProtocol?.id) return;
        state.movingObservable = true;
        try {
          await protocol.methods.editProtocolItem({
            id: observable.id,
            protocolId: state.currentProtocol.id,
            type: ProtocolItemTypeEnum.Observable,
            order: location.nextIndex,
          });
          await methods.loadProtocol();
          ensureCategoryExpanded(location.categoryId);
        } catch (error) {
          console.error('Failed to move observable down:', error);
          $q.notify({ type: 'negative', message: t('protocolUi.moveObservableFailed') });
        } finally {
          state.movingObservable = false;
        }
      },

      moveCategoryUp: async (category: ProtocolItem) => {
        if (state.movingCategory) return;
        // Échange avec la voisine de la même section (adjacente sans groupe)
        const targetIndex = methods.categoryNeighborIndex(category, -1);
        if (targetIndex === -1) return;
        if (!protocol?.methods || !state.currentProtocol?.id) return;
        state.movingCategory = true;
        try {
          await protocol.methods.editProtocolItem({
            id: category.id,
            protocolId: state.currentProtocol.id,
            type: ProtocolItemTypeEnum.Category,
            order: targetIndex,
          });
          await methods.loadProtocol();
        } catch (error) {
          console.error('Failed to move category up:', error);
          $q.notify({ type: 'negative', message: t('protocolUi.moveCategoryFailed') });
        } finally {
          state.movingCategory = false;
        }
      },

      moveCategoryDown: async (category: ProtocolItem) => {
        if (state.movingCategory) return;
        const targetIndex = methods.categoryNeighborIndex(category, 1);
        if (targetIndex === -1) return;
        if (!protocol?.methods || !state.currentProtocol?.id) return;
        state.movingCategory = true;
        try {
          await protocol.methods.editProtocolItem({
            id: category.id,
            protocolId: state.currentProtocol.id,
            type: ProtocolItemTypeEnum.Category,
            order: targetIndex,
          });
          await methods.loadProtocol();
        } catch (error) {
          console.error('Failed to move category down:', error);
          $q.notify({ type: 'negative', message: t('protocolUi.moveCategoryFailed') });
        } finally {
          state.movingCategory = false;
        }
      },

      dropTargetKey: (node: { type?: string; id?: string }): string => {
        if (
          !node?.type ||
          node.type === INLINE_OBSERVABLE_DRAFT_TYPE ||
          node.type === CATEGORY_GROUP_HEADER_TYPE ||
          !node.id
        ) {
          return '';
        }
        return `${node.type}-${node.id}`;
      },

      setObservableInlineRef: (
        categoryId: string,
        el: Element | ComponentPublicInstance | null
      ) => {
        const resolved = resolveInlineAddExpose(el);
        if (resolved) {
          observableInlineRefs.set(categoryId, resolved);
        } else {
          observableInlineRefs.delete(categoryId);
        }
      },

      /** Modèle Parcours appliqué : la page relit le protocole transformé. */
      applyParcoursProfile: async () => {
        if (await chronicleProfile.applyParcours()) {
          await methods.loadProtocol();
        }
      },

      startInlineCategoryAdd: async (group: string | null = null) => {
        state.inlineCategoryGroup = typeof group === 'string' ? group : null;
        if (state.treeData.length === 0) {
          await nextTick();
          emptyCategoryInlineRef.value?.focusName();
          return;
        }
        state.addingCategoryInline = true;
        await nextTick();
        extraCategoryInlineRef.value?.focusName();
      },

      cancelInlineCategory: () => {
        emptyCategoryInlineRef.value?.reset();
      },

      cancelInlineCategoryAdd: () => {
        state.addingCategoryInline = false;
        extraCategoryInlineRef.value?.reset();
      },

      commitInlineCategory: async (payload: ProtocolInlineAddPayload) => {
        const inlineRef =
          state.treeData.length === 0
            ? emptyCategoryInlineRef.value
            : extraCategoryInlineRef.value;

        if (!state.currentProtocol?.id || !protocol?.methods) {
          inlineRef?.finishCommit(false);
          return;
        }

        try {
          const meta = buildNewCategoryMeta(payload, defaultExplicitEnd.value);
          await protocol.methods.addCategory({
            protocolId: state.currentProtocol.id,
            name: payload.name,
            description: payload.description || undefined,
            order: state.treeData.length,
            action: payload.action,
            type: ProtocolItemTypeEnum.Category,
            ...(meta ? { meta } : {}),
          });
          // Un nouveau groupe est ajouté à la fin de la liste des groupes
          if (meta?.group) void categoryGroups.syncCategoryGroupsWithProtocol();

          $q.notify({
            type: 'positive',
            message: vt('protocolUi.categoryAdded'),
          });

          inlineRef?.finishCommit(true);
          state.addingCategoryInline = false;
          await methods.loadProtocol();
          const lastCategory = state.treeData[state.treeData.length - 1];
          if (lastCategory?.id) {
            ensureCategoryExpanded(lastCategory.id);
          }
        } catch (error) {
          console.error('Failed to add category inline:', error);
          $q.notify({
            type: 'negative',
            message: vt('protocolUi.errAddCategoryFailed'),
          });
          inlineRef?.finishCommit(false);
        }
      },

      toggleInlineObservable: (categoryId: string) => {
        if (state.openObservableDraftCategoryId === categoryId) {
          methods.cancelInlineObservable(categoryId);
          return;
        }
        state.openObservableDraftCategoryId = categoryId;
        // Draft is a tree child: a collapsed category would keep it hidden.
        ensureCategoryExpanded(categoryId);
      },

      cancelInlineObservable: (_categoryId: string) => {
        const inlineRef = observableInlineRefs.get(_categoryId);
        inlineRef?.reset();
        if (state.openObservableDraftCategoryId === _categoryId) {
          state.openObservableDraftCategoryId = '';
        }
      },

      commitInlineObservable: async (
        categoryId: string,
        payload: { name: string; description: string }
      ) => {
        const inlineRef = observableInlineRefs.get(categoryId);

        if (!state.currentProtocol?.id || !protocol?.methods) {
          inlineRef?.finishCommit(false);
          return;
        }

        const items = state.currentProtocol._items ?? state.treeData;
        if (isObservableNameInUse(items, payload.name)) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.errObservableNameAlreadyUsed', {
              name: payload.name,
            }),
          });
          inlineRef?.finishCommit(false);
          return;
        }

        const category = state.treeData.find((c) => c.id === categoryId);
        // Dernier des observables visibles, avant l'observable de fin éventuel
        const childCount = nextObservableInsertOrder(
          (category?.children || []).filter(
            (child: { type?: string }) => child.type !== INLINE_OBSERVABLE_DRAFT_TYPE
          )
        );

        try {
          await protocol.methods.addObservable({
            protocolId: state.currentProtocol.id,
            parentId: categoryId,
            name: payload.name,
            description: payload.description || undefined,
            order: childCount,
            type: ProtocolItemTypeEnum.Observable,
          });

          $q.notify({
            type: 'positive',
            message: t('protocolUi.observableAdded'),
          });

          inlineRef?.finishCommit(true);
          await methods.loadProtocol();
          ensureCategoryExpanded(categoryId);
        } catch (error) {
          console.error('Failed to add observable inline:', error);
          $q.notify({
            type: 'negative',
            message: t('protocolUi.errAddObservableFailed'),
          });
          inlineRef?.finishCommit(false);
        }
      },

      onDragStart: (node: ProtocolItem, event: DragEvent) => {
        if (
          (node as { type?: string }).type === INLINE_OBSERVABLE_DRAFT_TYPE ||
          isStateEndObservable(node)
        ) {
          event.preventDefault();
          return;
        }
        if (node.type === ProtocolItemTypeEnum.Category) {
          state.dragPayload = { kind: 'category', id: node.id };
        } else if (node.type === ProtocolItemTypeEnum.Observable) {
          const location = methods.getObservableLocation(node.id);
          if (!location) {
            event.preventDefault();
            return;
          }
          state.dragPayload = {
            kind: 'observable',
            id: node.id,
            categoryId: location.categoryId,
          };
        } else {
          event.preventDefault();
          return;
        }
        event.dataTransfer?.setData('text/plain', node.id);
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
        }
      },

      /**
       * Avec des groupes, une catégorie ne se dépose que sur une catégorie de
       * sa section : le groupe ne change que depuis la fenêtre d'édition.
       */
      isCategoryDropAllowed: (draggedId: string, target: ProtocolItem): boolean => {
        const dragged = state.treeData.find((c) => c.id === draggedId);
        return isSameCategorySection(dragged, target);
      },

      onDragEnd: () => {
        state.dragPayload = null;
        state.dropTargetKey = '';
      },

      onRowDragOver: (node: ProtocolItem, event: DragEvent) => {
        const payload = state.dragPayload;
        if (!payload || (node as { type?: string }).type === INLINE_OBSERVABLE_DRAFT_TYPE) {
          return;
        }
        if (
          payload.kind === 'category' &&
          node.type === ProtocolItemTypeEnum.Category &&
          methods.isCategoryDropAllowed(payload.id, node)
        ) {
          state.dropTargetKey = methods.dropTargetKey(node);
          if (event.dataTransfer) {
            event.dataTransfer.dropEffect = 'move';
          }
        } else if (payload.kind === 'observable' && payload.categoryId) {
          if (
            node.type === ProtocolItemTypeEnum.Category &&
            node.id !== payload.categoryId
          ) {
            state.dropTargetKey = methods.dropTargetKey(node);
            if (event.dataTransfer) {
              event.dataTransfer.dropEffect = 'move';
            }
          } else if (
            node.type === ProtocolItemTypeEnum.Observable &&
            methods.getObservableLocation(node.id)
          ) {
            state.dropTargetKey = methods.dropTargetKey(node);
            if (event.dataTransfer) {
              event.dataTransfer.dropEffect = 'move';
            }
          }
        }
      },

      onRowDragLeave: (node: ProtocolItem) => {
        if (state.dropTargetKey === methods.dropTargetKey(node)) {
          state.dropTargetKey = '';
        }
      },

      onRowDrop: async (node: ProtocolItem, event: DragEvent) => {
        event.stopPropagation();
        const payload = state.dragPayload;
        state.dropTargetKey = '';
        if (!payload || !state.currentProtocol?.id || !protocol?.methods) {
          methods.onDragEnd();
          return;
        }

        if (
          payload.kind === 'category' &&
          node.type === ProtocolItemTypeEnum.Category &&
          payload.id !== node.id &&
          methods.isCategoryDropAllowed(payload.id, node)
        ) {
          const fromIndex = methods.getCategoryIndex({ id: payload.id } as ProtocolItem);
          const toIndex = methods.getCategoryIndex(node);
          if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
            methods.onDragEnd();
            return;
          }
          state.movingCategory = true;
          try {
            await protocol.methods.editProtocolItem({
              id: payload.id,
              protocolId: state.currentProtocol.id,
              type: ProtocolItemTypeEnum.Category,
              order: toIndex,
            });
            await methods.loadProtocol();
          } catch (error) {
            console.error('Failed to reorder category:', error);
            $q.notify({ type: 'negative', message: t('protocolUi.moveCategoryFailed') });
          } finally {
            state.movingCategory = false;
          }
        } else if (payload.kind === 'observable' && payload.categoryId) {
          if (state.movingObservable) {
            methods.onDragEnd();
            return;
          }
          let targetCategoryId: string | null = null;

          if (
            node.type === ProtocolItemTypeEnum.Category &&
            node.id !== payload.categoryId
          ) {
            targetCategoryId = node.id;
          } else if (node.type === ProtocolItemTypeEnum.Observable) {
            const targetLocation = methods.getObservableLocation(node.id);
            if (
              targetLocation &&
              targetLocation.categoryId !== payload.categoryId &&
              payload.id !== node.id
            ) {
              targetCategoryId = targetLocation.categoryId;
            }
          }

          if (targetCategoryId) {
            const observable = methods.findObservableById(payload.id);
            if (!observable) {
              methods.onDragEnd();
              return;
            }
            const currentObservation = observation.sharedState.currentObservation;
            state.movingObservable = true;
            try {
              await moveObservableToCategory({
                observable,
                targetCategoryId,
                protocolId: state.currentProtocol.id,
                categories: state.treeData,
              });
              if (currentObservation) {
                await protocol.methods.loadProtocol(currentObservation);
              }
              await methods.loadProtocol();
              ensureCategoryExpanded(targetCategoryId);
              $q.notify({
                type: 'positive',
                message: t('protocolUi.moveObservableSuccess'),
              });
            } catch (error) {
              console.error('Failed to move observable to category:', error);
              $q.notify({
                type: 'negative',
                message: t('protocolUi.moveObservableFailed'),
              });
            } finally {
              state.movingObservable = false;
            }
            methods.onDragEnd();
            return;
          }

          if (
            node.type === ProtocolItemTypeEnum.Observable &&
            payload.id !== node.id
          ) {
            const targetLocation = methods.getObservableLocation(node.id);
            const sourceLocation = methods.getObservableLocation(payload.id);
            if (
              !targetLocation ||
              !sourceLocation ||
              targetLocation.categoryId !== sourceLocation.categoryId
            ) {
              methods.onDragEnd();
              return;
            }
            state.movingObservable = true;
            try {
              await protocol.methods.editProtocolItem({
                id: payload.id,
                protocolId: state.currentProtocol.id,
                type: ProtocolItemTypeEnum.Observable,
                order: targetLocation.index,
              });
              await methods.loadProtocol();
              ensureCategoryExpanded(targetLocation.categoryId);
            } catch (error) {
              console.error('Failed to reorder observable:', error);
              $q.notify({ type: 'negative', message: t('protocolUi.moveObservableFailed') });
            } finally {
              state.movingObservable = false;
            }
          }
        }
        methods.onDragEnd();
      },

      duplicateCategory: async (displayedCategory: ProtocolItem) => {
        if (state.duplicatingCategory) return;
        const category = methods.originalCategory(displayedCategory);
        if (!state.currentProtocol?.id || !protocol?.methods) return;
        const currentObservation = observation.sharedState.currentObservation;
        if (!currentObservation) return;
        state.duplicatingCategory = true;
        try {
          const protocolId = state.currentProtocol.id;
          const currentIndex = methods.getCategoryIndex(category);
          const newOrder = currentIndex + 1;

          // La copie garde le groupe et la fin explicite. L'observable de fin
          // n'est pas recopié : l'API en crée un neuf, au nom unique, avec la
          // catégorie (une copie porterait un nom sans lien avec la catégorie).
          const meta: Record<string, unknown> = {};
          const group = getCategoryGroup(category);
          if (group) {
            meta.group = group;
          }
          if (
            hasExplicitStateEnd(category) &&
            category.action !== ProtocolItemActionEnum.Discrete
          ) {
            meta.explicitEnd = true;
          }

          const newCategory = await protocolService.addCategory({
            protocolId,
            name: `${category.name} (${t('dialogs.saveAs.copySuffix')})`,
            description: category.description,
            action: category.action,
            order: newOrder,
            ...(Object.keys(meta).length > 0 ? { meta } : {}),
          });

          const children = visibleObservables(category.children);
          const copySuffix = t('dialogs.saveAs.copySuffix');
          for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (child.type === ProtocolItemTypeEnum.Observable) {
              const payload: Omit<AddObservableDto, 'type'> = {
                protocolId,
                parentId: newCategory.id,
                name: `${child.name} (${copySuffix})`,
                description: child.description,
                order: i,
              };
              if (child.action) {
                payload.action = child.action;
              }
              if (hasObservableGraphPreferences(child.graphPreferences)) {
                payload.graphPreferences = child.graphPreferences;
              }
              await protocolService.addObservable(payload);
            }
          }

          await protocol.methods.loadProtocol(currentObservation);
          await methods.loadProtocol();
          ensureCategoryExpanded(newCategory.id);
          void categoryGroups.syncCategoryGroupsWithProtocol();

          $q.notify({
            type: 'positive',
            message: t('protocolUi.duplicateCategorySuccess'),
          });
        } catch (error) {
          console.error('Failed to duplicate category:', error);
          $q.notify({
            type: 'negative',
            message: t('protocolUi.duplicateCategoryFailed'),
          });
        } finally {
          state.duplicatingCategory = false;
        }
      },

      onCategoryRemoved: async () => {
        await methods.loadProtocol();
        // Un groupe qui n'a plus de catégorie disparaît de la liste
        void categoryGroups.syncCategoryGroupsWithProtocol();
      },

      moveGroup: (name: string, direction: -1 | 1) => {
        void categoryGroups.saveCategoryGroups(
          moveCategoryGroup(effectiveCategoryGroups.value, name, direction)
        );
      },

      setGroupShowTitle: (name: string, showTitle: boolean) => {
        void categoryGroups.saveCategoryGroups(
          setCategoryGroupShowTitle(effectiveCategoryGroups.value, name, showTitle)
        );
      },

      renameGroup: (name: string) => {
        if (!state.currentProtocol?.id || state.savingGroups) return;
        $q.dialog({
          title: vt('protocolUi.groups.rename'),
          prompt: {
            model: name,
            type: 'text',
            label: vt('protocolUi.groups.renameLabel'),
            outlined: true,
            dense: true,
            isValid: (value: string) => value.trim().length > 0,
          },
          cancel: true,
        }).onOk(async (value: string) => {
          const to = value.trim();
          const currentObservation = observation.sharedState.currentObservation;
          if (!to || to === name || !state.currentProtocol?.id || !currentObservation) {
            return;
          }
          state.savingGroups = true;
          try {
            // Une écriture en attente ne doit pas réécrire l'ancien nom après coup
            await categoryGroups.whenIdle();
            const result = await protocolService.renameCategoryGroup({
              protocolId: state.currentProtocol.id,
              from: name,
              to,
            });
            // L'API a déjà enregistré la liste : mise à jour locale seulement
            categoryGroups.setLocalCategoryGroups(
              normalizeCategoryGroups(result?.categoryGroups)
            );
            await protocol.methods.loadProtocol(currentObservation);
            await methods.loadProtocol();
          } catch (error) {
            console.error('Failed to rename category group:', error);
            $q.notify({ type: 'negative', message: vt('protocolUi.groups.renameError') });
          } finally {
            state.savingGroups = false;
          }
        });
      },

      loadProtocol: async () => {
        try {
          state.loading = true;

          const currentProtocol = observation.protocol.sharedState.currentProtocol;
          state.currentProtocol = currentProtocol;

          // Parse the items JSON string to get the protocol data
          if (currentProtocol && currentProtocol._items) {
            try {
              const items = currentProtocol._items;

              // Check if this is the first load or a reload
              const isFirstLoad = state.treeData.length === 0;
              state.treeData = items;

              // Only expand all nodes on first load
              if (isFirstLoad) {
                await nextTick();
                initialExpandAllNodes();
              }
            } catch (e) {
              console.error('Failed to parse protocol items:', e);
              state.treeData = [];
            }
          } else {
            state.treeData = [];
          }
        } catch (error) {
          console.error('Failed to load protocol:', error);
        } finally {
          state.loading = false;
        }
      },

      openEditCategoryModal: (category: ProtocolItem) => {
        if (!state.currentProtocol?.id) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.cannotEditCategory'),
          });
          return;
        }

        if (!protocol || !protocol.methods) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.serviceUnavailable'),
          });
          console.error(
            'Protocol service is not properly initialized:',
            protocol
          );
          return;
        }

        // Trouver l'index de la catégorie dans le tableau
        const categoryIndex = state.treeData.findIndex(
          (c) => c.id === category.id
        );

        state.selectedCategory = methods.originalCategory(category);
        state.selectedCategoryIndex = categoryIndex;
        state.editCategoryModal = true;
      },

      openRemoveCategoryModal: (category: ProtocolItem) => {
        if (!state.currentProtocol?.id) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.cannotRemoveCategory'),
          });
          return;
        }

        if (!protocol || !protocol.methods) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.serviceUnavailable'),
          });
          console.error(
            'Protocol service is not properly initialized:',
            protocol
          );
          return;
        }

        state.selectedCategory = methods.originalCategory(category);
        state.removeCategoryModal = true;
      },

      openEditObservableModal: (observable: ProtocolItem) => {
        // L'observable de fin ne se modifie, ne se supprime ni ne se déplace seul
        if (isStateEndObservable(observable)) {
          return;
        }
        if (!state.currentProtocol?.id) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.cannotEditObservable'),
          });
          return;
        }

        if (!protocol || !protocol.methods) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.serviceUnavailable'),
          });
          console.error(
            'Protocol service is not properly initialized:',
            protocol
          );
          return;
        }

        const location = methods.getObservableLocation(observable.id);
        if (!location) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.parentCategoryNotFound'),
          });
          return;
        }

        // Créer une copie de l'observable avec la propriété order ajoutée
        const observableWithOrder = { 
          ...observable, 
          order: location.index 
        };

        state.selectedObservable = observableWithOrder;
        state.selectedObservableCategoryId = location.categoryId;
        state.editObservableModal = true;
      },

      openRemoveObservableModal: (observable: ProtocolItem) => {
        // L'observable de fin ne se modifie, ne se supprime ni ne se déplace seul
        if (isStateEndObservable(observable)) {
          return;
        }
        // Make sure we have a valid observable with an ID
        if (!observable || !observable.id) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.invalidObservable'),
          });
          return;
        }

        if (!state.currentProtocol?.id) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.cannotRemoveObservable'),
          });
          return;
        }

        if (!protocol || !protocol.methods) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.serviceUnavailable'),
          });
          console.error(
            'Protocol service is not properly initialized:',
            protocol
          );
          return;
        }

        const location = methods.getObservableLocation(observable.id);
        if (!location) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.parentCategoryNotFound'),
          });
          return;
        }

        state.selectedObservable = observable;
        state.selectedObservableCategoryId = location.categoryId;
        state.removeObservableModal = true;
      },

      openMoveObservableModal: (observable: ProtocolItem) => {
        // L'observable de fin ne se modifie, ne se supprime ni ne se déplace seul
        if (isStateEndObservable(observable)) {
          return;
        }
        if (!observable || !observable.id) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.invalidObservable'),
          });
          return;
        }

        if (!state.currentProtocol?.id) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.cannotMoveObservable'),
          });
          return;
        }

        if (!protocol || !protocol.methods) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.serviceUnavailable'),
          });
          console.error(
            'Protocol service is not properly initialized:',
            protocol
          );
          return;
        }

        const location = methods.getObservableLocation(observable.id);
        if (!location) {
          $q.notify({
            type: 'negative',
            message: t('protocolUi.parentCategoryNotFound'),
          });
          return;
        }

        state.selectedObservable = observable;
        state.selectedObservableCategoryId = location.categoryId;
        state.moveObservableModal = true;
      },
    };

    // Refresh display when edit category modal closes (success, cancel, or after error)
    watch(
      () => state.editCategoryModal,
      (isOpen) => {
        if (!isOpen) {
          methods.loadProtocol();
        }
      }
    );

    onMounted(() => {
      methods.loadProtocol();
    });

    return {
      vt,
      state,
      methods,
      computedState,
      displayTreeData,
      protocol,
      observation,
      ensureCategoryExpanded,
      emptyCategoryInlineRef,
      extraCategoryInlineRef,
      INLINE_OBSERVABLE_DRAFT_TYPE,
      CATEGORY_GROUP_HEADER_TYPE,
      categoryGroupNames,
      defaultExplicitEnd,
      profileCanApply: chronicleProfile.canApply,
      profileApplyBlocked: chronicleProfile.applyBlockedByRecording,
      chronicleProfileName: chronicleProfile.profile,
      removeChronicleProfile: chronicleProfile.removeProfile,
    };
  },
});
</script>

<style scoped lang="scss">
.protocol-cta-btn {
  background: #fff;
  border-radius: 0.5rem;
  font-weight: 500;
}

.protocol-tree-header {
  width: 100%;
}

.protocol-tree-header__label {
  min-width: 0;
}

.protocol-tree-header__name {
  cursor: default;
  max-width: 100%;
}

.protocol-tree-header__actions {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: repeat(6, 1.75rem);
  column-gap: 0.25rem;
  align-items: center;
  justify-items: center;
}

.protocol-tree-header__action-cell {
  width: 1.75rem;
  height: 1.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
}

.protocol-tree-header--draft {
  width: 100%;
  padding-left: 1.75rem;
}

.protocol-tree-header--drop-target {
  outline: 1px dashed var(--accent);
  outline-offset: 2px;
  border-radius: 0.25rem;
}

.protocol-group-header {
  padding-top: 0.25rem;
}

.protocol-group-header__icon {
  margin: 0 0.5rem 0 0.25rem;
  opacity: 0.7;
}

.protocol-drag-handle {
  cursor: grab;
  opacity: 0.55;
}

.protocol-drag-handle:active {
  cursor: grabbing;
}

:deep(.q-tree__node-header-content) {
  width: 100%;
}
</style>
