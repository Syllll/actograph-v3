import { isWeb } from 'src/platform/runtime';
import { requestObservationLock, type ObservationLock } from './owner-lock';
import { reactive, computed, watch } from 'vue';
import {
  IObservation,
  IReading,
  ObservationModeEnum,
  ReadingTypeEnum,
} from '@services/observations/interface';
import { observationService } from '@services/observations/index.service';
import { getLocalTimeZone, isManualEntry, isRecordingActiveFromReadings } from '@actograph/core';
import { useProtocol } from './use-protocol';
import { hasPendingReadingWrites, useReadings, waitForPendingReadingSynchronization } from './use-readings';
import { useDuration } from '../use-duration';
import { CHRONOMETER_T0 } from '@utils/chronometer.constants';
import { resolveChronometerStartElapsed } from '@utils/chronometer-start-datetime';
import { exampleCopyMeta } from '@utils/example-copy-meta';
import { useWindowSync } from '../use-window-sync';
import {
  isObservationMutationBlocked,
  staleObservationIds,
  trackObservationTask,
  waitForObservationTasks,
} from '@utils/observation-mutation-guard';

const sharedState = reactive({
  loading: false,
  currentObservation: null as IObservation | null,
  readOnlyObservation: null as IObservation | null,
  isPlaying: false,
  elapsedTime: 0,
  startTime: null as number | null,
  currentDate: null as Date | null,
});

export function getCurrentObservationSummary(): string {
  const obs = sharedState.currentObservation;
  if (obs?.name) return obs.name;
  if (obs?.id != null) return String(obs.id);
  return 'n/a';
}

let intervalId: number | null = null;
let hasSetupObservationWindowSync = false;
let followerObservationMetaHydrated = false;
let observationLoadRevision = 0;
let ownerLock: ObservationLock | null = null;

type ObservationMetaPayload = Pick<
  IObservation,
  'id' | 'name' | 'description' | 'videoPath' | 'mode' | 'meta'
>;

const buildObservationMetaPayload = (
  observation: IObservation,
): ObservationMetaPayload => ({
  id: observation.id,
  name: observation.name,
  description: observation.description,
  videoPath: observation.videoPath,
  mode: observation.mode,
  meta: observation.meta,
});

const isObservationMetaPayload = (
  payload: unknown,
): payload is ObservationMetaPayload => {
  if (!payload || typeof payload !== 'object') return false;
  const candidate = payload as Partial<ObservationMetaPayload>;
  return typeof candidate.id === 'number';
};

export const useObservation = (options?: { init?: boolean }) => {
  const { init = false } = options || {};

  const protocol = useProtocol({
    sharedStateFromObservation: sharedState,
  });

  const readings = useReadings({
    sharedStateFromObservation: sharedState,
    updateTimeFromSource: () => updateTimeFromSource(),
  });

  if (init) {
    // Nothing yet, but if we want to load one observation at startup it should be done here.
  }

  const duration = useDuration();
  const windowSync = useWindowSync();

  const isActive = computed(
    () => sharedState.isPlaying || sharedState.elapsedTime > 0,
  );

  const isChronometerMode = computed(() => {
    return sharedState.currentObservation?.mode === ObservationModeEnum.Chronometer;
  });

  const usesVideoTime = computed(() => {
    return isChronometerMode.value && !!sharedState.currentObservation?.videoPath;
  });

  const broadcastObservationMeta = () => {
    if (!sharedState.currentObservation?.id) return;
    windowSync.broadcast(
      'state:observation-meta',
      buildObservationMetaPayload(sharedState.currentObservation),
    );
  };

  const applyObservationMeta = (payload: ObservationMetaPayload) => {
    const current = sharedState.currentObservation;
    if (!current || current.id !== payload.id || isObservationMutationBlocked(current.id)) return;

    sharedState.currentObservation = {
      ...current,
      name: payload.name,
      description: payload.description,
      videoPath: payload.videoPath,
      mode: payload.mode,
      meta: payload.meta,
    };
  };

  const updateTimeFromSource = (videoTime?: number) => {
    if (usesVideoTime.value && videoTime !== undefined) {
      sharedState.elapsedTime = videoTime;
      const t0 = chronometerMethods.getT0();
      const elapsedMs = videoTime * 1000;
      sharedState.currentDate = new Date(t0.getTime() + elapsedMs);
      return;
    }

    if (!usesVideoTime.value && sharedState.startTime) {
      sharedState.elapsedTime = (Date.now() - sharedState.startTime) / 1000;

      if (isChronometerMode.value) {
        const t0 = chronometerMethods.getT0();
        const elapsedMs = sharedState.elapsedTime * 1000;
        sharedState.currentDate = new Date(t0.getTime() + elapsedMs);
      } else {
        sharedState.currentDate = new Date(
          sharedState.startTime + sharedState.elapsedTime * 1000,
        );
      }
    }
  };

  const timerMethods = {
    startTimer: () => {
      if (isWeb && !windowSync.canEdit(sharedState.currentObservation?.id)) return;
      if (isObservationMutationBlocked(sharedState.currentObservation?.id)) return;
      if (isManualEntry(sharedState.currentObservation)) return;
      if (sharedState.isPlaying) return;

      const now = Date.now();

      // currentDate DOIT être à jour AVANT addStartReading / addPauseEndReading :
      // ces méthodes lisent sharedState.currentDate pour horodater le relevé.
      // Mode calendrier : toujours l'heure murale réelle au (re)démarrage, y
      // compris à la reprise après pause (sinon le relevé "fin de pause"
      // réutilise le currentDate figé à la mise en pause).
      // Mode chronomètre : ne recalcule qu'au premier démarrage (startTime
      // null) ; à la reprise, elapsed et currentDate restent cohérents car
      // le temps chronomètre ne avance pas pendant la pause.
      if (isChronometerMode.value) {
        if (!sharedState.startTime) {
          // Nouvelle séance : le temps reprend après le dernier relevé.
          if (!usesVideoTime.value) {
            sharedState.elapsedTime = resolveChronometerStartElapsed(
              readings.sharedState.currentReadings,
              sharedState.elapsedTime,
            );
          }
          const t0 = chronometerMethods.getT0();
          const elapsedMs = sharedState.elapsedTime * 1000;
          sharedState.currentDate = new Date(t0.getTime() + elapsedMs);
        }
      } else {
        sharedState.currentDate = new Date(now);
      }

      // A loaded historical START does not mean this runtime is paused.
      // Only a session started in memory can resume with PAUSE_END.
      const shouldCreateStartReading = sharedState.startTime == null
        || !isRecordingActiveFromReadings(readings.sharedState.currentReadings);

      if (shouldCreateStartReading) {
        readings.methods.addStartReading();
      } else {
        readings.methods.addPauseEndReading();
      }

      sharedState.startTime = now - sharedState.elapsedTime * 1000;
      sharedState.isPlaying = true;
    },

    pauseTimer: () => {
      if (isWeb && !windowSync.canEdit(sharedState.currentObservation?.id)) return;
      if (isObservationMutationBlocked(sharedState.currentObservation?.id)) return;
      if (isManualEntry(sharedState.currentObservation)) return;
      // Dernier refresh avant de figer : le relevé "début de pause" doit
      // porter l'horodatage absolu de l'instant de pause (currentDate), pas
      // celui du tick précédent (~10 ms plus tôt).
      if (!usesVideoTime.value && sharedState.startTime) {
        updateTimeFromSource();
      }

      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
      sharedState.isPlaying = false;
      readings.methods.addPauseStartReading();
    },

    stopTimer: () => {
      if (isWeb && !windowSync.canEdit(sharedState.currentObservation?.id)) return;
      if (isObservationMutationBlocked(sharedState.currentObservation?.id)) return;
      if (isManualEntry(sharedState.currentObservation)) return;
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }

      readings.methods.addStopReading();

      sharedState.isPlaying = false;
      sharedState.elapsedTime = 0;
      sharedState.startTime = null;
      sharedState.currentDate = null;
    },

    togglePlayPause: () => {
      if (sharedState.isPlaying) {
        timerMethods.pauseTimer();
      } else {
        timerMethods.startTimer();
      }
      return sharedState.isPlaying;
    },

    formatDuration: (seconds: number): string => {
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      const remainingSeconds = Math.floor(seconds % 60);
      const milliseconds = Math.floor((seconds % 1) * 1000);

      return (
        [
          hours.toString().padStart(2, '0'),
          minutes.toString().padStart(2, '0'),
          remainingSeconds.toString().padStart(2, '0'),
        ].join(':') +
        '.' +
        milliseconds.toString().padStart(3, '0')
      );
    },
  };

  const chronometerMethods = {
    getT0: (): Date => {
      return CHRONOMETER_T0;
    },

    dateToDuration: (date: Date): number => {
      if (!isChronometerMode.value) {
        throw new Error('Cannot convert date to duration: not in chronometer mode');
      }
      return duration.dateToDuration(date, CHRONOMETER_T0);
    },

    durationToDate: (milliseconds: number): Date => {
      if (!isChronometerMode.value) {
        throw new Error('Cannot convert duration to date: not in chronometer mode');
      }
      return duration.durationToDate(milliseconds, CHRONOMETER_T0);
    },

    formatDateAsDuration: (date: Date): string => {
      if (!isChronometerMode.value) {
        throw new Error('Cannot format date as duration: not in chronometer mode');
      }
      return duration.formatFromDate(date, CHRONOMETER_T0);
    },
  };

  const releaseObservation = () => {
    observationLoadRevision += 1;
    windowSync.setObservationId(null);
    ownerLock?.release();
    ownerLock = null;
    sharedState.readOnlyObservation = null;
    followerObservationMetaHydrated = false;

    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
  };

  const clearObservation = () => {
    releaseObservation();
    sharedState.loading = false;
    sharedState.currentObservation = null;
    sharedState.isPlaying = false;
    sharedState.elapsedTime = 0;
    sharedState.startTime = null;
    sharedState.currentDate = null;
    readings.sharedState.currentReadings = [];
    readings.sharedState.selectedReading = null;
    protocol.sharedState.currentProtocol = null;
  };

  const methods = {
    cloneExampleObservation: async () => {
      const cloned = await observationService.cloneExampleObservation();
      const meta = exampleCopyMeta(cloned.meta, getLocalTimeZone());
      if (cloned.id && meta) {
        return await observationService.update(cloned.id, { meta });
      }
      return cloned;
    },

    cloneExampleObservationByKey: async (exampleKey: string) => {
      const cloned = await observationService.cloneExampleObservationByKey(exampleKey);
      const meta = exampleCopyMeta(cloned.meta, getLocalTimeZone());
      if (cloned.id && meta) {
        return await observationService.update(cloned.id, { meta });
      }
      return cloned;
    },

    loadObservation: async (id: number, options: { awaitLock?: boolean } = {}) => {
      if (isObservationMutationBlocked(id)) return;
      const mainTab = isWeb && !windowSync.isPopupWindow;
      const retrying = sharedState.readOnlyObservation?.id === id;
      if (mainTab) {
        if (sharedState.currentObservation) {
          if (!await methods.closeObservation()) return;
        } else {
          clearObservation();
        }
      }
      const revision = ++observationLoadRevision;
      sharedState.loading = true;
      try {
        await trackObservationTask(id, async () => {
          if (mainTab) {
            const lock = await requestObservationLock(id, retrying || options.awaitLock);
            if (revision !== observationLoadRevision || isObservationMutationBlocked(id)) {
              lock?.release();
              return;
            }
            if (!lock) {
              // Garder les données consultables hors du modèle modifiable. Aucun
              // enregistrement automatique ni initialisation de saisie manuelle.
              const snapshot = await observationService.findOne(id, { includes: ['readings'] });
              if (revision === observationLoadRevision) sharedState.readOnlyObservation = snapshot;
              return;
            }
            ownerLock = lock;
          }
          const response = await observationService.findOne(id);
          if (revision !== observationLoadRevision || isObservationMutationBlocked(id)) return;
          await methods._loadObservation(response, revision);
        });
      } catch (error) {
        if (mainTab && revision === observationLoadRevision) clearObservation();
        throw error;
      } finally {
        if (revision === observationLoadRevision
          && !isObservationMutationBlocked(sharedState.currentObservation?.id)) {
          sharedState.loading = false;
        }
      }
    },

    /**
     * Remplace une chronique périmée (`staleObservationIds`) par l'état du
     * serveur. Les changements locaux pas encore envoyés sont abandonnés : les
     * envoyer écraserait ce que l'IA vient d'écrire.
     */
    reloadStaleObservation: async (id: number) => {
      // Une requête déjà partie finit d'abord, sinon elle passerait après la lecture.
      await waitForObservationTasks(id);
      await waitForPendingReadingSynchronization().catch(() => undefined);
      // Encore périmée ici : la fermeture n'envoie rien.
      if (isWeb) clearObservation();
      staleObservationIds.delete(id);
      try {
        // Le navigateur rend le verrou avec un léger retard.
        await methods.loadObservation(id, { awaitLock: true });
      } catch (error) {
        staleObservationIds.add(id);
        throw error;
      }
    },

    createObservation: async (options: {
      name: string;
      description?: string;
      videoPath?: string;
      mode?: ObservationModeEnum;
      meta?: Record<string, unknown>;
    }) => {
      const response = await observationService.create({
        ...options,
        meta: {
          ...(options.meta ?? {}),
          timeZone: getLocalTimeZone(),
        },
      });
      await methods.loadObservation(response.id);
      return response.id;
    },

    updateObservation: async (id: number, updateData: {
      name?: string;
      description?: string;
      videoPath?: string;
      mode?: ObservationModeEnum;
      /** Fusionné clé par clé par l'API. */
      meta?: Record<string, unknown>;
    }) => {
      const revision = observationLoadRevision;
      if (staleObservationIds.has(id) || (isWeb && !windowSync.canEdit(id))) throw new Error('Read-only observation');
      const response = await observationService.update(id, updateData);

      if (isObservationMutationBlocked(id) || revision !== observationLoadRevision) return response;

      // Ne pas recharger toute l'observation ici : dans une fenêtre pop-out déjà
      // hydratée, un reload complet peut rediffuser des relevés persistés mais
      // plus vieux que l'état vivant de l'owner. On applique uniquement les
      // métadonnées mises à jour, puis on les propage aux autres fenêtres.
      if (sharedState.currentObservation?.id === id) {
        sharedState.currentObservation = {
          ...sharedState.currentObservation,
          ...response,
        };
        broadcastObservationMeta();
      }
      return response;
    },

    /**
     * Une saisie manuelle sans relevé reçoit son Début, au chargement comme
     * après un changement de type : il borne le graphe et les statistiques.
     */
    ensureManualStart: async (at?: Date): Promise<void> => {
      const current = sharedState.currentObservation;
      if (!windowSync.isOwner || !current || !isManualEntry(current)
        || readings.sharedState.currentReadings.length > 0) return;
      await readings.methods.addStartReading(at);
      const start = readings.sharedState.currentReadings[0];
      if (start && sharedState.currentObservation?.id === current.id) readings.methods.selectReading(start);
    },

    closeObservation: async (): Promise<boolean> => {
      const currentId = sharedState.currentObservation?.id;
      if (isWeb && currentId && windowSync.isOwner && !isObservationMutationBlocked(currentId)) {
        const revision = observationLoadRevision;
        try {
          await Promise.all([
            readings.methods.synchronizeReadings(),
            waitForPendingReadingSynchronization(),
          ]);
        } catch {
          // La synchronisation signale l'échec. Le modèle et son verrou restent actifs.
          return false;
        }
        if (revision !== observationLoadRevision) return false;
      }
      clearObservation();
      return true;
    },

    _loadObservation: async (observation: IObservation, requestedRevision?: number) => {
      if (isObservationMutationBlocked(observation.id)) return;
      if (isWeb && requestedRevision === undefined) {
        await methods.loadObservation(observation.id);
        return;
      }
      const revision = requestedRevision ?? ++observationLoadRevision;
      const shouldApply = () => revision === observationLoadRevision
        && !isObservationMutationBlocked(observation.id);
      if (!shouldApply()) return;

      await trackObservationTask(observation.id, async () => {
        if (!shouldApply()) return;
        if (!isWeb) windowSync.setObservationId(observation?.id ?? null);
        sharedState.loading = true;
        sharedState.currentObservation = null;
        readings.sharedState.currentReadings = [];
        readings.sharedState.selectedReading = null;
        protocol.sharedState.currentProtocol = null;

        // sharedState est un singleton partagé par toute l'appli : sans ce reset,
        // currentDate/elapsedTime/startTime d'une précédente observation en mode
        // chronomètre (basée sur CHRONOMETER_T0, 9 février 1989) fuitent vers
        // l'observation qu'on charge ici (ex: une chronique dupliquée), qui les
        // réutilise ensuite via le fallback `currentDate || new Date()`.
        if (intervalId) {
          clearInterval(intervalId);
          intervalId = null;
        }
        sharedState.isPlaying = false;
        sharedState.elapsedTime = 0;
        sharedState.startTime = null;
        sharedState.currentDate = null;

        try {
          await readings.methods.loadReadings(observation, shouldApply);
          if (!shouldApply()) return;
          await protocol.methods.loadProtocol(observation, shouldApply);
          if (!shouldApply()) return;
          if (isWeb && !windowSync.isPopupWindow) {
            if (ownerLock?.id !== observation.id) return;
            windowSync.setObservationId(observation.id);
          }
          sharedState.currentObservation = observation;
          await methods.ensureManualStart();
        } finally {
          if (revision === observationLoadRevision
            && !isObservationMutationBlocked(sharedState.currentObservation?.id)) {
            sharedState.loading = false;
          }
        }
      });
    },
  };

  if (!hasSetupObservationWindowSync) {
    hasSetupObservationWindowSync = true;

    if (isWeb) {
      watch(() => {
        const obs = sharedState.currentObservation;
        return obs && windowSync.canEdit(obs.id) ? [obs.id, obs.videoPath] as const : null;
      }, (scope) => {
        window.api?.setMediaScope?.(scope?.[0] ?? null, scope?.[1]);
      }, { immediate: true, flush: 'sync' });
      window.addEventListener('actograph:logout', clearObservation);
      if (!windowSync.isPopupWindow) {
        window.addEventListener('beforeunload', (event) => {
          // Le navigateur n'accepte que sa propre question, et rien d'asynchrone :
          // il avertit que la séance va être coupée, sans pouvoir poser la Fin.
          const recording = sharedState.isPlaying || sharedState.startTime != null;
          if (!windowSync.isOwner || (!recording && !hasPendingReadingWrites())) return;
          event.preventDefault();
          event.returnValue = '';
        });
        // À ce stade le navigateur a déjà accepté la sortie. Une requête
        // asynchrone n'est plus garantie, d'où l'avertissement beforeunload.
        // Release ownership without mutating currentObservation. WebKit and
        // Chromium can run this handler before other pagehide listeners that
        // record the playhead. A bfcache restore reloads the document.
        window.addEventListener('pagehide', releaseObservation);
      }
    }

    watch(
      () => sharedState.isPlaying,
      (playing) => {
        if (playing) {
          if (!intervalId) {
            intervalId = window.setInterval(() => {
              if (!usesVideoTime.value && sharedState.startTime) {
                updateTimeFromSource();
              }
            }, 10);
          }
        } else if (intervalId) {
          clearInterval(intervalId);
          intervalId = null;
        }
      },
      { immediate: true },
    );

    let lastObsBroadcast = 0;
    let obsBroadcastTimer: number | null = null;
    const OBS_THROTTLE_MS = 100;

    const broadcastObservationState = () => {
      windowSync.broadcast('state:observation', {
        isPlaying: sharedState.isPlaying,
        startTime: sharedState.startTime,
        elapsedTime: sharedState.elapsedTime,
        currentDate: sharedState.currentDate
          ? sharedState.currentDate.toISOString()
          : null,
      });
    };

    const scheduleObservationBroadcast = () => {
      const now = Date.now();
      const elapsed = now - lastObsBroadcast;
      if (elapsed >= OBS_THROTTLE_MS) {
        lastObsBroadcast = now;
        broadcastObservationState();
      } else if (obsBroadcastTimer === null) {
        obsBroadcastTimer = window.setTimeout(() => {
          obsBroadcastTimer = null;
          lastObsBroadcast = Date.now();
          broadcastObservationState();
        }, OBS_THROTTLE_MS - elapsed);
      }
    };

    watch(
      () => [sharedState.isPlaying, sharedState.startTime] as const,
      () => {
        if (windowSync.isApplyingRemote()) return;
        lastObsBroadcast = Date.now();
        if (obsBroadcastTimer !== null) {
          clearTimeout(obsBroadcastTimer);
          obsBroadcastTimer = null;
        }
        broadcastObservationState();
      },
    );

    watch(
      () => [sharedState.elapsedTime, sharedState.currentDate] as const,
      () => {
        if (windowSync.isApplyingRemote()) return;
        if (!usesVideoTime.value) return;
        scheduleObservationBroadcast();
      },
    );

    watch(
      () => [
        sharedState.currentObservation?.id,
        sharedState.currentObservation?.name,
        sharedState.currentObservation?.description,
        sharedState.currentObservation?.videoPath,
        sharedState.currentObservation?.mode,
        sharedState.currentObservation?.meta,
      ] as const,
      () => {
        if (windowSync.isApplyingRemote()) return;
        if (!sharedState.currentObservation?.id) return;
        if (!windowSync.isOwner && !followerObservationMetaHydrated) return;
        broadcastObservationMeta();
      },
    );

    windowSync.on('state:observation', (payload: Record<string, unknown>, message) => {
      if (!payload || isObservationMutationBlocked(message?.obsId ?? sharedState.currentObservation?.id)) return;
      windowSync.applyRemote(() => {
        sharedState.isPlaying = !!payload.isPlaying;
        sharedState.startTime =
          typeof payload.startTime === 'number' ? payload.startTime : null;

        const applyTime = usesVideoTime.value || !sharedState.isPlaying;
        if (applyTime) {
          if (typeof payload.elapsedTime === 'number') {
            sharedState.elapsedTime = payload.elapsedTime;
          }
          if ('currentDate' in payload) {
            sharedState.currentDate = payload.currentDate
              ? new Date(payload.currentDate as string)
              : null;
          }
        }
      });
    });

    windowSync.on('state:observation-meta', (payload: unknown) => {
      if (!isObservationMetaPayload(payload)) return;
      if (!windowSync.isOwner) followerObservationMetaHydrated = true;
      windowSync.applyRemote(() => {
        applyObservationMeta(payload);
      });
    });

    windowSync.on('event:video-reading-active', (payload) => {
      if (typeof window === 'undefined') return;
      window.dispatchEvent(
        new CustomEvent('video-reading-active', { detail: payload }),
      );
    });

    windowSync.on('hydrate:request', () => {
      if (!windowSync.isOwner) return;
      broadcastObservationState();
      broadcastObservationMeta();
    });
  }

  return {
    sharedState,
    methods,
    protocol,
    readings,
    timerMethods,
    chronometerMethods,
    duration,
    isActive,
    isChronometerMode,
    updateTimeFromSource,
  };
};
