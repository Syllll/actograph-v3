<template>
  <div class="atelier-events row items-center" data-test="atelier-events">
    <q-btn
      v-if="!readOnly && events.eventLines.value.length === 0"
      flat
      dense
      no-caps
      size="sm"
      align="left"
      icon="mdi-format-vertical-align-center"
      :label="t('atelierUi.addEventLine')"
      data-test="atelier-add-event-line"
      @click="addLine"
    />
    <q-btn
      v-for="line in events.eventLines.value"
      v-show="!readOnly"
      :key="line.categoryId"
      flat
      dense
      no-caps
      size="sm"
      align="left"
      icon="mdi-plus"
      :label="events.eventLines.value.length > 1 ? t('atelierUi.addEventIn', { line: line.categoryName }) : t('atelierUi.addEvent')"
      :data-test="`atelier-add-event-${line.categoryId}`"
      @click="open(line, $event)"
    />
    <teleport to="body">
      <event-edit-panel
        v-if="panel.line"
        :key="panel.key"
        :line="panel.line"
        :anchor="panel.anchor"
        :initial-date="panel.initialDate"
        :time-kind="ranges.timeKind.value"
        :time-zone="ranges.timeZone.value"
        :duration-origin="ranges.durationOrigin.value"
        @submit="submit"
        @cancel="close"
      />
    </teleport>
  </div>
</template>

<script lang="ts">
import { defineComponent, reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import { useEventEditing, type EventLine, type NewEvent } from 'src/composables/use-event-editing';
import { useRangeEditing, type RangeEditAnchor } from 'src/composables/use-range-editing';
import { nextAvailableName } from 'src/utils/protocol-groups';
import { useObservation } from 'src/composables/use-observation';
import EventEditPanel from 'src/components/ranges/EventEditPanel.vue';

/**
 * Événements : « + ligne d'événements » tant qu'aucune ligne en trait
 * vertical n'existe, puis « + événement » par ligne, qui ouvre un petit
 * panneau (intitulé et date) près du bouton. Écriture par `useEventEditing`.
 */
export default defineComponent({
  name: 'AtelierEvents',
  components: { EventEditPanel },
  props: {
    readOnly: { type: Boolean, default: false },
    /** Date proposée dans le panneau (par exemple la fin de la plage visible). */
    suggestedDate: { type: Date, default: null },
  },
  setup(props) {
    const { t } = useI18n();
    const events = useEventEditing();
    const ranges = useRangeEditing();
    const observation = useObservation();
    let count = 0;
    const panel = reactive({
      key: 0,
      line: null as EventLine | null,
      anchor: null as RangeEditAnchor | null,
      initialDate: null as Date | null,
    });

    const addLine = () => {
      const names = (observation.protocol.sharedState.currentProtocol?._items ?? []).map((item) => item.name);
      void events.addEventLine(nextAvailableName(t('atelierUi.eventLineName'), names));
    };
    const open = (line: EventLine, event: MouseEvent) => {
      const rect = (event.currentTarget as HTMLElement | null)?.getBoundingClientRect();
      Object.assign(panel, {
        key: ++count,
        line,
        anchor: rect ? { clientX: rect.left, clientY: rect.bottom } : null,
        initialDate: props.suggestedDate,
      });
    };
    const close = () => { panel.line = null; };
    const submit = async (event: NewEvent) => {
      close();
      await events.addEvent(event);
    };

    return { t, events, ranges, panel, addLine, open, close, submit };
  },
});
</script>
