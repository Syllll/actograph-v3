<template>
  <div class="atelier-rows" data-test="atelier-rows" @wheel="onWheel">
    <div
      class="atelier-rows__frame"
      :style="{ top: `${frame.top}px`, height: `${frame.height}px` }"
      data-test="atelier-rows-frame"
    >
      <template v-for="section in placed" :key="section.key">
        <div
          v-if="section.title"
          class="atelier-rows__group row items-center no-wrap"
          :style="section.title.style"
          :data-test="`atelier-group-${section.name}`"
        >
          <q-input
            :model-value="drafts[`g:${section.name}`] ?? section.name"
            class="col atelier-rows__group-name"
            dense
            borderless
            :readonly="readOnly"
            :aria-label="t('atelierUi.groupName')"
            data-test="atelier-group-name"
            @update:model-value="(value: string | number | null) => { drafts[`g:${section.name}`] = String(value ?? '') }"
            @focus="selectAll"
            @blur="renameGroup(section.name!)"
            @keydown.enter="blurTarget"
            @keydown.esc="cancelDraft(`g:${section.name}`, $event)"
          />
          <q-btn
            v-if="!readOnly"
            flat
            dense
            round
            size="sm"
            icon="mdi-plus"
            :aria-label="t('atelierUi.addRow')"
            :data-test="`atelier-add-row-${section.name}`"
            @click="addRow(section.name)"
          >
            <q-tooltip>{{ t('atelierUi.addRowIn', { group: section.name }) }}</q-tooltip>
          </q-btn>
          <q-btn
            v-if="!readOnly"
            flat
            dense
            round
            size="sm"
            icon="mdi-dots-vertical"
            :aria-label="t('atelierUi.groupMenu')"
            data-test="atelier-group-menu"
          >
            <q-menu>
              <q-list dense style="min-width: 200px">
                <q-item clickable v-close-popup :disable="section.first" @click="moveGroup(section.name!, -1)">
                  <q-item-section>{{ t('atelierUi.moveUp') }}</q-item-section>
                </q-item>
                <q-item clickable v-close-popup :disable="section.last" @click="moveGroup(section.name!, 1)">
                  <q-item-section>{{ t('atelierUi.moveDown') }}</q-item-section>
                </q-item>
                <q-separator />
                <q-item clickable v-close-popup data-test="atelier-group-delete" @click="ungroup(section.name!)">
                  <q-item-section>{{ t('atelierUi.deleteGroup') }}</q-item-section>
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
        </div>

        <div
          v-for="row in section.rows"
          :key="row.category.id"
          class="atelier-rows__row row items-center no-wrap"
          :class="{ 'atelier-rows__row--drop': dragState.overId === row.category.id }"
          :style="row.style"
          :data-test="`atelier-row-${row.category.id}`"
          @dragover="onDragOver($event, row.category)"
          @dragleave="dragState.overId = null"
          @drop="onDrop($event, row.category)"
        >
          <q-icon
            v-if="!readOnly"
            name="mdi-drag-vertical"
            class="atelier-rows__handle"
            draggable="true"
            :aria-label="t('atelierUi.reorder')"
            data-test="atelier-row-handle"
            @dragstart="onDragStart($event, row.category)"
            @dragend="dragState.draggedId = null; dragState.overId = null"
          />
          <q-input
            :model-value="drafts[`c:${row.category.id}`] ?? row.category.name"
            class="col atelier-rows__name"
            dense
            borderless
            :readonly="readOnly"
            :aria-label="t('atelierUi.rowName')"
            data-test="atelier-row-name"
            @update:model-value="(value: string | number | null) => { drafts[`c:${row.category.id}`] = String(value ?? '') }"
            @focus="selectAll"
            @blur="renameCategory(row.category)"
            @keydown.enter="blurTarget"
            @keydown.esc="cancelDraft(`c:${row.category.id}`, $event)"
          />
          <q-btn
            v-if="!readOnly"
            flat
            dense
            round
            size="sm"
            icon="mdi-dots-vertical"
            :aria-label="t('atelierUi.rowMenu')"
            data-test="atelier-row-menu"
          >
            <q-menu>
              <q-list dense style="min-width: 220px">
                <q-item clickable v-close-popup :disable="!canMove(row.category, -1)" data-test="atelier-row-up" @click="moveCategory(row.category, -1)">
                  <q-item-section>{{ t('atelierUi.moveUp') }}</q-item-section>
                </q-item>
                <q-item clickable v-close-popup :disable="!canMove(row.category, 1)" data-test="atelier-row-down" @click="moveCategory(row.category, 1)">
                  <q-item-section>{{ t('atelierUi.moveDown') }}</q-item-section>
                </q-item>
                <q-item clickable data-test="atelier-row-group">
                  <q-item-section>{{ t('atelierUi.changeGroup') }}</q-item-section>
                  <q-item-section side><q-icon name="mdi-chevron-right" /></q-item-section>
                  <q-menu anchor="top end" self="top start">
                    <q-list dense style="min-width: 200px">
                      <q-item
                        v-for="name in groupNames"
                        :key="name"
                        clickable
                        v-close-popup
                        :disable="name === row.group"
                        @click="setGroup(row.category, name)"
                      >
                        <q-item-section>{{ name }}</q-item-section>
                      </q-item>
                      <q-item clickable v-close-popup data-test="atelier-row-new-group" @click="setGroup(row.category, newGroupName())">
                        <q-item-section>{{ t('atelierUi.newGroup') }}</q-item-section>
                      </q-item>
                      <q-item v-if="row.group" clickable v-close-popup @click="setGroup(row.category, null)">
                        <q-item-section>{{ t('atelierUi.noGroup') }}</q-item-section>
                      </q-item>
                    </q-list>
                  </q-menu>
                </q-item>
                <q-separator />
                <q-item clickable v-close-popup class="text-negative" data-test="atelier-row-delete" @click="askRemove(row.category)">
                  <q-item-section>{{ t('atelierUi.deleteRow') }}</q-item-section>
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
        </div>

        <q-btn
          v-if="!readOnly && section.addStyle && !section.title"
          flat
          dense
          no-caps
          size="sm"
          icon="mdi-plus"
          class="atelier-rows__add"
          :style="section.addStyle"
          :label="t('atelierUi.addRow')"
          :data-test="`atelier-add-row-${section.name ?? 'none'}`"
          @click="addRow(section.name)"
        />
      </template>
    </div>

    <div
      class="atelier-rows__footer"
      :style="{ top: `${frame.top + frame.height}px`, maxHeight: `calc(100% - ${frame.top + frame.height}px)` }"
    >
      <div class="atelier-rows__footer-content column">
        <!-- L'écran réserve cette hauteur sous le graphe : rien n'est coupé en bas. -->
        <q-resize-observer @resize="onFooterResize" />
        <q-btn
          v-if="!readOnly"
          flat
          dense
          no-caps
          align="left"
          icon="mdi-plus-box-outline"
          :label="t('atelierUi.addGroup')"
          data-test="atelier-add-group"
          @click="addGroup"
        />
        <slot name="footer" />
        <q-btn-dropdown
          v-if="unplaced.length > 0"
          flat
          dense
          no-caps
          align="left"
          icon="mdi-eye-off-outline"
          :label="t('atelierUi.withoutRow', { count: unplaced.length })"
          data-test="atelier-without-row"
        >
          <q-list dense style="min-width: 220px">
            <q-item
              v-for="category in unplaced"
              :key="category.id"
              :clickable="canAddRange(category)"
              v-close-popup
              :data-test="`atelier-unplaced-${category.id}`"
              @click="(event: MouseEvent) => addRange(category, event)"
            >
              <q-item-section>{{ category.name }}</q-item-section>
              <q-item-section v-if="canAddRange(category)" side>
                <q-icon name="mdi-plus" size="xs" />
              </q-item-section>
            </q-item>
          </q-list>
        </q-btn-dropdown>
      </div>
    </div>

    <RemoveCategoryModal
      v-model="removeState.open"
      :category="removeState.category"
      :title="t('atelierUi.deleteRow')"
      :message="removeState.message"
      warning=""
      :ok-label="t('rangesUi.delete')"
      remove-readings
      @category-removed="onRemoved"
    />
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, reactive, watch, type PropType } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { getCategoryGroup, ProtocolItemActionEnum } from '@actograph/core';
import type { GraphRowLayout } from '@actograph/graph';
import type { ProtocolItem } from '@services/observations/protocol.service';
import { useObservation } from 'src/composables/use-observation';
import { useProtocolEditing } from 'src/composables/use-protocol-editing';
import { useRangeEditing } from 'src/composables/use-range-editing';
import { useEventEditing } from 'src/composables/use-event-editing';
import { drawerCategorySections, nextAvailableName } from 'src/utils/protocol-groups';
import RemoveCategoryModal from 'src/pages/userspace/protocol/_components/RemoveCategoryModal.vue';

/** Hauteur d'une ligne de la colonne (px) : centrée sur son bandeau. */
const LINE_HEIGHT = 28;
const TITLE_HEIGHT = 26;
const ADD_HEIGHT = 22;

type Style = Record<string, string>;
const at = (top: number, height: number): Style => ({ top: `${Math.round(top)}px`, height: `${height}px` });

/**
 * Colonne des lignes du graphe : un titre éditable par groupe, une ligne par
 * catégorie (nom éditable, poignée, menu court), posés à la hauteur des
 * bandeaux d'après la disposition du moteur (`layout`, pixels relatifs au
 * canevas ; `frame` : place du canevas dans la colonne). Les catégories sans
 * ligne sur le graphe sont listées à part. Toute écriture passe par
 * `useProtocolEditing` (suppression : confirmation de la page Protocole).
 */
export default defineComponent({
  name: 'AtelierRowsColumn',
  components: { RemoveCategoryModal },
  props: {
    layout: { type: Object as PropType<GraphRowLayout | null>, default: null },
    frame: { type: Object as PropType<{ top: number; height: number }>, required: true },
    readOnly: { type: Boolean, default: false },
    /** Canevas du graphe : la molette sur la colonne lui est transmise. */
    canvas: { type: Object as PropType<HTMLElement | null>, default: null },
    /** Groupe créé avant le montage de la colonne : son titre est mis en saisie. */
    focusGroup: { type: String as PropType<string | null>, default: null },
  },
  emits: {
    /** Hauteur (px) dont le pied a besoin pour tout montrer. */
    'footer-height': (height: number) => height >= 0,
  },
  setup(props, { emit }) {
    const { t } = useI18n();
    const $q = useQuasar();
    const observation = useObservation();
    // Les ajouts se voient dans la colonne : pas de notification de succès.
    const editing = useProtocolEditing({ notifySuccess: false });
    const rangeEditing = useRangeEditing();
    const events = useEventEditing();

    const items = computed(() =>
      ((observation.protocol.sharedState.currentProtocol?._items ?? []) as ProtocolItem[])
        .filter((item) => item.type === 'category'));
    const sections = computed(() =>
      drawerCategorySections(items.value, observation.sharedState.currentObservation?.meta?.categoryGroups));
    const groupNames = computed(() => editing.categoryGroupNames.value);

    const rowOf = (categoryId: string) =>
      props.layout?.rows.find((row) => row.kind === 'category' && row.categoryId === categoryId) ?? null;
    const titleOf = (name: string) =>
      props.layout?.rows.find((row) => row.kind === 'group-title' && row.groupName === name) ?? null;

    /** Sections posées sur les bandeaux ; les catégories sans ligne n'y sont pas. */
    const placed = computed(() => {
      const groupSections = sections.value.filter((section) => section.group);
      return sections.value.map((section, sectionIndex) => {
        const name = section.group?.name ?? null;
        const extents = section.categories
          .map((category) => ({ category, extent: rowOf(category.id) }))
          .filter((entry) => entry.extent !== null);
        const rows = extents.map(({ category, extent }) => ({
          category,
          group: getCategoryGroup(category),
          style: at(extent!.top + extent!.height / 2 - LINE_HEIGHT / 2, LINE_HEIGHT),
        }));
        const firstTop = extents[0]?.extent?.top ?? null;
        const last = extents[extents.length - 1]?.extent ?? null;
        const titleRow = name ? titleOf(name) : null;
        let title: { style: Style } | null = null;
        if (name && titleRow) {
          title = { style: at(titleRow.top + titleRow.height / 2 - TITLE_HEIGHT / 2, TITLE_HEIGHT) };
        } else if (name && firstTop !== null) {
          title = { style: at(firstTop - TITLE_HEIGHT - 2, TITLE_HEIGHT) };
        }
        const groupIndex = groupSections.indexOf(section);
        return {
          // Clé indépendante du nom : renommer la grande catégorie ne doit pas
          // recréer la section, sinon un champ en cours de saisie dans une de
          // ses lignes perd son focus et sa frappe.
          key: section.categories[0]?.id ?? `section-${sectionIndex}`,
          name,
          title,
          first: groupIndex === 0,
          last: groupIndex === groupSections.length - 1,
          rows,
          addStyle: last ? at(last.top + last.height + 2, ADD_HEIGHT) : null,
        };
      });
    });

    // Les lignes d'événements (trait vertical) ont leurs propres boutons.
    const eventLineIds = computed(() => new Set(events.eventLines.value.map((line) => line.categoryId)));
    const unplaced = computed(() => (props.layout
      ? items.value.filter((category) => rowOf(category.id) === null && !eventLineIds.value.has(category.id))
      : []));

    /** Une catégorie continue sans ligne reçoit une plage par sa liste (éditeur ancré au clic). */
    const canAddRange = (category: ProtocolItem) => !props.readOnly && rangeEditing.available.value
      && rangeEditing.categoryOptions.value.some((option) => option.categoryId === category.id);
    const addRange = (category: ProtocolItem, event: MouseEvent) => {
      if (!canAddRange(category)) return;
      void rangeEditing.openEditor(
        { categoryId: category.id, start: null, end: null },
        { anchor: { clientX: event.clientX, clientY: event.clientY } },
      );
    };

    /** Textes en cours de saisie (clé `c:<catégorie>` ou `g:<groupe>`), écrits à la sortie du champ. */
    const drafts = reactive<Record<string, string>>({});
    const takeDraft = (key: string): string | null => {
      if (!(key in drafts)) return null;
      const value = drafts[key].trim();
      delete drafts[key];
      return value;
    };
    const cancelDraft = (key: string, event: KeyboardEvent) => {
      delete drafts[key];
      (event.target as HTMLElement | null)?.blur();
    };

    const renameCategory = (category: ProtocolItem) => {
      const name = takeDraft(`c:${category.id}`);
      if (name && name !== category.name) void editing.updateCategory(category.id, { name });
    };
    /** Vers le nom d'un autre groupe : fusion des deux, après accord. */
    const renameGroup = async (name: string) => {
      const value = takeDraft(`g:${name}`);
      if (!value || value === name || !editing.canRenameGroup()) return;
      const existing = groupNames.value.find((group) => group !== name
        && group.trim().toLocaleLowerCase() === value.toLocaleLowerCase());
      if (existing) {
        const merge = await new Promise<boolean>((resolve) => {
          $q.dialog({
            title: t('atelierUi.mergeGroupsTitle'),
            message: t('atelierUi.mergeGroupsMessage', { from: name, to: existing }),
            cancel: { flat: true, noCaps: true, label: t('dialogs.cancel') },
            ok: { unelevated: true, noCaps: true, color: 'accent', label: t('atelierUi.mergeGroupsOk') },
            persistent: false,
          }).onOk(() => resolve(true)).onCancel(() => resolve(false)).onDismiss(() => resolve(false));
        });
        if (merge) await editing.renameGroup(name, existing);
        return;
      }
      await editing.renameGroup(name, value);
    };
    const ungroup = (name: string) => { void editing.ungroupCategories(name); };
    const setGroup = (category: ProtocolItem, group: string | null) => {
      void editing.updateCategory(category.id, { group });
    };
    /** Voisine réelle dans la section (lignes sans bandeau comprises), comme la page Protocole. */
    const canMove = (category: ProtocolItem, direction: -1 | 1) =>
      editing.categoryNeighborIndex(category, direction) !== -1;
    const moveCategory = (category: ProtocolItem, direction: -1 | 1) => {
      void editing.moveCategory(category, direction);
    };
    const moveGroup = (name: string, direction: -1 | 1) => editing.moveGroup(name, direction);

    const newRowName = () => nextAvailableName(t('atelierUi.newRowName'), items.value.map((item) => item.name));
    const newGroupName = () => nextAvailableName(t('atelierUi.newGroupName'), groupNames.value);

    /** Nom à saisir dès qu'il paraît dans la colonne (ligne ou titre neufs), texte sélectionné. */
    const pendingFocus = reactive({ selector: null as string | null, tries: 0 });
    let focusTimer: ReturnType<typeof setTimeout> | null = null;
    // Le nom paraît quand le moteur a placé la ligne : quelques essais espacés.
    const focusPending = () => {
      if (focusTimer) clearTimeout(focusTimer);
      focusTimer = null;
      if (!pendingFocus.selector) return;
      const input = document.querySelector<HTMLInputElement>(pendingFocus.selector);
      if (input) {
        pendingFocus.selector = null;
        input.focus();
        input.select();
      } else if (++pendingFocus.tries > 30) {
        pendingFocus.selector = null;
      } else {
        focusTimer = setTimeout(focusPending, 100);
      }
    };
    onBeforeUnmount(() => { if (focusTimer) clearTimeout(focusTimer); });
    watch(() => [props.layout, items.value.length], () => { void nextTick(focusPending); });
    watch(() => props.focusGroup, (group) => {
      if (!group) return;
      pendingFocus.tries = 0;
      pendingFocus.selector = `[data-test="atelier-group-${CSS.escape(group)}"] input`;
      void nextTick(focusPending);
    }, { immediate: true });

    const addRow = async (group: string | null, focus: 'row' | 'group' = 'row') => {
      const name = newRowName();
      // Réglages de la chronique pour une nouvelle catégorie (fin explicite comprise).
      const added = await editing.addCategory({
        name,
        action: ProtocolItemActionEnum.Continuous,
        group,
        explicitEnd: editing.defaultExplicitEnd.value,
      });
      if (!added) return;
      const created = items.value.find((item) => item.name === name);
      if (!created) return;
      pendingFocus.tries = 0;
      pendingFocus.selector = focus === 'group' && group
        ? `[data-test="atelier-group-${CSS.escape(group)}"] input`
        : `[data-test="atelier-row-${CSS.escape(created.id)}"] input[data-test=atelier-row-name]`;
      void nextTick(focusPending);
    };
    const addGroup = () => addRow(newGroupName(), 'group');

    const removeState = reactive({ open: false, category: null as ProtocolItem | null, message: '' });
    /** Sans plage, la ligne part sans question ; sinon la confirmation dit combien. */
    const askRemove = (category: ProtocolItem) => {
      const total = rangeEditing.stateRanges.value.categories
        .find((entry) => entry.categoryId === category.id)?.ranges.length ?? 0;
      if (total === 0) {
        void editing.removeCategory(category.id);
        return;
      }
      Object.assign(removeState, {
        open: true,
        category,
        message: t(total === 1 ? 'atelierUi.removeRowOne' : 'atelierUi.removeRow', { name: category.name, count: total }),
      });
    };
    const onRemoved = async () => {
      const current = observation.sharedState.currentObservation;
      if (current) await observation.protocol.methods.loadProtocol(current);
      void editing.syncCategoryGroupsWithProtocol();
    };

    const dragState = reactive({ draggedId: null as string | null, overId: null as string | null });
    const onDragStart = (event: DragEvent, category: ProtocolItem) => {
      dragState.draggedId = category.id;
      event.dataTransfer?.setData('text/plain', category.id);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    };
    const onDragOver = (event: DragEvent, target: ProtocolItem) => {
      if (!dragState.draggedId || !editing.isCategoryDropAllowed(dragState.draggedId, target)) return;
      event.preventDefault();
      dragState.overId = target.id;
    };
    const onDrop = (event: DragEvent, target: ProtocolItem) => {
      event.preventDefault();
      const draggedId = dragState.draggedId ?? event.dataTransfer?.getData('text/plain') ?? null;
      dragState.draggedId = null;
      dragState.overId = null;
      if (draggedId) void editing.reorderCategory(draggedId, target);
    };

    /** La molette sur la colonne fait défiler et zoomer le graphe comme sur le canevas. */
    const onWheel = (event: WheelEvent) => {
      if (!props.canvas) return;
      // Pied trop long pour sa place : la molette le fait défiler.
      const footer = (event.target as HTMLElement | null)?.closest?.('.atelier-rows__footer');
      if (footer && footer.scrollHeight > footer.clientHeight) return;
      event.preventDefault();
      props.canvas.dispatchEvent(new WheelEvent('wheel', event));
    };

    const onFooterResize = (size: { height: number }) => emit('footer-height', Math.ceil(size.height));

    const blurTarget = (event: KeyboardEvent) => (event.target as HTMLElement | null)?.blur();
    const selectAll = (event: FocusEvent) => (event.target as HTMLInputElement | null)?.select?.();

    return {
      t,
      canAddRange,
      addRange,
      drafts,
      cancelDraft,
      placed,
      unplaced,
      groupNames,
      renameCategory,
      renameGroup,
      ungroup,
      selectAll,
      setGroup,
      canMove,
      moveCategory,
      moveGroup,
      newGroupName,
      addRow,
      addGroup,
      removeState,
      askRemove,
      onRemoved,
      dragState,
      onDragStart,
      onDragOver,
      onDrop,
      onWheel,
      onFooterResize,
      blurTarget,
    };
  },
});
</script>

<style scoped lang="scss">
.atelier-rows {
  position: relative;
  height: 100%;
  overflow: hidden;
  border-right: 1px solid var(--line);
}

.atelier-rows__frame {
  position: absolute;
  left: 0;
  right: 0;
  overflow: hidden;
}

.atelier-rows__group,
.atelier-rows__row,
.atelier-rows__add {
  position: absolute;
  left: 8px;
  right: 4px;
}

.atelier-rows__group-name :deep(input) {
  font-weight: 600;
  color: var(--text-strong);
}

.atelier-rows__row {
  padding-left: 2px;
  border-radius: 4px;

  &:hover {
    background: var(--tint);
  }
}

.atelier-rows__row--drop {
  outline: 2px dashed var(--accent);
}

.atelier-rows__name :deep(input) {
  font-size: 0.9rem;
}

.atelier-rows__name,
.atelier-rows__group-name {
  :deep(.q-field__control),
  :deep(.q-field__native) {
    min-height: 0;
    height: 26px;
    padding: 0;
  }
}

.atelier-rows__handle {
  cursor: grab;
  color: var(--text-muted);
  font-size: 18px;
}

.atelier-rows__add {
  right: auto;
  min-height: 0;
  padding: 0 6px;
  color: var(--text-muted);
}

.atelier-rows__footer {
  position: absolute;
  left: 0;
  right: 0;
  overflow: hidden auto;
}

.atelier-rows__footer-content {
  position: relative;
  padding: 6px 4px 4px 8px;
  gap: 2px;
  align-items: flex-start;

  :deep(.q-btn) {
    font-size: 0.9rem;
  }

  :deep(.atelier-events) {
    align-self: stretch;
  }
}
</style>
