<template>
  <teleport to="body">
    <event-edit-panel
      v-if="controller.state.line"
      :key="controller.state.key"
      :line="controller.state.line"
      :anchor="controller.state.anchor"
      :initial-date="controller.state.initialDate"
      :initial-name="controller.state.initialName"
      :editing="!!controller.state.readingRef"
      :taken-names="controller.takenNames.value"
      :busy="controller.state.busy"
      :time-kind="controller.time.value.timeKind"
      :time-zone="controller.time.value.timeZone"
      :duration-origin="controller.time.value.durationOrigin"
      @date-change="controller.setPreview"
      @submit="controller.submit"
      @delete="controller.remove"
      @cancel="controller.close"
    />
  </teleport>
</template>

<script lang="ts">
import { defineComponent, onBeforeUnmount, type PropType } from 'vue';
import type { EventPanelController } from 'src/composables/use-event-panel';
import EventEditPanel from './EventEditPanel.vue';

/** Affiche le panneau d'événement piloté par `useEventPanel`, au-dessus de l'écran. */
export default defineComponent({
  name: 'EventPanelHost',
  components: { EventEditPanel },
  props: {
    controller: { type: Object as PropType<EventPanelController>, required: true },
  },
  setup(props) {
    onBeforeUnmount(() => props.controller.close());
  },
});
</script>
