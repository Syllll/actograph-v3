import { nextTick } from 'vue';
import { isManualEntry } from '@actograph/core';
import { useQuasar } from 'quasar';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { cloudEnabled, isWeb } from 'src/platform/runtime';
import { requestObservationLock } from 'src/composables/use-observation/owner-lock';
import { useObservation } from 'src/composables/use-observation';
import { useLeaveRecording } from 'src/composables/use-leave-recording';
import { useCloud } from 'src/composables/use-cloud';
import { compactWorkspace } from 'src/composables/use-drawer';
import { createDialog } from '@lib-improba/utils/dialog.utils';
import { exportService } from '@services/observations/export.service';
import { importService } from '@services/observations/import.service';
import { protocolService } from '@services/observations/protocol.service';
import CreateObservationDialog from '@pages/userspace/home/_components/active-chronicle/CreateObservationDialog.vue';
import SaveAsDialog from '@pages/userspace/home/_components/active-chronicle/SaveAsDialog.vue';
import MergeObservationsDialog from '@pages/userspace/home/_components/my-observations/MergeObservationsDialog.vue';
import CloudLoginDialog from '@pages/userspace/home/_components/cloud/CloudLoginDialog.vue';
import CloudSyncDialog from '@pages/userspace/home/_components/cloud/CloudSyncDialog.vue';
import { observationService } from '@services/observations/index.service';
import type { IObservation } from '@services/observations/interface';
import { usePopout } from 'src/composables/use-popout';
import { useMiniGraph } from 'src/composables/use-mini-graph';
import { waitForPendingReadingSynchronization } from 'src/composables/use-observation/use-readings';
import { observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';
import { useChronicleInterface } from 'src/composables/use-chronicle-interface';
import { resolveCreationRouteName, resolveHomeRouteName } from 'src/composables/use-chronicle-interface/routes';
import {
  deletingObservationIds,
  observationDeletionRevision,
  isObservationMutationBlocked,
  setObservationMutationBlocked,
  markObservationDeleted,
  waitForObservationTasks,
} from 'src/utils/observation-mutation-guard';

/**
 * Single source of truth for all chronicle-related actions
 * (create, import, export, save-as, merge, cloud, load example).
 *
 * Every UI surface (drawer, home page, active-chronicle card…) should
 * delegate to these methods instead of reimplementing the logic.
 */
export const useChronicleActions = (importProject?: (path: string) => Promise<void>) => {
  // The web interceptor already displayed the translated quota and limit.
  const isQuotaError = (error: any) => error?.response?.data?.code === 'OBSERVATION_QUOTA_EXCEEDED';
  const $q = useQuasar();
  const router = useRouter();
  const { t } = useI18n();
  const observation = useObservation();
  const { isRecording, leaveRecording } = useLeaveRecording();
  const { openPreferredScreen } = useChronicleInterface();
  const cloud = cloudEnabled ? useCloud() : null;

  const deleteObservation = async (target: Pick<IObservation, 'id' | 'name'>): Promise<boolean> => {
    if (!target.id || isObservationMutationBlocked(target.id)) return false;
    const recording = () => observation.sharedState.currentObservation?.id === target.id && isRecording();
    if (recording()) {
      $q.notify({ type: 'warning', message: t('chronicleActions.deleteRecording') });
      return false;
    }
    let memberships: string;
    try {
      const { projectService } = await import('@services/projects/index.service');
      const projects = await projectService.list(target.id);
      memberships = projects.length
        ? ' ' + t('projects.deletedFrom', { names: projects.map((p) => p.name).join(', ') }, projects.length)
        : '';
    } catch {
      $q.notify({ type: 'negative', message: t('projects.failed') });
      return false;
    }
    const confirmed = await new Promise<boolean>((resolve) => {
      $q.dialog({
        title: t('chronicleActions.deleteTitle'),
        message: t('chronicleActions.deleteMessage', { name: target.name }) + memberships,
        cancel: { label: t('dialogs.cancel'), flat: true, noCaps: true },
        ok: { label: t('chronicleActions.deleteConfirm'), color: 'negative', noCaps: true },
      }).onOk(() => resolve(true)).onDismiss(() => resolve(false));
    });
    if (!confirmed || isObservationMutationBlocked(target.id)) return false;
    if (recording()) {
      $q.notify({ type: 'warning', message: t('chronicleActions.deleteRecording') });
      return false;
    }
    const active = observation.sharedState.currentObservation?.id === target.id;
    const lock = isWeb && !active ? await requestObservationLock(target.id) : null;
    if (isWeb && !active && !lock) {
      $q.notify({ type: 'warning', message: t(navigator.locks ? 'observationTabs.busy' : 'observationTabs.unsupported') });
      return false;
    }
    setObservationMutationBlocked(target.id, true);
    try {
      if (active) {
        observation.sharedState.loading = true;
        const popout = usePopout();
        popout.requestClose('buttons');
        popout.requestClose('video');
        useMiniGraph().requested.value = false;
        await waitForPendingReadingSynchronization();
      }
      await observationGraphMetaPersistQueue.whenIdle(target.id);
      await waitForObservationTasks(target.id);
      await observationService.delete(target.id);
      markObservationDeleted(target.id);
      if (observation.sharedState.currentObservation?.id === target.id) {
        observation.methods.closeObservation();
        void router.push({ name: 'user_home' }).catch((error: unknown) => console.error('Navigation after deletion failed:', error));
      }
      $q.notify({ type: 'positive', message: t('chronicleActions.deleteSuccess', { name: target.name }) });
      return true;
    } catch (error) {
      console.error('deleteObservation failed:', error);
      $q.notify({ type: 'negative', message: t('chronicleActions.deleteError') });
      return false;
    } finally {
      lock?.release();
      setObservationMutationBlocked(target.id, false);
      if (active && observation.sharedState.currentObservation?.id === target.id) {
        observation.sharedState.loading = false;
      }
    }
  };

  const createObservation = async () => {
    const diagRes = await createDialog({
      component: CreateObservationDialog,
      componentProps: {},
      persistent: true,
    });

    if (!diagRes || diagRes === false) {
      return;
    }
    if (!await leaveRecording()) return;

    const createOptions: {
      name: string;
      description?: string;
      mode: any;
      videoPath?: string;
      meta?: Record<string, unknown>;
    } = {
      name: diagRes.name,
      description: diagRes.description,
      mode: diagRes.mode,
      ...(diagRes.meta ? { meta: diagRes.meta } : {}),
    };

    if (diagRes.videoPath) {
      createOptions.videoPath = diagRes.videoPath;
    }

    // Dès que la chronique est chargée, ses boutons sont utilisables : une page
    // ouverte entre-temps ne doit pas être remplacée par la page d'arrivée. Aller
    // à la page habituelle ne compte pas : la navigation y mène aussi d'elle-même
    // quand le type créé ne propose pas la page en cours.
    let leftMeanwhile = false;
    const stopWatching = router.beforeEach((to) => {
      leftMeanwhile = to.name !== resolveHomeRouteName(observation.sharedState.currentObservation);
    });

    try {
      const createdId = await observation.methods.createObservation(createOptions);
      const created = observation.sharedState.currentObservation;
      // Si la synchronisation a empêché la fermeture, l'ancienne chronique
      // est toujours active. Ne jamais y copier le protocole de la nouvelle.
      if (!created || created.id !== createdId) {
        $q.notify({ type: 'warning', message: t('chronicleActions.createdNotOpened', { name: diagRes.name }) });
        return;
      }
      if (diagRes.sourceObservationId) {
        await protocolService.cloneProtocol(diagRes.sourceObservationId, createdId);
        await observation.protocol.methods.loadProtocol(created);
      }

      await nextTick();
      await new Promise(resolve => setTimeout(resolve, 100));
      if (leftMeanwhile || observation.sharedState.currentObservation?.id !== createdId) return;
      // La chronique s'ouvre dans l'interface de son type si celle-ci a sa
      // propre page d'arrivée ; sinon la page habituelle.
      await router.push({
        name: resolveCreationRouteName(
          { mode: diagRes.mode, videoPath: diagRes.videoPath, meta: diagRes.meta },
          isManualEntry(diagRes) && !diagRes.sourceObservationId
            ? 'user_protocol'
            : 'user_observation',
        ),
      });
    } catch (error) {
      if (isQuotaError(error)) return;
      console.error('createObservation failed:', error);
      $q.notify({
        type: 'negative',
        message: t('chronicleActions.createError'),
        caption:
          error instanceof Error ? error.message : t('common.unknownError'),
      });
    } finally {
      stopWatching();
    }
  };

  const importObservation = async () => {
    if (!window.api || !window.api.showOpenDialog || !window.api.readFile) {
      $q.notify({
        type: 'negative',
        message: t('dialogs.createObservation.electronUnavailable'),
      });
      return;
    }

    try {
      let defaultPath = '';
      if (window.api?.getActographFolder) {
        defaultPath = await window.api.getActographFolder();
      }

      const dialogResult = await window.api.showOpenDialog({
        defaultPath: defaultPath || undefined,
        filters: [
          { name: t('projects.files'), extensions: ['jchronic', 'chronic', 'jproject'] },
          { name: t('dialogs.createObservation.allFiles'), extensions: ['*'] },
        ],
      });

      if (dialogResult.canceled || !dialogResult.filePaths || dialogResult.filePaths.length === 0) {
        return;
      }
      const path = dialogResult.filePaths[0];
      if (importProject && path.toLowerCase().endsWith('.jproject')) {
        await importProject(path);
        return;
      }
      if (!await leaveRecording()) return;
      const newObservation = await importService.importFromFile(path);
      await observation.methods.loadObservation(newObservation.id);

      await nextTick();
      await new Promise(resolve => setTimeout(resolve, 150));

      $q.notify({
        type: 'positive',
        message: t('chronicleActions.importSuccess'),
        caption: newObservation.name,
      });
      if (observation.sharedState.currentObservation?.id === newObservation.id) await openPreferredScreen();
    } catch (error: any) {
      if (isQuotaError(error)) return;
      console.error('importObservation failed:', error);
      $q.notify({
        type: 'negative',
        message: t('chronicleActions.importError'),
        caption:
          error?.response?.data?.message ||
          error?.message ||
          t('common.unknownError'),
      });
    }
  };

  const exportObservation = async () => {
    const currentObservation = observation.sharedState.currentObservation;

    if (!currentObservation) {
      $q.notify({
        type: 'warning',
        message: t('chronicleActions.exportNoChronicle'),
      });
      return;
    }

    if (!currentObservation.id) {
      $q.notify({
        type: 'negative',
        message: t('chronicleActions.exportMissingId'),
      });
      return;
    }

    try {
      const filePath = await exportService.exportObservation(currentObservation);

      if (filePath) {
        $q.notify({
          type: 'positive',
          message: t('chronicleActions.exportSuccess'),
          caption: t('chronicleActions.exportSavedTo', { path: filePath }),
          timeout: 10000,
          actions: window.api?.showItemInFolder
            ? [{
                label: t('chronicleActions.openContainingFolder'),
                color: 'white',
                handler: () => { window.api?.showItemInFolder?.(filePath); },
              }]
            : undefined,
        });
      }
    } catch (error) {
      console.error('exportObservation failed:', error);
      $q.notify({
        type: 'negative',
        message: t('chronicleActions.exportError'),
        caption:
          error instanceof Error ? error.message : t('common.unknownError'),
      });
    }
  };

  /**
   * Fait une copie d'une chronique (celle ouverte par défaut) et l'ouvre.
   * Vrai si la copie est ouverte.
   */
  const saveAsObservation = async (
    target: Pick<IObservation, 'id' | 'name' | 'videoPath'> | null = observation.sharedState.currentObservation,
  ): Promise<boolean> => {
    if (!target) {
      $q.notify({
        type: 'warning',
        message: t('chronicleActions.saveAsNoChronicle'),
      });
      return false;
    }
    const newName = await createDialog({
      component: SaveAsDialog,
      componentProps: { currentName: target.name },
      persistent: true,
    });

    if (!newName || typeof newName !== 'string') {
      return false;
    }
    // Avant la copie : si elle porte sur la chronique enregistrée, elle a sa fin.
    if (!await leaveRecording()) return false;

    let copy: IObservation;
    try {
      // La copie est faite par l'API : elle doit avoir les dernières saisies.
      if (observation.sharedState.currentObservation?.id === target.id) {
        await observation.readings.methods.settleReadings();
        await observationGraphMetaPersistQueue.whenIdle(target.id);
        await waitForObservationTasks(target.id);
      }
      copy = await exportService.saveAsObservation(target, newName);
    } catch (error) {
      if (isQuotaError(error)) return false;
      console.error('saveAsObservation failed:', error);
      $q.notify({
        type: 'negative',
        message: t('chronicleActions.saveAsError'),
        caption:
          error instanceof Error ? error.message : t('common.unknownError'),
      });
      return false;
    }

    try {
      await observation.methods.loadObservation(copy.id);
    } catch (error) {
      console.error('Failed to open the copy:', error);
    }
    if (observation.sharedState.currentObservation?.id !== copy.id) {
      $q.notify({ type: 'warning', message: t('chronicleActions.saveAsNotOpened', { name: copy.name }) });
      return false;
    }
    $q.notify({
      type: 'positive',
      message: t('chronicleActions.saveAsSuccess'),
      caption: copy.name,
    });
    return true;
  };

  const mergeObservations = async () => {
    // Avant la fenêtre, qui fusionne elle-même : une séance fusionnée a sa fin.
    if (!await leaveRecording()) return;
    const mergedObservation = await createDialog({
      component: MergeObservationsDialog,
      componentProps: {},
      persistent: true,
    });

    if (
      !mergedObservation ||
      typeof mergedObservation !== 'object' ||
      !('id' in mergedObservation) ||
      typeof (mergedObservation as { id: unknown }).id !== 'number'
    ) {
      return;
    }

    const merged = mergedObservation as { id: number; name?: string };

    try {
      await observation.methods.loadObservation(merged.id);
      await nextTick();
      await new Promise(resolve => setTimeout(resolve, 100));

      $q.notify({
        type: 'positive',
        message: t('chronicleActions.mergeSuccess'),
        caption: merged.name,
      });
      await router.push({ name: 'user_home' });
    } catch (error) {
      console.error('mergeObservations load failed:', error);
      $q.notify({
        type: 'negative',
        message: t('chronicleActions.mergeLoadError'),
        caption:
          error instanceof Error ? error.message : t('common.unknownError'),
      });
    }
  };

  const openCloud = async () => {
    if (!cloud) return;
    await cloud.methods.init();

    if (!cloud.sharedState.isAuthenticated) {
      $q.dialog({
        component: CloudLoginDialog,
      }).onOk(() => {
        openCloudSyncDialog();
      });
    } else {
      openCloudSyncDialog();
    }
  };

  const uploadActiveChronicleToCloud = async () => {
    if (!cloud) return;
    await cloud.methods.init();

    const currentObservation = observation.sharedState.currentObservation;
    if (!currentObservation?.id) {
      $q.notify({ type: 'warning', message: t('cloud.noActiveChronicle') });
      return;
    }

    if (!cloud.sharedState.isAuthenticated) {
      await openCloud();
      return;
    }

    try {
      const result = await cloud.methods.uploadChronicle(
        currentObservation.id,
        currentObservation.name,
        t('cloud.uploadDescriptionDefault'),
      );

      if (result.success) {
        $q.notify({
          type: 'positive',
          message: t('cloud.uploadSuccess'),
          caption: t('cloud.uploadActiveSuccessCaption', { name: currentObservation.name }),
        });
      } else {
        $q.notify({
          type: 'negative',
          message: t('cloud.uploadError'),
          caption: result.error || t('common.unknownError'),
        });
      }
    } catch (error) {
      console.error('uploadActiveChronicleToCloud failed:', error);
      $q.notify({
        type: 'negative',
        message: t('cloud.uploadError'),
        caption:
          error instanceof Error ? error.message : t('common.unknownError'),
      });
    }
  };

  const openCloudSyncDialog = () => {
    $q.dialog({
      component: CloudSyncDialog,
    }).onOk((result: { action: string; observationId?: number }) => {
      if (result.action === 'logout') {
        openCloud();
      } else if (result.observationId && result.observationId === observation.sharedState.currentObservation?.id) {
        void openPreferredScreen();
      }
    });
  };

  /** Un exemple s'ouvre toujours dans une nouvelle copie : le dire évite de chercher comment en faire une. */
  const openExampleCopy = async (id: number) => {
    await observation.methods.loadObservation(id);
    if (observation.sharedState.currentObservation?.id !== id) return;
    $q.notify({
      type: 'positive',
      message: t('chronicleActions.exampleOpened'),
      // Sur téléphone, le bas de l'écran est la barre de navigation.
      position: compactWorkspace.value ? 'top' : 'bottom',
    });
    await openPreferredScreen();
  };

  const loadExample = async () => {
    if (!await leaveRecording()) return;
    try {
      const exampleObservation = await observation.methods.cloneExampleObservation();
      await openExampleCopy(exampleObservation.id);
    } catch (error) {
      if (isQuotaError(error)) return;
      console.error('loadExample failed:', error);
      $q.notify({
        type: 'negative',
        message: t('chronicleActions.loadExampleError'),
        caption:
          error instanceof Error ? error.message : t('common.unknownError'),
      });
    }
  };

  const loadNamedExample = async (exampleKey: string) => {
    if (!await leaveRecording()) return;
    try {
      const exampleObservation =
        await observation.methods.cloneExampleObservationByKey(exampleKey);
      await openExampleCopy(exampleObservation.id);
    } catch (error) {
      if (isQuotaError(error)) return;
      console.error('loadNamedExample failed:', error);
      $q.notify({
        type: 'negative',
        message: t('chronicleActions.loadExampleError'),
        caption:
          error instanceof Error ? error.message : t('common.unknownError'),
      });
    }
  };

  return {
    deleteObservation,
    deletingObservationIds,
    observationDeletionRevision,
    createObservation,
    importObservation,
    exportObservation,
    saveAsObservation,
    mergeObservations,
    openCloud,
    uploadActiveChronicleToCloud,
    loadExample,
    loadNamedExample,
  };
};
