<template>
  <div class="popup-view-root position-relative">
    <McpChangeNotice />
    <div v-if="state.loading || (isWeb && !state.hydrated && !state.error)" class="fit column items-center justify-center">
      <q-spinner color="primary" size="48px" />
      <div class="text-body2 q-mt-md text-grey">{{ $t('observation.popupLoading') }}</div>
    </div>
    <div v-else-if="state.error" class="fit column items-center justify-center">
      <q-icon name="error" size="48px" color="negative" />
      <div class="text-body1 q-mt-md text-negative">{{ state.error }}</div>
    </div>
    <template v-else>
      <VideoPlayer v-if="componentName === 'video'" />
      <template v-else-if="componentName === 'buttons'">
        <q-banner v-if="popout.sharedState.videoHidden && observation.sharedState.isPlaying"
          dense role="alert" class="bg-orange-1 text-dark">{{ $t('observationTabs.hidden') }}</q-banner>
        <ButtonsSideIndex />
        <MiniGraphHost v-if="isWeb" active />
      </template>
      <div v-else class="fit column items-center justify-center">
        <q-icon name="error" size="48px" color="negative" />
        <div class="text-body1 q-mt-md">{{ $t('observation.popupComponentNotFound') }}</div>
      </div>

      <div
        v-if="popoutComponent && !state.hydrated"
        class="popup-hydration-overlay column items-center justify-center"
      >
        <q-spinner color="primary" size="40px" />
        <div class="text-body2 q-mt-md text-grey-7">
          {{ $t('observation.popupLoading') }}
        </div>
      </div>
    </template>
  </div>
</template>

<script lang="ts">
import { defineComponent, computed, reactive, onMounted, onUnmounted, watchEffect } from 'vue';
import { isWeb } from 'src/platform/runtime';
import { useRoute } from 'vue-router';
import MiniGraphHost from 'src/components/mini-graph/MiniGraphHost.vue';
import McpChangeNotice from '../_components/mcp/McpChangeNotice.vue';
import VideoPlayer from './_components/VideoPlayer.vue';
import ButtonsSideIndex from './_components/buttons-side/Index.vue';
import { useObservation } from 'src/composables/use-observation';
import { usePopout, PopoutComponent } from 'src/composables/use-popout';
import { useWindowSync } from 'src/composables/use-window-sync';
import { useI18n } from 'vue-i18n';

export default defineComponent({
  name: 'PopupView',

  components: {
    McpChangeNotice,
    VideoPlayer,
    ButtonsSideIndex,
    MiniGraphHost,
  },

  props: {
    component: {
      type: String,
      default: '',
    },
  },

  setup(props) {
    const route = useRoute();
    const { t } = useI18n();
    const observation = useObservation();
    const popout = usePopout();
    const windowSync = useWindowSync();
    const componentName = computed(() => props.component || '');

    // Pas de bandeau ici : le nom de la chronique est dans le titre de la fenêtre.
    watchEffect(() => {
      const name = observation.sharedState.currentObservation?.name;
      if (name) document.title = `${name} - ${isWeb ? t('web.title') : 'ActoGraph'}`;
    });

    const state = reactive({
      loading: false,
      hydrated: false,
      error: '' as string,
    });

    // Composant incrusté (vidéo / boutons) si reconnu.
    const popoutComponent: PopoutComponent | null =
      props.component === 'video' || props.component === 'buttons'
        ? props.component
        : null;

    let heartbeatTimer: number | null = null;
    let hydrationTimeout: number | null = null;
    let lifecycleSignaled = false;
    const unsubscribers: Array<() => void> = [];

    const clearHydrationTimeout = () => {
      if (hydrationTimeout !== null) {
        clearTimeout(hydrationTimeout);
        hydrationTimeout = null;
      }
    };

    // Signale la fermeture de la fenêtre pop-out pour réintégrer le panneau
    // dans la fenêtre principale (appelé sur unmount ET beforeunload).
    const signalClosed = () => {
      if (lifecycleSignaled || !popoutComponent) return;
      lifecycleSignaled = true;
      if (heartbeatTimer !== null) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      clearHydrationTimeout();
      popout.markClosed(popoutComponent);
      if (isWeb) {
        state.hydrated = false;
        state.error = t('observationTabs.disconnected');
        observation.methods.closeObservation();
      }
    };

    const handleBeforeUnload = () => signalClosed();
    const disconnect = () => {
      signalClosed();
      window.close();
    };
    const heartbeat = () => {
      if (isWeb && (!window.opener || window.opener.closed)) {
        disconnect();
        return;
      }
      if (popoutComponent) popout.heartbeat(popoutComponent);
    };

    onMounted(async () => {
      const observationId = route.query.observationId;
      if (!observationId) {
        state.error = t('observation.popupMissingChronicleId');
        return;
      }

      const id = Number(observationId);
      if (!Number.isFinite(id) || id <= 0) {
        state.error = t('observation.popupInvalidChronicleId');
        return;
      }

      const owner = route.query.owner;
      if (isWeb) {
        if (!popoutComponent || !window.opener || typeof owner !== 'string' || !/^[a-f0-9-]{36}$/i.test(owner)) {
          state.error = t('observationTabs.disconnected');
          return;
        }
        unsubscribers.push(windowSync.on('owner:closed', disconnect));
        window.addEventListener('pagehide', signalClosed);
        window.addEventListener('actograph:logout', disconnect);
        document.addEventListener('visibilitychange', heartbeat);
      } else {
        windowSync.setObservationId(id);
      }

      unsubscribers.push(
        windowSync.on('hydrate:complete', () => {
          if (isWeb && (lifecycleSignaled || !windowSync.canEdit(id))) return;
          state.hydrated = true;
          clearHydrationTimeout();
          if (isWeb && popoutComponent) {
            popout.markOpened(popoutComponent);
            heartbeat();
          }
        })
      );

      unsubscribers.push(
        windowSync.on('popout:close-requested', (payload: { component?: unknown }) => {
          if (!popoutComponent || payload?.component !== popoutComponent) return;
          signalClosed();
          window.close();
        })
      );

      state.loading = true;
      try {
        await observation.methods.loadObservation(id);
        if (isWeb) {
          if (lifecycleSignaled) return;
          windowSync.setObservationId(id, owner as string);
        }

        if (popoutComponent) {
          const comp = popoutComponent;
          // Informer la fenêtre principale que ce panneau est désormais incrusté.
          if (!isWeb) popout.markOpened(comp);
          // Heartbeat pour permettre la réintégration en cas de fermeture brutale.
          heartbeatTimer = window.setInterval(heartbeat, popout.heartbeatIntervalMs);
          window.addEventListener('beforeunload', handleBeforeUnload);
        }

        // Demander l'état "vivant" à l'owner (relevés non encore persistés, etc.).
        // Tant que `hydrate:complete` n'est pas reçu, l'overlay empêche les clics
        // précoces de créer un état local non diffusé ou écrasé par l'hydratation.
        if (popoutComponent) {
          windowSync.broadcast('hydrate:request');
          hydrationTimeout = window.setTimeout(() => {
            hydrationTimeout = null;
            if (isWeb) signalClosed();
            else state.hydrated = true;
          }, isWeb ? 150000 : 3000);
        } else {
          state.hydrated = true;
        }
      } catch (error) {
        console.error('Erreur lors du chargement de la chronique:', error);
        if (isWeb && !lifecycleSignaled) {
          windowSync.setObservationId(id, owner as string);
          signalClosed();
        }
        state.error = t('observation.popupChronicleLoadError');
      } finally {
        state.loading = false;
      }
    });

    onUnmounted(() => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (isWeb) {
        window.removeEventListener('pagehide', signalClosed);
        window.removeEventListener('actograph:logout', disconnect);
        document.removeEventListener('visibilitychange', heartbeat);
      }
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      clearHydrationTimeout();
      signalClosed();
    });

    return {
      isWeb,
      observation,
      popout,
      componentName,
      popoutComponent,
      state,
    };
  },
});
</script>

<style scoped>
/* La route popup rend sous pages/Index.vue (un <router-view> nu, sans q-layout).
   Or html/body/#q-app { height:100% } est commenté globalement (_layout.scss),
   donc .fit (height:100%) s'effondrait à 0 => écran blanc même avec le bon
   routage. On donne au root une hauteur de viewport définie (100vh) pour que
   les enfants .fit et les composants (VideoPlayer/ButtonsSide) aient une
   hauteur de référence. */
.popup-view-root {
  width: 100%;
  height: 100vh;
  box-sizing: border-box;
}

.popup-hydration-overlay {
  position: absolute;
  inset: 0;
  z-index: 1000;
  background: color-mix(in srgb, var(--surface) 85%, transparent);
  backdrop-filter: blur(1px);
  pointer-events: all;
}
</style>
