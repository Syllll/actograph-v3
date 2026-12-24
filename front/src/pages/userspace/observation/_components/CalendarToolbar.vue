<template>
  <div class="calendar-toolbar row items-center q-pa-sm q-gutter-md">
    <q-btn
      v-if="showAttachVideo"
      flat
      outline
      color="primary"
      icon="videocam"
      :label="$t('observation.attachVideo')"
      :title="attachVideoTitle"
      size="sm"
      :disable="attachVideoBlocked"
      @click="handleAttachVideo"
    />
  </div>
</template>

<script lang="ts">
import { defineComponent, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAttachVideo } from 'src/chronicle-types/use-attach-video';
import { useObservation } from 'src/composables/use-observation';

export default defineComponent({
  name: 'CalendarToolbar',

  props: {
    attachInProgress: {
      type: Boolean,
      default: false,
    },
  },

  emits: ['update:attachInProgress'],

  setup(props, { emit }) {
    const observation = useObservation();
    const { t } = useI18n();
    const { canAttachVideo, attachVideo } = useAttachVideo();

    const showAttachVideo = computed(() => {
      return observation.isChronometerMode.value
        && !observation.sharedState.currentObservation?.videoPath;
    });

    const attachVideoBlocked = computed(() => props.attachInProgress || !canAttachVideo.value);

    const attachVideoTitle = computed(() => {
      return attachVideoBlocked.value
        ? t('observation.attachVideoBlockedTooltip')
        : t('observation.attachVideoTooltip');
    });

    const handleAttachVideo = () => attachVideo((busy) => emit('update:attachInProgress', busy));

    return {
      showAttachVideo,
      attachVideoBlocked,
      attachVideoTitle,
      handleAttachVideo,
    };
  },
});
</script>

<style scoped>
.calendar-toolbar {
  background-color: rgba(255, 255, 255, 0.95);
  border-bottom: 1px solid var(--separator);
  flex-shrink: 0;
  min-height: 0;
  height: auto;
}

.body--dark .calendar-toolbar {
  background-color: rgba(30, 30, 30, 0.95);
}
</style>
