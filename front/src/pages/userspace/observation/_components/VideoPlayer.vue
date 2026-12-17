<template>
  <!-- No video message (shown when in chronometer mode but no videoPath in observation) -->
  <!-- If videoPath exists, show video container (even if loading) -->
  <div v-if="observation.isChronometerMode.value && !observation.sharedState.currentObservation?.videoPath" class="no-video-message column items-center justify-center q-pa-lg">
    <q-icon name="videocam_off" size="48px" color="grey-6" />
    <div class="text-h6 q-mt-md text-grey-6">{{ $t('observation.noVideoLoaded') }}</div>
    <div class="text-caption q-mt-xs text-grey-6">{{ $t('observation.noVideoHint') }}</div>
    <q-btn
      :label="$t('observation.attachVideo')"
      color="primary"
      icon="videocam"
      @click="methods.selectVideoFile"
      class="q-mt-md"
    />
  </div>
  
  <!-- Video player container (shown when video is loaded or when videoPath exists) -->
  <!-- IMPORTANT: Ne pas afficher en mode calendrier -->
  <div v-else-if="observation.isChronometerMode.value" class="video-player-container column">
    <!-- Video container -->
    <div class="video-wrapper col">
      <!-- WebKit reports MEDIA_ERR_SRC_NOT_SUPPORTED for an empty src.
           Wait for the local File or the prompt to select it again. -->
      <video
        v-if="!isWeb || videoSrc"
        ref="videoRef"
        :src="videoSrc"
        class="video-element"
        :controls="false"
        playsinline
        @loadedmetadata="methods.handleVideoLoaded"
        @seeked="methods.handleSeeked"
        @timeupdate="methods.handleTimeUpdate"
        @play="methods.handlePlay"
        @pause="methods.handlePause"
        @ended="methods.handleEnded"
        @error="methods.handleVideoError"
        @loadstart="state.isLoading = true"
      >
        {{ $t('observation.videoBrowserUnsupported') }}
      </video>
      
              <!-- Error message overlay -->
              <div v-if="state.videoError" class="video-error-overlay column items-center justify-center q-pa-lg">
                <q-icon name="error_outline" size="48px" color="negative" />
                <div class="text-h6 q-mt-md text-center">{{ state.videoError }}</div>
                <div v-if="state.currentVideoPath" class="text-caption text-grey-6 q-mt-xs text-center">
                  {{ $t('observation.videoExpectedFile') }} {{ getFileName(state.currentVideoPath) }}
                </div>
                <q-btn
                  :label="$t('observation.selectNewVideoFile')"
                  color="primary"
                  @click="methods.selectVideoFile"
                  class="q-mt-md"
                />
              </div>
      
      <!-- Loading indicator -->
      <div v-if="state.isLoading && !state.videoError" class="video-loading-overlay column items-center justify-center">
        <q-spinner color="primary" size="48px" />
        <div class="text-subtitle1 q-mt-md">{{ $t('observation.videoLoadingLabel') }}</div>
      </div>
      
      <!-- Custom timeline with notches - Unique clickable timeline -->
      <div class="timeline-container" @click="handleTimelineClick">
        <div class="timeline-track">
          <div
            class="timeline-progress"
            :style="{ width: `${state.progressPercent}%` }"
          ></div>
          <!-- Current position marker -->
          <div
            class="timeline-current-position"
            :style="{ left: `${state.progressPercent}%` }"
          ></div>
          <!-- Notches for each reading -->
          <div
            v-for="(reading, index) in readings.sharedState.currentReadings"
            :key="reading.id || reading.tempId || index"
            class="timeline-notch"
            :style="{ left: `${getNotchPosition(reading)}%` }"
            :title="getNotchTooltip(reading)"
            @click.stop="handleNotchClick(reading)"
          ></div>
        </div>
      </div>
    </div>

    <!-- Controls bar -->
    <div class="video-controls col-auto">
      <div class="row items-center q-pa-sm q-gutter-md">
        <!-- Volume controls -->
        <div class="row items-center q-gutter-xs">
          <q-icon name="volume_up" size="sm" />
          <q-slider
            v-model="state.volume"
            :min="0"
            :max="100"
            style="width: 80px"
            dense
            @update:model-value="handleVolumeChange"
          />
        </div>
        
        <!-- Playback speed control -->
        <q-select
          v-model="state.playbackRate"
          :options="playbackSpeeds"
          option-label="label"
          emit-value
          map-options
          dense
          outlined
          style="min-width: 70px"
          @update:model-value="methods.handlePlaybackRateChange"
        >
          <template v-slot:selected>
            <span class="text-caption">{{ state.playbackRate }}x</span>
          </template>
        </q-select>
        
        <!-- Time display -->
        <div class="row items-center q-gutter-xs">
          <span class="text-caption">{{ formatTime(state.currentTime) }}</span>
          <span class="text-caption">/</span>
          <span class="text-caption">{{ formatTime(state.duration) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, reactive, ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { useObservation } from 'src/composables/use-observation';
import { useWindowSync } from 'src/composables/use-window-sync';
import { IReading, ObservationModeEnum, ReadingTypeEnum } from '@services/observations/interface';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { pauseObservationWithFeedback } from './observation-session-actions';
import { getObservationTimeZone } from '@actograph/core';
import { isWeb } from 'src/platform/runtime';
import { saveVideoPosition } from 'src/platform/observation-session';

export default defineComponent({
  name: 'VideoPlayer',

  setup() {
    const $q = useQuasar();
    const { t } = useI18n();
    const observation = useObservation();
    const windowSync = useWindowSync();
    const { sharedState: readingsState, methods: readingsMethods } = observation.readings;
    const videoRef = ref<HTMLVideoElement | null>(null);

    // After Terminer, startTime is null and isPlaying is false. Video
    // timeupdate/pause must not rewrite elapsedTime from currentTime, or the
    // session chip stays on "paused" instead of "ended".
    const shouldSyncObservationClockFromVideo = () =>
      observation.sharedState.isPlaying
      || observation.sharedState.startTime != null;

    /**
     * État réactif du lecteur vidéo
     * 
     * - isPlaying : Indique si la vidéo est en cours de lecture
     * - currentTime : Temps actuel de la vidéo en secondes
     * - duration : Durée totale de la vidéo en secondes
     * - volume : Volume de la vidéo (0-100)
     * - playbackRate : Vitesse de lecture (1.0 = vitesse normale)
     * - progressPercent : Pourcentage de progression (0-100) pour la barre de progression
     * - videoError : Message d'erreur si le chargement échoue
     * - isLoading : Indicateur de chargement de la vidéo
     */
    const state = reactive({
      isPlaying: false,
      currentTime: 0,
      duration: 0,
      volume: 100,
      playbackRate: 1.0, // Normal speed (1x)
      progressPercent: 0,
      videoError: null as string | null,
      isLoading: false,
      currentVideoPath: null as string | null, // Stocke le chemin actuel pour afficher le nom du fichier en cas d'erreur
    });

    // Après remplacement de fichier, seek vers le temps d'observation déjà atteint
    // avant de resynchroniser (évite qu'un timeupdate à 0 écrase elapsedTime).
    // Conservé jusqu'à l'événement seeked (pas seulement loadedmetadata).
    let pendingSeekSeconds: number | null = null;
    let videoSelectInProgress = false;
    let loadGeneration = 0;
    let lastLoadRetry = -1;

    // Available playback speeds
    const playbackSpeeds = [
      { label: '0.25x', value: 0.25 },
      { label: '0.5x', value: 0.5 },
      { label: '0.75x', value: 0.75 },
      { label: '1x', value: 1.0 },
      { label: '1.25x', value: 1.25 },
      { label: '1.5x', value: 1.5 },
      { label: '1.75x', value: 1.75 },
      { label: '2x', value: 2.0 },
    ];

    // Video source URL (reactive)
    const videoSrc = ref<string>('');

    /**
     * Convertit un chemin de fichier en URL file:// pour Electron
     * 
     * Cette fonction est nécessaire car Electron nécessite des URLs file:// pour
     * charger des fichiers locaux dans le renderer process. Le protocole file://
     * permet au navigateur de streamer la vidéo directement depuis le disque sans
     * charger tout le fichier en mémoire (optimisation majeure pour les gros fichiers).
     * 
     * @param filePath - Chemin absolu du fichier (ex: "C:/Videos/démo1.mp4" ou "/home/user/video.mp4")
     * @returns URL file:// encodée (ex: "file:///C%3A/Videos/d%C3%A9mo1.mp4")
     */
    const pathToFileUrl = (filePath: string): string => {
      // Normaliser les séparateurs de chemin (Windows utilise \)
      let normalizedPath = filePath.replace(/\\/g, '/');
      
      // Supprimer le slash initial pour les chemins Windows (C:/)
      if (normalizedPath.match(/^[A-Z]:/i)) {
        normalizedPath = normalizedPath.replace(/^\//, '');
      }
      
      // Encoder chaque segment du chemin pour gérer les caractères spéciaux
      // (ex: espaces, accents, caractères Unicode)
      const encodedPath = normalizedPath
        .split('/')
        .map(segment => encodeURIComponent(segment))
        .join('/');
      
      return `file:///${encodedPath}`;
    };

    /**
     * Extrait le nom du fichier depuis un chemin complet
     * 
     * @param path - Chemin complet du fichier
     * @returns Nom du fichier uniquement
     */
    const getFileName = (path: string | null): string => {
      if (!path) return '';
      // Extraire le nom du fichier depuis le chemin
      const parts = path.split(/[/\\]/);
      return parts[parts.length - 1] || path;
    };

    // Format file size for display
    const formatFileSize = (bytes: number): string => {
      if (bytes === 0) return '0 B';
      const k = 1024;
      const sizes = ['B', 'KB', 'MB', 'GB'];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
    };

    // Maximum file size warning threshold (500 MB)
    const MAX_FILE_SIZE_WARNING = 500 * 1024 * 1024; // 500 MB

    /**
     * Charge un fichier vidéo en utilisant le protocole file://
     * 
     * Cette fonction utilise le protocole file:// pour charger la vidéo, ce qui permet
     * au navigateur de streamer la vidéo directement depuis le disque sans charger tout
     * le fichier en mémoire. C'est une optimisation majeure pour les gros fichiers vidéo.
     * 
     * Avant le chargement, elle vérifie :
     * - L'existence du fichier
     * - Le type de fichier (fichier vs dossier)
     * - La taille du fichier (avertissement si > 500 MB)
     * 
     * @param videoPath - Chemin absolu du fichier vidéo à charger
     */
    const loadVideoFile = async (videoPath: string) => {
      if (!videoPath) {
        videoSrc.value = '';
        state.currentVideoPath = null;
        return;
      }

      // Déjà chargé pour ce chemin : éviter un second load() qui remet currentTime à 0
      // et annule un pendingSeek (watchers path + observation peuvent tous deux tirer).
      if (
        state.currentVideoPath === videoPath
        && (videoSrc.value || (isWeb && state.isLoading))
        && !state.videoError
      ) {
        return;
      }

      const generation = ++loadGeneration;

      // Stocker le chemin actuel pour l'afficher en cas d'erreur
      state.currentVideoPath = videoPath;
      const fileName = getFileName(videoPath);

      try {
        state.isLoading = true;
        state.videoError = null;

        // The web bridge can request a File from another panel for this observation.
        let mediaUrl: string | null = null;
        if (window.api && window.api.getFileStats) {
          const statsResult = await window.api.getFileStats(videoPath);
          if (generation !== loadGeneration) return;
          if (isWeb && statsResult.exists) {
            mediaUrl = window.api.resolveMediaUrl?.(videoPath) ?? null;
          }

          if (!statsResult.success || !statsResult.exists || (isWeb && !mediaUrl)) {
            videoSrc.value = '';
            state.videoError = t('observation.videoMissingAtPath', { fileName });
            state.isLoading = false;
            pendingSeekSeconds = null;

            $q.notify({
              type: 'negative',
              message: t('observation.videoNotFoundTitle'),
              caption: t('observation.videoNotFoundCaption', { fileName }),
              timeout: 5000,
              actions: [
                {
                  label: t('observation.selectNewVideoFile'),
                  handler: () => {
                    methods.selectVideoFile();
                  },
                },
              ],
            });
            return;
          }

          if (!statsResult.isFile) {
            videoSrc.value = '';
            state.videoError = t('observation.videoPathNotFile', { fileName });
            state.isLoading = false;
            pendingSeekSeconds = null;
            return;
          }

          if (!isWeb && statsResult.size && statsResult.size > MAX_FILE_SIZE_WARNING) {
            const sizeStr = formatFileSize(statsResult.size);
            $q.notify({
              type: 'warning',
              message: t('observation.largeVideoFile', { size: sizeStr }),
              caption: t('observation.largeVideoFileCaption'),
              timeout: 3000,
            });
          }
        }

        if (generation !== loadGeneration) return;

        // The source change triggers loading without resetting a pending seek.
        videoSrc.value = isWeb ? (mediaUrl ?? '') : pathToFileUrl(videoPath);
        state.isLoading = false;
        state.videoError = null; // Réinitialiser l'erreur si le chargement réussit
      } catch (error: any) {
        if (generation !== loadGeneration) return;
        videoSrc.value = '';
        state.videoError = t('observation.videoLoadFailedState', { fileName });
        state.isLoading = false;
        pendingSeekSeconds = null;

        $q.notify({
          type: 'negative',
          message: t('observation.videoLoadFailedNotify'),
          caption: t('observation.videoLoadFailedCaption', { fileName }),
          timeout: 5000,
          actions: [
            {
              label: t('observation.selectNewVideoFile'),
              handler: () => {
                methods.selectVideoFile();
              },
            },
          ],
        });
      }
    };

    const readings = computed(() => ({
      sharedState: readingsState,
      methods: readingsMethods,
    }));

    // Methods
    const methods = {
      selectVideoFile: async () => {
        if (videoSelectInProgress) return;

        const selectedObservationId = observation.sharedState.currentObservation?.id;
        const hasExistingVideo = !!observation.sharedState.currentObservation?.videoPath;
        const isPlaying = observation.sharedState.isPlaying;
        const elapsed = observation.sharedState.elapsedTime;

        // Première attache : interdit si le chrono a déjà tourné (bascule usesVideoTime → currentTime 0).
        if (!hasExistingVideo && (isPlaying || elapsed > 0)) {
          $q.notify({
            type: 'warning',
            message: t('observation.attachVideoBlocked'),
            caption: t('observation.attachVideoBlockedCaption'),
          });
          return;
        }

        // Remplacement : pause obligatoire ; on restaurera elapsed via seek au chargement.
        if (hasExistingVideo && isPlaying) {
          $q.notify({
            type: 'warning',
            message: t('observation.attachVideoBlocked'),
            caption: t('observation.replaceVideoPauseCaption'),
          });
          return;
        }

        // Check if Electron API is available
        if (!window.api || !window.api.showOpenDialog) {
          $q.notify({
            type: 'negative',
            message: t('dialogs.createObservation.electronUnavailable'),
          });
          return;
        }

        let selectedPath: string | undefined;
        try {
          const dialogResult = await window.api.showOpenDialog({
            purpose: 'video',
            filters: [
              { name: t('dialogs.createObservation.videoFiles'), extensions: ['mp4', 'webm', 'ogg', 'mov', 'avi'] },
              { name: t('dialogs.createObservation.allFiles'), extensions: ['*'] },
            ],
          });

          if (dialogResult.canceled || !dialogResult.filePaths || dialogResult.filePaths.length === 0) {
            return;
          }
          selectedPath = dialogResult.filePaths[0];
          if (isWeb && selectedObservationId !== observation.sharedState.currentObservation?.id) return;

          // Re-vérifier après le dialog (Play possible pendant la sélection).
          if (!hasExistingVideo && (
            observation.sharedState.isPlaying
            || observation.sharedState.elapsedTime > 0
          )) {
            $q.notify({
              type: 'warning',
              message: t('observation.attachVideoBlocked'),
              caption: t('observation.attachVideoBlockedCaption'),
            });
            return;
          }
          if (hasExistingVideo && observation.sharedState.isPlaying) {
            $q.notify({
              type: 'warning',
              message: t('observation.attachVideoBlocked'),
              caption: t('observation.replaceVideoPauseCaption'),
            });
            return;
          }

          const filePath = selectedPath;
          const observationId = observation.sharedState.currentObservation?.id;
          if (!observationId) return;

          const previousPath = observation.sharedState.currentObservation?.videoPath;
          const elapsedAfterDialog = observation.sharedState.elapsedTime;
          if (hasExistingVideo && elapsedAfterDialog > 0) {
            pendingSeekSeconds = elapsedAfterDialog;
          } else {
            pendingSeekSeconds = null;
          }

          videoSelectInProgress = true;
          try {
            if (previousPath === filePath) {
              // Même chemin : forcer un rechargement (fichier corrigé sur disque).
              state.currentVideoPath = null;
              videoSrc.value = '';
              await loadVideoFile(filePath);
            } else {
              await observation.methods.updateObservation(observationId, {
                videoPath: filePath,
              });
            }
          } finally {
            videoSelectInProgress = false;
          }
        } catch (error: any) {
          videoSelectInProgress = false;
          pendingSeekSeconds = null;
          $q.notify({
            type: 'negative',
            message: t('dialogs.createObservation.videoSelectError'),
            caption: error.message,
          });
        } finally {
          if (selectedPath) window.api?.discardMediaFile?.(selectedPath);
        }
      },

      handleVideoLoaded: () => {
        const video = videoRef.value;
        if (video) {
          state.duration = video.duration;
          state.videoError = null;
          state.isLoading = false;
          // Set initial playback rate
          video.playbackRate = state.playbackRate;

          if (isWeb && pendingSeekSeconds == null && observation.sharedState.elapsedTime > 0) {
            pendingSeekSeconds = observation.sharedState.elapsedTime;
          }

          if (pendingSeekSeconds != null) {
            const seekTo = Math.min(
              pendingSeekSeconds,
              Number.isFinite(state.duration) && state.duration > 0
                ? state.duration
                : pendingSeekSeconds,
            );
            // Ne pas clear pendingSeekSeconds ici : attendre seeked pour
            // continuer à ignorer les timeupdate à 0.
            video.currentTime = seekTo;
            state.currentTime = seekTo;
            if (state.duration > 0) {
              state.progressPercent = (seekTo / state.duration) * 100;
            }
            // Certains navigateurs ne émettent pas seeked si déjà à la cible.
            if (Math.abs(video.currentTime - seekTo) < 0.05) {
              methods.handleSeeked();
            }
          }

          if (isWeb && observation.sharedState.isPlaying && video.paused) {
            const generation = loadGeneration;
            void video.play().catch((error: DOMException) => {
              if (error.name !== 'NotAllowedError' || generation !== loadGeneration
                || !observation.sharedState.isPlaying || !video.paused) return;
              pauseObservationWithFeedback(observation);
              $q.notify({ type: 'warning', message: t('observation.videoAutoplayBlocked') });
            });
          }
        }
      },

      handleSeeked: () => {
        if (pendingSeekSeconds == null || !videoRef.value) return;

        const seekTo = videoRef.value.currentTime;
        pendingSeekSeconds = null;
        state.currentTime = seekTo;
        if (state.duration > 0) {
          state.progressPercent = (seekTo / state.duration) * 100;
        }
        if (
          observation.isChronometerMode.value
          && shouldSyncObservationClockFromVideo()
        ) {
          observation.updateTimeFromSource(seekTo);
        }
      },

      handleVideoError: () => {
        // WebKit can fail to open a local File when detaching or reattaching
        // the player. Retry once per load, before metadata, preserving the seek.
        const video = videoRef.value;
        const path = state.currentVideoPath;
        if (isWeb && path && video?.error && videoSrc.value.startsWith('blob:')
          && video.readyState === 0 && !Number.isFinite(video.duration)
          && video.src === videoSrc.value && lastLoadRetry !== loadGeneration) {
          lastLoadRetry = loadGeneration;
          window.api?.releaseMediaUrl?.(path);
          const fresh = window.api?.resolveMediaUrl?.(path);
          if (fresh && fresh !== videoSrc.value) {
            videoSrc.value = fresh;
            return;
          }
        }
        pendingSeekSeconds = null;
        const fileName = state.currentVideoPath
          ? getFileName(state.currentVideoPath)
          : t('observation.videoGenericFile');
        state.videoError = t('observation.videoDecodeFailedState', { fileName });
        state.isLoading = false;
        $q.notify({
          type: 'negative',
          message: t('observation.videoDecodeFailedTitle'),
          caption: t('observation.videoDecodeFailedCaption', { fileName }),
          timeout: 5000,
          actions: [
            {
              label: t('observation.selectNewVideoFile'),
              handler: () => {
                methods.selectVideoFile();
              },
            },
          ],
        });
      },

      /**
       * Gère la mise à jour du temps de la vidéo
       * 
       * Cette fonction est appelée automatiquement par l'élément <video> à chaque
       * frame pendant la lecture. Elle :
       * 1. Met à jour le temps actuel et le pourcentage de progression
       * 2. Synchronise le temps avec l'observation en mode chronomètre
       * 3. Active les boutons correspondants aux relevés à l'instant t
       * 
       * En mode chronomètre, le temps vidéo est synchronisé avec elapsedTime de
       * l'observation, permettant de créer des relevés synchronisés avec la vidéo.
       */
      handleTimeUpdate: () => {
        if (videoRef.value) {
          state.currentTime = videoRef.value.currentTime;
          if (state.duration > 0) {
            state.progressPercent = (state.currentTime / state.duration) * 100;
          }

          // Tant qu'un seek post-remplacement n'est pas appliqué, ne pas
          // écraser elapsedTime avec un currentTime encore à 0.
          if (pendingSeekSeconds != null) {
            return;
          }
          
          // Synchroniser avec elapsedTime de l'observation en mode chronomètre
          // Utiliser la méthode unifiée qui gère automatiquement la source du temps
          if (
            observation.isChronometerMode.value
            && shouldSyncObservationClockFromVideo()
          ) {
            observation.updateTimeFromSource(state.currentTime);
            
            // Trouver le relevé à l'instant t et activer le bouton correspondant
            // Utilisation de requestAnimationFrame pour optimiser les performances
            // (synchronisation avec le cycle de rendu du navigateur)
            if (state.isPlaying) {
              requestAnimationFrame(() => {
                methods.activateButtonForCurrentReading();
              });
            }
          }
        }
      },

      /**
       * Active automatiquement les boutons selon la position actuelle de la vidéo
       * 
       * Cette fonction détermine quels boutons doivent être activés en fonction du
       * temps actuel de la vidéo. Elle respecte la logique des observables continus :
       * - Un observable reste actif jusqu'à ce qu'un autre observable de la même catégorie soit activé
       * - Si on se positionne entre deux relevés, le dernier relevé avant cet instant reste actif
       * 
       * Algorithme :
       * 1. Convertit le temps vidéo en temps absolu (t0 + temps vidéo)
       * 2. Pour chaque catégorie continue :
       *    - Trouve le dernier relevé avant ou à l'instant t
       *    - Active le bouton correspondant à l'observable de ce relevé
       * 3. Émet un événement personnalisé avec les boutons actifs par catégorie
       * 
       * Cette fonction est appelée :
       * - Pendant la lecture vidéo (via handleTimeUpdate)
       * - Lors du clic sur la timeline
       * - Lors du clic sur une encoche
       */
      activateButtonForCurrentReading: () => {
        if (!observation.isChronometerMode.value || !videoRef.value) return;
        
        // Convertir le temps vidéo (secondes) en millisecondes
        const currentVideoTime = state.currentTime * 1000;
        const t0 = observation.chronometerMethods.getT0();
        const t0Time = t0.getTime();
        const currentReadingTime = t0Time + currentVideoTime;
        
        const currentReadings = readingsState.currentReadings;
        const protocol = observation.protocol.sharedState.currentProtocol;
        
        if (!protocol || !protocol._items) return;
        
        // Récupérer toutes les catégories continues (seules celles-ci nécessitent une activation)
        const categories = protocol._items.filter(
          (item: any) => item.type === 'category' && item.action === 'continuous' && item.id
        );
        
        // Pour chaque catégorie, trouver le dernier relevé avant ou à l'instant t
        const activeReadingsByCategory: Record<string, IReading | null> = {};
        
        for (const category of categories) {
          if (!category.children) continue;
          
          let lastReading: IReading | null = null;
          let lastReadingTime = -1;
          
          // Pour chaque observable de cette catégorie
          for (const observable of category.children) {
            // Trouver tous les relevés avec cet observable
            const observableReadings = currentReadings.filter(
              (reading) => reading.name === observable.name
            );
            
            // Find the most recent reading before or at current time
            for (const reading of observableReadings) {
              // Ensure dateTime is a Date object
              const readingDate = reading.dateTime instanceof Date 
                ? reading.dateTime 
                : new Date(reading.dateTime);
              const readingTime = readingDate.getTime();
              
              // If reading is before or at current time and more recent than last found
              if (readingTime <= currentReadingTime && readingTime > lastReadingTime) {
                lastReading = reading;
                lastReadingTime = readingTime;
              }
            }
          }
          
          // Store the last reading for this category
          const categoryId = (category as any).id;
          if (categoryId) {
            activeReadingsByCategory[categoryId] = lastReading;
          }
        }
        
        // Emit event with all active readings by category
        const detail = { readingsByCategory: activeReadingsByCategory };
        window.dispatchEvent(new CustomEvent('video-reading-active', { detail }));
        // Rediffuser aux autres fenêtres (ex: boutons incrustés dans une fenêtre
        // séparée) afin qu'elles activent les bons boutons pendant la lecture.
        windowSync.broadcast('event:video-reading-active', detail);
      },

      handlePlay: () => {
        // Rec is blocked without a protocol; do not pause() here or the
        // isPlaying watcher (play) and this handler (pause) fight in a loop.
        if (observation.protocol.methods.isProtocolEmpty(
          observation.protocol.sharedState.currentProtocol,
        )) {
          return;
        }
        if (videoRef.value && shouldSyncObservationClockFromVideo()) {
          observation.updateTimeFromSource(videoRef.value.currentTime);
        }
        state.isPlaying = true;
        if (!observation.sharedState.isPlaying) {
          observation.timerMethods.startTimer();
        }
      },

      handlePause: () => {
        state.isPlaying = false;
        // Pause observation timer
        if (observation.sharedState.isPlaying) {
          observation.timerMethods.pauseTimer();
        }
      },

      handleEnded: () => {
        state.isPlaying = false;
        // `pause` often fires before `ended`; skip a second pauseTimer if already frozen.
        if (observation.sharedState.isPlaying) {
          pauseObservationWithFeedback(observation);
        }
      },

      handleVolumeChange: (value: number | null) => {
        if (value === null) return;
        if (videoRef.value) {
          videoRef.value.volume = value / 100;
        }
      },

      handlePlaybackRateChange: (rate: number) => {
        if (videoRef.value) {
          videoRef.value.playbackRate = rate;
          state.playbackRate = rate;
        }
      },

      handleTimelineClick: (event: MouseEvent) => {
        if (!videoRef.value || !state.duration) return;
        
        const timeline = event.currentTarget as HTMLElement;
        const rect = timeline.getBoundingClientRect();
        const clickX = event.clientX - rect.left;
        const percent = clickX / rect.width;
        const newTime = percent * state.duration;
        
        videoRef.value.currentTime = newTime;
        state.currentTime = newTime;
        
        // IMPORTANT: Synchroniser elapsedTime avec le nouveau temps vidéo en mode chronomètre
        // Utiliser la méthode unifiée qui gère automatiquement la source du temps
        if (
          observation.isChronometerMode.value
          && shouldSyncObservationClockFromVideo()
        ) {
          observation.updateTimeFromSource(newTime);
        }
        
        // Update buttons position based on new time
        if (observation.isChronometerMode.value) {
          methods.activateButtonForCurrentReading();
        }
      },

      /**
       * Calcule la position d'une encoche sur la timeline vidéo en pourcentage.
       * 
       * En mode chronomètre, les readings sont créés avec dateTime = t0 + elapsedTime,
       * où elapsedTime est le temps vidéo actuel (en secondes) au moment de la création.
       * 
       * Le calcul de position :
       * 1. readingDuration = readingTime - t0Time = elapsedTime (en millisecondes)
       * 2. position = (readingDuration / durationMs) * 100 = (elapsedTime / duration) * 100
       * 
       * Cela donne la position exacte sur la timeline vidéo où le reading a été créé.
       * 
       * @param reading - Le reading dont on veut calculer la position
       * @returns Position en pourcentage (0-100) sur la timeline
       */
      getNotchPosition: (reading: IReading): number => {
        // Ne calculer la position qu'en mode chronomètre et si la vidéo est chargée
        if (!observation.isChronometerMode.value || !state.duration) return 0;
        
        // S'assurer que dateTime est un objet Date
        const readingDate = reading.dateTime instanceof Date 
          ? reading.dateTime 
          : new Date(reading.dateTime);
        
        // Récupérer t0 (9 février 1989) et convertir en timestamp
        const t0 = observation.chronometerMethods.getT0();
        const readingTime = readingDate.getTime(); // Timestamp du reading en millisecondes
        const t0Time = t0.getTime(); // Timestamp de t0 en millisecondes
        const durationMs = state.duration * 1000; // Durée vidéo en millisecondes
        
        // Si le reading est avant t0 (ne devrait pas arriver normalement), positionner à 0%
        if (readingTime < t0Time) return 0;
        
        // Calculer la durée entre t0 et le reading
        // En mode chronomètre avec vidéo, reading.dateTime = t0 + elapsedTime
        // Donc readingDuration = elapsedTime (le temps vidéo au moment de la création)
        const readingDuration = readingTime - t0Time; // En millisecondes
        
        // Calculer la position en pourcentage sur la timeline
        // position = (temps_vidéo_du_reading / durée_totale_vidéo) * 100
        const position = (readingDuration / durationMs) * 100;
        
        // Contraindre entre 0% et 100% pour éviter les positions hors limites
        return Math.min(100, Math.max(0, position));
      },

      getNotchTooltip: (reading: IReading): string => {
        // Ensure dateTime is a Date object
        const readingDate = reading.dateTime instanceof Date 
          ? reading.dateTime 
          : new Date(reading.dateTime);
        
        if (observation.isChronometerMode.value) {
          return observation.chronometerMethods.formatDateAsDuration(readingDate);
        }
        const timeZone = getObservationTimeZone(
          observation.sharedState.currentObservation?.meta,
        );
        return timeZone
          ? readingDate.toLocaleString(undefined, { timeZone })
          : readingDate.toLocaleString();
      },

      handleNotchClick: (reading: IReading) => {
        if (!videoRef.value || !state.duration) return;
        
        // Ensure dateTime is a Date object
        const readingDate = reading.dateTime instanceof Date 
          ? reading.dateTime 
          : new Date(reading.dateTime);
        
        if (observation.isChronometerMode.value) {
          // Calculate time based on duration from t0
          const t0 = observation.chronometerMethods.getT0();
          const readingTime = readingDate.getTime();
          const t0Time = t0.getTime();
          const durationMs = state.duration * 1000;
          
          if (readingTime >= t0Time) {
            const readingDuration = readingTime - t0Time;
            const videoTime = readingDuration / 1000; // Convert to seconds
            
            if (videoTime >= 0 && videoTime <= state.duration) {
              videoRef.value.currentTime = videoTime;
              state.currentTime = videoTime;
              
              // IMPORTANT: Synchroniser elapsedTime avec le nouveau temps vidéo
              // Utiliser la méthode unifiée qui gère automatiquement la source du temps
              if (shouldSyncObservationClockFromVideo()) {
                observation.updateTimeFromSource(videoTime);
              }
              
              // Update buttons position based on new time
              methods.activateButtonForCurrentReading();
            }
          }
        }
      },

      formatTime: (seconds: number): string => {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = Math.floor(seconds % 60);
        
        if (hours > 0) {
          return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        }
        return `${minutes}:${secs.toString().padStart(2, '0')}`;
      },
    };

    // Watch for video path changes to reload video
    // IMPORTANT: Ce watcher charge automatiquement la vidéo quand :
    // 1. Le composant est monté (immediate: true)
    // 2. Le videoPath change dans l'observation
    // 3. L'observation est chargée après le montage du composant
    // IMPORTANT: Ne charger la vidéo QUE si on est en mode chronomètre
    const stopVideoPathWatcher = watch(
      () => observation.sharedState.currentObservation?.videoPath,
      async (newPath, oldPath) => {
        // Ne charger la vidéo QUE si on est en mode chronomètre
        if (!observation.isChronometerMode.value) {
          if (isWeb) ++loadGeneration;
          // En mode calendrier, ne pas charger de vidéo même si videoPath existe
          videoSrc.value = '';
          state.currentVideoPath = null;
          state.videoError = null;
          return;
        }

        // Charger la vidéo si :
        // - Un nouveau videoPath est défini
        // - Le videoPath a changé depuis la dernière fois
        // - La vidéo n'est pas encore chargée (videoSrc vide ou currentVideoPath différent)
        if (newPath) {
          const shouldLoad = !oldPath || 
            oldPath !== newPath || 
            !videoSrc.value || 
            videoSrc.value === '' ||
            state.currentVideoPath !== newPath;
          
          if (shouldLoad) {
            await loadVideoFile(newPath);
          }
        } else {
          // Si videoPath est supprimé, vider la source
          if (isWeb) {
            ++loadGeneration;
            state.isLoading = false;
          }
          videoSrc.value = '';
          state.currentVideoPath = null;
        }
      },
      { immediate: true }
    );

    // Watch for observation changes to ensure video loads when observation is loaded
    // This handles the case where the component mounts before the observation is loaded
    // or when navigating to the observation page with an observation that has a videoPath
    // IMPORTANT: Ne charger la vidéo QUE si on est en mode chronomètre
    const stopObservationWatcher = watch(
      () => observation.sharedState.currentObservation,
      async (newObservation, oldObservation) => {
        // Ne charger la vidéo QUE si on est en mode chronomètre
        if (!observation.isChronometerMode.value) {
          // En mode calendrier, ne pas charger de vidéo même si videoPath existe
          videoSrc.value = '';
          state.currentVideoPath = null;
          state.videoError = null;
          return;
        }

        // Charger la vidéo si :
        // 1. Une nouvelle observation est chargée avec un videoPath
        // 2. L'observation change (même si elle avait déjà un videoPath)
        // 3. Le videoPath change entre deux observations
        // 4. La vidéo n'est pas encore chargée (videoSrc vide ou différent du videoPath actuel)
        if (newObservation?.videoPath) {
          // loadVideoFile déduplique si déjà chargé pour ce chemin.
          await loadVideoFile(newObservation.videoPath);
        } else if (oldObservation?.videoPath && !newObservation?.videoPath) {
          // Si l'observation n'a plus de videoPath, vider la source
          videoSrc.value = '';
          state.currentVideoPath = null;
        }
      },
      { immediate: true }
    );

    // Watch for mode changes to reset video state when switching to calendar mode
    // IMPORTANT: En mode calendrier, on ne doit pas charger de vidéo ni afficher d'erreurs
    const stopModeWatcher = watch(
      () => observation.isChronometerMode.value,
      (isChronometerMode) => {
        if (!isChronometerMode) {
          // En mode calendrier, réinitialiser complètement l'état vidéo
          if (isWeb) ++loadGeneration;
          videoSrc.value = '';
          state.currentVideoPath = null;
          state.videoError = null;
          state.isLoading = false;
          state.isPlaying = false;
          
          // Arrêter et nettoyer la vidéo si elle est en cours de lecture
          if (videoRef.value) {
            try {
              videoRef.value.pause();
              videoRef.value.src = '';
              videoRef.value.load();
            } catch (e) {
              // Ignore errors during cleanup
            }
          }
        }
      },
      { immediate: true }
    );

    // Watch for readings changes to update notches
    const stopReadingsWatcher = watch(
      () => readingsState.currentReadings,
      () => {
        // Notches will update automatically via computed properties
        // Also update buttons position when readings change
        if (observation.isChronometerMode.value && videoRef.value) {
          methods.activateButtonForCurrentReading();
        }
      },
      { deep: true }
    );

    // Force load video on mount if observation already has videoPath
    // This handles the case where user navigates to observation page
    // with an observation that was just created or already loaded
    // IMPORTANT: This is a fallback in case watchers don't trigger correctly
    // IMPORTANT: Ne charger la vidéo QUE si on est en mode chronomètre
    onMounted(async () => {
      if (isWeb) return;
      // Ne charger la vidéo QUE si on est en mode chronomètre
      if (!observation.isChronometerMode.value) {
        // En mode calendrier, ne pas charger de vidéo même si videoPath existe
        videoSrc.value = '';
        state.currentVideoPath = null;
        state.videoError = null;
        return;
      }

      // Wait a bit to ensure all watchers have run first
      // This gives watchers a chance to load the video automatically
      await new Promise(resolve => setTimeout(resolve, 200));
      
      const currentObs = observation.sharedState.currentObservation;
      const currentVideoPath = state.currentVideoPath;
      
      // Load video if:
      // 1. Observation has videoPath
      // 2. Video hasn't been loaded yet (videoSrc is empty or currentVideoPath doesn't match)
      // This is a safety check to ensure video loads even if watchers didn't trigger
      if (currentObs?.videoPath && 
          (!videoSrc.value || 
           videoSrc.value === '' || 
           currentVideoPath !== currentObs.videoPath)) {
        // Observation is already loaded with videoPath but video hasn't been loaded yet
        await loadVideoFile(currentObs.videoPath);
      }
    });

    // Debounce timer for currentTime watcher
    let currentTimeDebounceTimer: number | null = null;

    // Watch for currentTime changes to update buttons position
    // This handles cases where time changes without user interaction (e.g., programmatic changes)
    const stopCurrentTimeWatcher = watch(
      () => state.currentTime,
      () => {
        if (observation.isChronometerMode.value && videoRef.value && state.isPlaying) {
          // Clear previous timer
          if (currentTimeDebounceTimer !== null) {
            clearTimeout(currentTimeDebounceTimer);
          }
          
          // Use debounce to avoid too many updates during playback
          currentTimeDebounceTimer = window.setTimeout(() => {
            methods.activateButtonForCurrentReading();
            currentTimeDebounceTimer = null;
          }, 100);
        }
      }
    );

    // Session bar Rec / Pause drives observation.isPlaying; keep the media element in sync.
    const stopSessionPlayWatcher = watch(
      () => observation.sharedState.isPlaying,
      (playing) => {
        const video = videoRef.value;
        if (!video || videoSelectInProgress || (isWeb && video.readyState < 1)) {
          return;
        }
        if (playing && video.paused) {
          if (shouldSyncObservationClockFromVideo()) {
            observation.updateTimeFromSource(video.currentTime);
          }
          void video.play().catch(() => {
            /* autoplay / decode errors */
          });
        } else if (!playing && !video.paused) {
          video.pause();
        }
      },
    );

    // The main tab alone owns the resume marker. Capture the playhead on exit.
    if (isWeb && !windowSync.isPopupWindow) {
      const rememberPlayback = () => {
        const current = observation.sharedState.currentObservation;
        const video = videoRef.value;
        if (current?.videoPath && video?.readyState && !state.videoError) {
          saveVideoPosition(current.id, video.currentTime);
        }
      };
      window.addEventListener('pagehide', rememberPlayback, true);
      onUnmounted(() => window.removeEventListener('pagehide', rememberPlayback, true));
    }

    // Cleanup on unmount
    onUnmounted(() => {
      if (isWeb) ++loadGeneration;
      // Cleanup debounce timer
      if (currentTimeDebounceTimer !== null) {
        clearTimeout(currentTimeDebounceTimer);
        currentTimeDebounceTimer = null;
      }
      
      // Stop all watchers
      stopVideoPathWatcher();
      stopObservationWatcher();
      stopModeWatcher();
      stopReadingsWatcher();
      stopCurrentTimeWatcher();
      stopSessionPlayWatcher();
      
      // Cleanup video element
      if (videoRef.value) {
        try {
          videoRef.value.pause();
          videoRef.value.src = '';
          videoRef.value.load();
        } catch (e) {
          // Ignore errors during cleanup
        }
      }
      
      if (state.currentVideoPath) {
        window.api?.releaseMediaUrl?.(state.currentVideoPath);
      }
    });

    return {
      isWeb,
      observation,
      readings,
      videoRef,
      state,
      videoSrc,
      playbackSpeeds,
      methods,
      getFileName, // Exposer pour le template
      // Expose methods used in template
      getNotchPosition: methods.getNotchPosition,
      getNotchTooltip: methods.getNotchTooltip,
      handleNotchClick: methods.handleNotchClick,
      handleTimelineClick: methods.handleTimelineClick,
      handleVolumeChange: methods.handleVolumeChange,
      formatTime: methods.formatTime,
    };
  },
});
</script>

<style scoped>
.video-player-container {
  background-color: var(--background);
  border-bottom: 1px solid var(--separator);
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.video-wrapper {
  position: relative;
  width: 100%;
  flex: 1;
  min-height: 0;
  background-color: #000;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.video-element {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  min-height: 0;
}

/* Hide native browser controls completely */
.video-element::-webkit-media-controls {
  display: none !important;
}

.video-element::-webkit-media-controls-enclosure {
  display: none !important;
}

.video-element::-webkit-media-controls-panel {
  display: none !important;
}

.video-element::-webkit-media-controls-play-button {
  display: none !important;
}

.video-element::-webkit-media-controls-timeline {
  display: none !important;
}

.video-element::-webkit-media-controls-current-time-display {
  display: none !important;
}

.video-element::-webkit-media-controls-time-remaining-display {
  display: none !important;
}

.video-element::-webkit-media-controls-mute-button {
  display: none !important;
}

.video-element::-webkit-media-controls-volume-slider {
  display: none !important;
}

.timeline-container {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 40px;
  cursor: pointer;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  padding: 0 8px;
  z-index: 5;
}

.timeline-track {
  position: relative;
  width: 100%;
  height: 4px;
  background-color: rgba(255, 255, 255, 0.3);
  border-radius: 2px;
}

.timeline-progress {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  background-color: var(--primary);
  border-radius: 2px;
  transition: width 0.1s linear;
}

.timeline-current-position {
  position: absolute;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 12px;
  height: 12px;
  background-color: var(--primary);
  border: 2px solid white;
  border-radius: 50%;
  box-shadow: 0 0 4px rgba(0, 0, 0, 0.5);
  z-index: 15;
  pointer-events: none;
  transition: left 0.1s linear;
}

.timeline-notch {
  position: absolute;
  top: -6px;
  width: 2px;
  height: 16px;
  background-color: var(--accent);
  cursor: pointer;
  z-index: 10;
  transition: background-color 0.2s, width 0.2s;
}

.timeline-notch:hover {
  background-color: var(--primary);
  width: 3px;
}

.video-controls {
  background-color: rgba(255, 255, 255, 0.95);
  border-top: 1px solid var(--separator);
  flex: 0 0 auto;
}

.video-controls .q-slider {
  margin: 0;
  padding: 0;
  max-width: 80px;
  flex-shrink: 0;
}

.no-video-message {
  background-color: var(--background);
  border-bottom: 1px solid var(--separator);
  overflow: hidden;
  flex: 1;
  min-height: 200px;
}

.video-error-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(0, 0, 0, 0.8);
  color: white;
  z-index: 10;
  padding: 20px;
}

.video-loading-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(0, 0, 0, 0.5);
  color: white;
  z-index: 5;
}
</style>

