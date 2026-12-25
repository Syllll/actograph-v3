<template>
  <div class="atelier-events column" data-test="atelier-events">
    <q-btn
      v-if="editable && events.eventLines.value.length === 0"
      flat
      dense
      no-caps
      no-wrap
      align="left"
      class="atelier-events__add-line"
      icon="mdi-format-vertical-align-center"
      :label="t('atelierUi.addEventLine')"
      :disable="addingLine"
      data-test="atelier-add-event-line"
      @click="addLine"
    />
    <div
      v-for="line in events.eventLines.value"
      :key="line.categoryId"
      class="atelier-events__line row items-center no-wrap"
      :data-test="`atelier-event-line-${line.categoryId}`"
    >
      <q-icon name="mdi-format-vertical-align-center" class="atelier-events__icon" />
      <q-input
        :model-value="drafts[line.categoryId] ?? line.categoryName"
        class="col atelier-events__name"
        dense
        borderless
        :readonly="readOnly"
        :aria-label="t('atelierUi.eventLineName')"
        data-test="atelier-event-line-name"
        @update:model-value="(value: string | number | null) => { drafts[line.categoryId] = String(value ?? '') }"
        @focus="selectAll"
        @blur="rename(line)"
        @keydown.enter="blurTarget"
        @keydown.esc="cancelDraft(line.categoryId, $event)"
      />
      <q-btn
        v-if="editable"
        flat
        dense
        round
        size="sm"
        icon="mdi-plus"
        :aria-label="t('atelierUi.addEvent')"
        :data-test="`atelier-add-event-${line.categoryId}`"
        @click="open(line, $event)"
      >
        <q-tooltip>{{ t('atelierUi.addEvent') }}</q-tooltip>
      </q-btn>
      <q-btn
        v-if="!readOnly"
        flat
        dense
        round
        size="sm"
        icon="mdi-dots-vertical"
        :aria-label="t('atelierUi.rowMenu')"
        data-test="atelier-event-line-menu"
      >
        <q-menu>
          <q-list dense style="min-width: 200px">
            <q-item clickable v-close-popup class="text-negative" data-test="atelier-event-line-delete" @click="askRemove(line)">
              <q-item-section>{{ t('atelierUi.deleteRow') }}</q-item-section>
            </q-item>
          </q-list>
        </q-menu>
      </q-btn>
    </div>

    <event-panel-host :controller="panel" />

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
import { computed, defineComponent, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProtocolItem } from '@services/observations/protocol.service';
import { useEventEditing, type EventLine } from 'src/composables/use-event-editing';
import { useEventPanel } from 'src/composables/use-event-panel';
import { useProtocolEditing } from 'src/composables/use-protocol-editing';
import { nextAvailableName } from 'src/utils/protocol-groups';
import { useObservation } from 'src/composables/use-observation';
import EventPanelHost from 'src/components/ranges/EventPanelHost.vue';
import RemoveCategoryModal from 'src/pages/userspace/protocol/_components/RemoveCategoryModal.vue';

/**
 * Lignes d'événements dans la colonne, comme les autres lignes : nom
 * modifiable, « + » pour poser un événement, menu pour supprimer la ligne
 * (confirmation seulement si elle porte des événements). Un événement posé se
 * corrige depuis le graphe (`useGraphAdjusting`), dans le même petit panneau
 * (`useEventPanel`). Écriture par `useEventEditing` et `useProtocolEditing`.
 */
export default defineComponent({
  name: 'AtelierEvents',
  components: { EventPanelHost, RemoveCategoryModal },
  props: {
    readOnly: { type: Boolean, default: false },
    /** Date proposée dans le panneau (par exemple la fin de la plage visible). */
    suggestedDate: { type: Date, default: null },
  },
  setup(props) {
    const { t } = useI18n();
    const events = useEventEditing({ notifySuccess: false });
    const editing = useProtocolEditing({ notifySuccess: false });
    // Dans cet écran, le début recule sans question (réglage de l'écran).
    const panel = useEventPanel({ confirmStartMove: async () => true });
    const observation = useObservation();
    const editable = computed(() => !props.readOnly && events.available.value);

    const protocolItems = () => (observation.protocol.sharedState.currentProtocol?._items ?? []) as ProtocolItem[];

    const addingLine = ref(false);
    const addLine = async () => {
      if (addingLine.value) return;
      addingLine.value = true;
      try {
        await events.addEventLine(nextAvailableName(t('atelierUi.eventLineName'), protocolItems().map((item) => item.name)));
      } finally {
        addingLine.value = false;
      }
    };

    const open = (line: EventLine, event: MouseEvent) => {
      if (!editable.value) return;
      const rect = (event.currentTarget as HTMLElement | null)?.getBoundingClientRect();
      panel.create(line.categoryId, props.suggestedDate, rect ? { clientX: rect.left, clientY: rect.bottom } : null);
    };

    const drafts = reactive<Record<string, string>>({});
    const cancelDraft = (key: string, event: KeyboardEvent) => {
      delete drafts[key];
      (event.target as HTMLElement | null)?.blur();
    };
    const rename = (line: EventLine) => {
      if (!(line.categoryId in drafts)) return;
      const name = drafts[line.categoryId].trim();
      delete drafts[line.categoryId];
      if (name && name !== line.categoryName) void editing.updateCategory(line.categoryId, { name });
    };
    const selectAll = (event: FocusEvent) => (event.target as HTMLInputElement | null)?.select?.();
    const blurTarget = (event: KeyboardEvent) => (event.target as HTMLElement | null)?.blur();

    const removeState = reactive({ open: false, category: null as ProtocolItem | null, message: '' });
    const askRemove = (line: EventLine) => {
      const category = protocolItems().find((item) => item.id === line.categoryId) ?? null;
      if (!category) return;
      const total = events.eventsOf(line.categoryId).length;
      if (total === 0) {
        void editing.removeCategory(line.categoryId);
        return;
      }
      Object.assign(removeState, {
        open: true,
        category,
        message: t(total === 1 ? 'atelierUi.removeEventLineOne' : 'atelierUi.removeEventLine', { name: line.categoryName, count: total }),
      });
    };
    const onRemoved = () => editing.syncCategoryGroupsWithProtocol();

    return {
      t,
      events,
      editable,
      panel,
      addingLine,
      addLine,
      open,
      drafts,
      cancelDraft,
      rename,
      selectAll,
      blurTarget,
      removeState,
      askRemove,
      onRemoved,
    };
  },
});
</script>

<style scoped lang="scss">
.atelier-events__line {
  min-height: 28px;
  padding-left: 2px;
  border-radius: 4px;

  &:hover {
    background: var(--tint);
  }
}

.atelier-events__icon {
  color: var(--text-muted);
  font-size: 18px;
}

.atelier-events__name {
  :deep(input) {
    font-size: 0.9rem;
  }

  :deep(.q-field__control),
  :deep(.q-field__native) {
    min-height: 0;
    height: 26px;
    padding: 0;
  }
}

.atelier-events__add-line {
  font-size: 0.9rem;
}
</style>
