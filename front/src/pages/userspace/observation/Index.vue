<template>
  <DPage>
    <template #header><chronicle-header /></template>
    <WorkspacePanels
      :class="{ 'video-workspace': hasVideo }"
      first-icon="mdi-view-grid-outline" :first-label="$t('web.mobile.board')"
      second-icon="mdi-format-list-bulleted" :second-label="$t('web.mobile.readings')"
    >
    <div ref="containerRef" class="fit column no-wrap">
      <q-splitter
        v-if="hasVideo"
        :key="`video-splitter-${observation.sharedState.currentObservation?.id || 'new'}`"
        v-model="videoSplit"
        :horizontal="!sideBySideVideo"
        :style="{ height: state.containerHeight + 'px' }"
        :limits="[10, 75]"
      >
        <template v-slot:before>
          <div class="video-panel-wrapper column fit position-relative">
            <template v-if="!popout.sharedState.video">
              <VideoPlayer class="col" />
              <q-btn
                icon="open_in_new"
                flat
                round
                dense
                size="sm"
                class="popout-btn"
                :title="$t(isWeb ? 'observationTabs.detachVideo' : 'observation.popoutVideoTooltip')"
                :disable="!observation.sharedState.currentObservation?.id"
                @click="methods.popOutVideo"
              />
            </template>
            <div v-else class="popout-placeholder col column items-center justify-center q-pa-lg">
              <q-banner v-if="popout.sharedState.videoHidden && observation.sharedState.isPlaying"
                dense role="alert" class="bg-orange-1 text-dark">{{ $t('observationTabs.hidden') }}</q-banner>
              <template v-else>
                <q-icon name="open_in_new" size="48px" color="grey-6" />
                <div class="text-subtitle1 q-mt-md text-grey-7">{{ $t(isWeb ? 'observationTabs.videoDetached' : 'observation.popoutVideoActive') }}</div>
              </template>
              <q-btn
                outline
                color="primary"
                :label="$t('observation.popoutBringBack')"
                @click="methods.bringBackVideo"
                class="q-mt-md"
              />
            </div>
          </div>
        </template>

        <template v-slot:separator>
          <q-avatar
            color="accent"
            text-color="white"
            size="md"
            :icon="sideBySideVideo ? 'mdi-arrow-left-right' : 'mdi-arrow-up-down'"
            :class="sideBySideVideo ? 'readings-resize-handle' : 'video-resize-handle'"
            :aria-label="$t('observation.resizeVideoPanesTooltip')"
          >
            <q-tooltip>{{ $t('observation.resizeVideoPanesTooltip') }}</q-tooltip>
          </q-avatar>
        </template>

        <template v-slot:after>
          <div class="fit column no-wrap">
            <q-splitter
              v-model="state.splitterModel"
              class="col workspace-split"
              before-class="observation-plateau-panel"
              after-class="observation-readings-panel"
              unit="px"
              reverse
              emit-immediately
              :limits="readingsSplitterLimits"
            >
              <template v-slot:before>
                <div class="buttons-panel-wrapper column fit position-relative">
                  <template v-if="!popout.sharedState.buttons">
                    <ButtonsSideIndex
                      class="col"
                      :popout-handler="methods.popOutButtons"
                      :attach-in-progress="state.attachInProgress"
                    />
                  </template>
                  <div v-else class="popout-placeholder col column items-center justify-center q-pa-lg">
                    <q-icon name="open_in_new" size="48px" color="grey-6" />
                    <div class="text-subtitle1 q-mt-md text-grey-7">{{ $t(isWeb ? 'observationTabs.buttonsDetached' : 'observation.popoutButtonsActive') }}</div>
                    <q-btn
                      outline
                      color="primary"
                      :label="$t('observation.popoutBringBack')"
                      @click="methods.bringBackButtons"
                      class="q-mt-md"
                    />
                  </div>
                </div>
              </template>
              <template v-slot:separator>
                <q-avatar
                  color="accent"
                  text-color="white"
                  size="md"
                  icon="mdi-arrow-left-right"
                  class="readings-resize-handle"
                  :aria-label="$t('observation.resizeReadingsPanesTooltip')"
                >
                  <q-tooltip>{{ $t('observation.resizeReadingsPanesTooltip') }}</q-tooltip>
                </q-avatar>
              </template>
              <template v-slot:after>
                <ReadingsSideIndex @content-width="onReadingsContentWidth" />
              </template>
            </q-splitter>
          </div>
        </template>
      </q-splitter>

      <div
        v-else
        class="fit column no-wrap"
      >
        <CalendarToolbar
          v-if="showAttachVideoToolbar"
          v-model:attach-in-progress="state.attachInProgress"
          class="col-auto"
        />

        <q-splitter
          v-model="state.splitterModel"
          class="col workspace-split"
          before-class="observation-plateau-panel"
          after-class="observation-readings-panel"
          unit="px"
          reverse
          emit-immediately
          :limits="readingsSplitterLimits"
        >
          <template v-slot:before>
            <div class="buttons-panel-wrapper column fit position-relative">
              <template v-if="!popout.sharedState.buttons">
                <ButtonsSideIndex
                  class="col"
                  :popout-handler="methods.popOutButtons"
                  :attach-in-progress="state.attachInProgress"
                />
              </template>
              <div v-else class="popout-placeholder col column items-center justify-center q-pa-lg">
                <q-icon name="open_in_new" size="48px" color="grey-6" />
                <div class="text-subtitle1 q-mt-md text-grey-7">{{ $t(isWeb ? 'observationTabs.buttonsDetached' : 'observation.popoutButtonsActive') }}</div>
                <q-btn
                  outline
                  color="primary"
                  :label="$t('observation.popoutBringBack')"
                  @click="methods.bringBackButtons"
                  class="q-mt-md"
                />
              </div>
            </div>
          </template>
          <template v-slot:separator>
            <q-avatar
              color="accent"
              text-color="white"
              size="md"
              icon="mdi-arrow-left-right"
              class="readings-resize-handle"
              :aria-label="$t('observation.resizeReadingsPanesTooltip')"
            >
              <q-tooltip>{{ $t('observation.resizeReadingsPanesTooltip') }}</q-tooltip>
            </q-avatar>
          </template>
          <template v-slot:after>
            <ReadingsSideIndex @content-width="onReadingsContentWidth" />
          </template>
        </q-splitter>
      </div>
    </div>
    </WorkspacePanels>
  </DPage>
</template>

<script lang="ts">
import { compactWorkspace } from 'src/composables/use-drawer';
import WorkspacePanels from '../_components/WorkspacePanels.vue';
import ChronicleHeader from 'src/components/chronicle-identity/ChronicleHeader.vue';
import { defineComponent, reactive, ref, computed, onMounted, onUnmounted } from 'vue';
import { isWeb } from 'src/platform/runtime';
import { openPanelWindow } from '@utils/panel-window';
import { useQuasar } from 'quasar';
import { isManualEntry } from '@actograph/core';
import { serviceT } from 'src/i18n/service-translate';
import ButtonsSideIndex from './_components/buttons-side/Index.vue';
import ReadingsSideIndex from './_components/readings-side/Index.vue';
import CalendarToolbar from './_components/CalendarToolbar.vue';
import VideoPlayer from './_components/VideoPlayer.vue';
import { useObservation } from 'src/composables/use-observation';
import { usePopout, PopoutComponent } from 'src/composables/use-popout';

export default defineComponent({
  components: {
    ChronicleHeader,
    WorkspacePanels,
    ButtonsSideIndex,
    ReadingsSideIndex,
    CalendarToolbar,
    VideoPlayer,
  },

  setup() {
    const $q = useQuasar();
    const notify = isWeb ? $q.notify : undefined;
    const sideBySideVideo = computed(() => compactWorkspace.value
      && $q.screen.width >= 640 && $q.screen.width > $q.screen.height);
    const observation = useObservation();
    const popout = usePopout();
    const containerRef = ref<HTMLElement | null>(null);

    // Panneau vidéo uniquement en chronomètre avec fichier : en calendrier un
    // videoPath orphelin (import / bascule de mode) ne doit pas ouvrir une zone vide.
    const hasVideo = computed(() => {
      return observation.isChronometerMode.value
        && !isManualEntry(observation.sharedState.currentObservation)
        && !!observation.sharedState.currentObservation?.videoPath;
    });

    const showAttachVideoToolbar = computed(() => {
      return observation.isChronometerMode.value
        && !isManualEntry(observation.sharedState.currentObservation)
        && !observation.sharedState.currentObservation?.videoPath;
    });

    const state = reactive({
      splitterModel: 0,
      videoSplitterModel: 25,
      compactVideoSplit: 40,
      containerHeight: 600,
      attachInProgress: false,
    });

    const videoSplit = computed({
      get: () => compactWorkspace.value ? state.compactVideoSplit : state.videoSplitterModel,
      set: (value: number) => {
        if (compactWorkspace.value) state.compactVideoSplit = value;
        else state.videoSplitterModel = value;
      },
    });

    const READINGS_PANEL_MIN_PX = 240;
    const BUTTONS_PANEL_MIN_PX = 200;
    const readingsContentWidth = ref(0);
    const containerWidth = ref(0);
    let hasAppliedDefaultReadingsWidth = false;

    const readingsSplitterLimits = computed((): [number, number] => {
      const containerCap = containerWidth.value > 0
        ? Math.max(READINGS_PANEL_MIN_PX, containerWidth.value - BUTTONS_PANEL_MIN_PX)
        : Infinity;
      return [READINGS_PANEL_MIN_PX, containerCap];
    });

    const clampReadingsSplitter = () => {
      const [min, max] = readingsSplitterLimits.value;
      if (!Number.isFinite(max)) return;
      if (state.splitterModel > max) state.splitterModel = max;
      if (state.splitterModel < min) state.splitterModel = min;
    };

    const onReadingsContentWidth = (width: number) => {
      if (width <= 0 || width === readingsContentWidth.value) return;
      const previousWidth = readingsContentWidth.value;
      readingsContentWidth.value = width;
      if (!hasAppliedDefaultReadingsWidth) {
        hasAppliedDefaultReadingsWidth = true;
        state.splitterModel = width;
      } else if (previousWidth > 0 && state.splitterModel === previousWidth) {
        state.splitterModel = width;
      }
      clampReadingsSplitter();
    };

    const popoutWindows: Record<PopoutComponent, Window | null> = isWeb ? popout.windows : {
      video: null,
      buttons: null,
    };

    const openPopout = (component: PopoutComponent, width: number, height: number) => {
      const observationId = observation.sharedState.currentObservation?.id;
      if (!observationId) return;

      const left = window.screenX + 50;
      const top = window.screenY + 50;
      // On reconstruit une URL propre pour le pop-out à partir de l'origin de
      // l'app, plutôt que de réutiliser la search string héritée (qui contient
      // `targetRoute=/gateway` -> redirigerait le pop-out vers l'accueil au boot,
      // et `serverPort=undefined` en dev -> pollue l'URL). On ne conserve
      // `serverPort` que s'il s'agit d'un port réel (mode prod Electron, où l'API
      // tourne sur 127.0.0.1:serverPort). En dev, http.utils tombe sur API_URL
      // et n'a pas besoin de serverPort.
      const appUrl = new URL(window.location.href);
      const cleanUrl = new URL(appUrl.href);
      cleanUrl.search = '';
      cleanUrl.hash = '';
      const serverPort = appUrl.searchParams.get('serverPort');
      if (serverPort && /^\d+$/.test(serverPort)) {
        cleanUrl.searchParams.set('serverPort', serverPort);
      }
      const baseUrl = cleanUrl.toString();
      const ownerId = isWeb ? popout.ownerId.value : null;
      if (isWeb && !ownerId) return;
      const popup = openPanelWindow(
        `${baseUrl}#/popup/${component}?observationId=${observationId}${ownerId ? '&owner=' + ownerId : ''}`,
        `actograph-${component}${ownerId ? '-' + ownerId : ''}`,
        `width=${width},height=${height},left=${left},top=${top},resizable=yes`,
      );

      if (popup) {
        popoutWindows[component] = popup;
        popout.markOpened(component, popup);
      } else if (isWeb) {
        notify?.({ type: 'warning', message: serviceT('observationTabs.blocked') });
      }
    };

    const popOutVideo = () => openPopout('video', 800, 600);
    const popOutButtons = () => openPopout('buttons', 400, 600);

    // Réintègre un panneau. La demande BroadcastChannel couvre le cas où la
    // fenêtre principale n'a plus la référence `Window` locale (refresh, reload).
    const bringBack = (component: PopoutComponent) => {
      popout.requestClose(component);

      const ref = popoutWindows[component];
      if (ref && !ref.closed) {
        try {
          ref.close();
        } catch (_) {
          /* ignore */
        }
      }

      popoutWindows[component] = null;
      popout.markClosed(component);
    };

    const methods = {
      popOutVideo,
      popOutButtons,
      bringBackVideo: () => bringBack('video'),
      bringBackButtons: () => bringBack('buttons'),
    };

    const updateContainerHeight = () => {
      if (containerRef.value) {
        containerWidth.value = containerRef.value.clientWidth;
        const height = containerRef.value.clientHeight;
        if (height > 0) {
          state.containerHeight = height;
        }
      }
    };

    let resizeObserver: ResizeObserver | null = null;

    onMounted(() => {
      updateContainerHeight();

      const containerWidth = containerRef.value?.clientWidth ?? 0;
      if (containerWidth > 0 && state.splitterModel === 0) {
        state.splitterModel = Math.round(containerWidth * 0.5);
      }

      if (containerRef.value) {
        resizeObserver = new ResizeObserver(() => {
          updateContainerHeight();
          clampReadingsSplitter();
        });
        resizeObserver.observe(containerRef.value);
      }

      window.addEventListener('resize', updateContainerHeight);
    });

    onUnmounted(() => {
      if (resizeObserver && containerRef.value) {
        resizeObserver.unobserve(containerRef.value);
        resizeObserver.disconnect();
      }
      window.removeEventListener('resize', updateContainerHeight);
    });

    return {
      isWeb,
      observation,
      popout,
      containerRef,
      hasVideo,
      showAttachVideoToolbar,
      sideBySideVideo,
      videoSplit,
      state,
      methods,
      readingsSplitterLimits,
      onReadingsContentWidth,
    };
  },
});
</script>

<style scoped>
.video-resize-handle {
  cursor: ns-resize;
}

.readings-resize-handle {
  cursor: col-resize;
}

:deep(.observation-plateau-panel) {
  min-width: 0;
}

:deep(.observation-readings-panel) {
  min-width: 0;
}

.buttons-panel-wrapper {
  min-width: 0;
}

.popout-btn {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 10;
}

.popout-placeholder {
  background-color: var(--surface);
  color: var(--text-muted);
  text-align: center;
}
</style>
