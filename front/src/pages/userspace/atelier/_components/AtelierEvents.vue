<template>
  <div class="atelier-events column" data-test="atelier-events">
    <q-btn
      v-if="editable && events.eventLines.value.length === 0"
      flat
      dense
      no-caps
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

    <teleport to="body">
      <event-edit-panel
        v-if="panel.line"
        :key="panel.key"
        :line="panel.line"
        :anchor="panel.anchor"
        :initial-date="panel.initialDate"
        :initial-name="panel.initialName"
        :editing="!!panel.readingRef"
        :taken-names="takenNames(panel.line)"
        :busy="panel.busy"
        :time-kind="ranges.timeKind.value"
        :time-zone="ranges.timeZone.value"
        :duration-origin="ranges.durationOrigin.value"
        @submit="submit"
        @delete="removeEvent"
        @cancel="close"
      />
    </teleport>

    <RemoveCategoryModal
      v-model="removeState.open"
      :category="removeState.category"
      :title="t('atelierUi.deleteRow')"
      :message="removeState.message"
      warning=""
      :ok-label="t('rangesUi.delete')"
      @category-removed="onRemoved"
    />
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { VerticalLineHit } from '@actograph/graph';
import type { ProtocolItem } from '@services/observations/protocol.service';
import { useEventEditing, type EventLine, type NewEvent } from 'src/composables/use-event-editing';
import { useRangeEditing, type RangeEditAnchor } from 'src/composables/use-range-editing';
import { useProtocolEditing } from 'src/composables/use-protocol-editing';
import { nextAvailableName } from 'src/utils/protocol-groups';
import { useObservation } from 'src/composables/use-observation';
import EventEditPanel from 'src/components/ranges/EventEditPanel.vue';
import RemoveCategoryModal from 'src/pages/userspace/protocol/_components/RemoveCategoryModal.vue';

/**
 * Lignes d'événements dans la colonne, comme les autres lignes : nom
 * modifiable, « + » pour poser un événement, menu pour supprimer la ligne
 * (confirmation seulement si elle porte des événements). Un clic sur un
 * trait ou son nom (`openEvent`, relayé par l'écran) rouvre le petit
 * panneau pour corriger ou supprimer l'événement. Le panneau ne se ferme
 * qu'après l'écriture. Écriture par `useEventEditing` et `useProtocolEditing`.
 */
export default defineComponent({
  name: 'AtelierEvents',
  components: { EventEditPanel, RemoveCategoryModal },
  props: {
    readOnly: { type: Boolean, default: false },
    /** Date proposée dans le panneau (par exemple la fin de la plage visible). */
    suggestedDate: { type: Date, default: null },
  },
  setup(props) {
    const { t } = useI18n();
    // Dans cet écran, le début recule sans question (réglage de l'écran).
    const events = useEventEditing({ notifySuccess: false, confirmStartMove: async () => true });
    const editing = useProtocolEditing({ notifySuccess: false });
    const ranges = useRangeEditing();
    const observation = useObservation();
    const editable = computed(() => !props.readOnly && events.available.value);
    let count = 0;
    const panel = reactive({
      key: 0,
      line: null as EventLine | null,
      anchor: null as RangeEditAnchor | null,
      initialDate: null as Date | null,
      initialName: '',
      readingRef: null as string | null,
      busy: false,
    });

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

    /** Intitulés des autres lignes (un nom est unique dans le protocole). */
    const takenNames = (line: EventLine) => protocolItems()
      .filter((item) => item.type === 'category' && item.id !== line.categoryId)
      .flatMap((item) => (item.children ?? []).map((child) => child.name));

    const show = (line: EventLine, anchor: RangeEditAnchor | null, initial: { date: Date | null; name: string; readingRef: string | null }) => {
      Object.assign(panel, {
        key: ++count,
        line,
        anchor,
        initialDate: initial.date,
        initialName: initial.name,
        readingRef: initial.readingRef,
        busy: false,
      });
    };
    const open = (line: EventLine, event: MouseEvent) => {
      if (!editable.value) return;
      const rect = (event.currentTarget as HTMLElement | null)?.getBoundingClientRect();
      show(line, rect ? { clientX: rect.left, clientY: rect.bottom } : null,
        { date: props.suggestedDate, name: '', readingRef: null });
    };
    /** Événement désigné sur le graphe : correction ou suppression. */
    const openEvent = (hit: VerticalLineHit, anchor: RangeEditAnchor | null) => {
      if (!editable.value) return;
      const line = events.eventLines.value.find((entry) => entry.categoryId === hit.categoryId);
      const found = events.findEvent(hit);
      if (!line || !found) return;
      show(line, anchor, { date: found.date, name: found.name, readingRef: found.readingRef });
    };
    const close = () => { panel.line = null; };
    const submit = async (event: NewEvent) => {
      if (panel.busy) return;
      panel.busy = true;
      const done = panel.readingRef
        ? await events.updateEvent(panel.readingRef, { name: event.name, date: event.date })
        : await events.addEvent(event);
      panel.busy = false;
      if (done) close();
    };
    const removeEvent = async () => {
      if (!panel.readingRef || panel.busy) return;
      panel.busy = true;
      const done = await events.deleteEvent(panel.readingRef);
      panel.busy = false;
      if (done) close();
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
      ranges,
      editable,
      panel,
      addingLine,
      addLine,
      takenNames,
      open,
      openEvent,
      close,
      submit,
      removeEvent,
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
    background: rgba(0, 0, 0, 0.03);
  }
}

.atelier-events__icon {
  color: rgba(0, 0, 0, 0.45);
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
