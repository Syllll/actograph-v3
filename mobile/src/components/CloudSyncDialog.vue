<template>
  <q-dialog ref="dialogRef" @hide="onDialogHide" maximized>
    <q-card class="cloud-sync-dialog column">
      <!-- Header -->
      <q-card-section class="cloud-sync-header bg-primary text-white">
        <div class="row items-center justify-between">
          <div class="row items-center">
            <q-icon name="mdi-cloud" size="24px" class="q-mr-sm" />
            <div>
              <div class="text-h6">Cloud ActoGraph</div>
              <div class="text-caption">{{ cloud.sharedState.currentEmail }}</div>
            </div>
          </div>
          <div class="row items-center q-gutter-sm">
            <q-chip v-if="cloud.sharedState.isListLoaded" color="white" text-color="primary" dense>
              {{ cloud.chroniclesCount.value }}/{{ cloud.cloudLimit }}
            </q-chip>
            <q-btn flat round icon="mdi-close" aria-label="Fermer" @click="onCloseClick" />
          </div>
        </div>
      </q-card-section>

      <!-- Actions bar -->
      <q-card-section class="q-py-sm bg-grey-2">
        <div class="row items-center justify-between">
          <q-btn
            flat
            dense
            color="control"
            icon="mdi-refresh"
            label="Actualiser"
            @click="methods.refresh"
            :loading="cloud.sharedState.isLoading"
            :disable="cloud.sharedState.needsReconnect"
          />
          <q-btn
            flat
            dense
            color="muted"
            icon="mdi-account-switch"
            label="Changer de compte"
            @click="methods.changeAccount"
          />
        </div>
      </q-card-section>

      <!-- La liste déjà reçue reste affichée si son actualisation échoue -->
      <q-banner v-if="cloud.sharedState.error && cloud.sharedState.isListLoaded" class="bg-negative text-white" dense>
        <template v-slot:avatar>
          <q-icon name="mdi-alert-circle" />
        </template>
        {{ cloud.sharedState.error }}
        <template v-slot:action>
          <q-btn flat label="Réessayer" @click="methods.refresh" />
        </template>
      </q-banner>

      <!-- Chronicles list -->
      <q-card-section class="col q-pa-none scroll">
        <!-- Session expirée -->
        <div v-if="cloud.sharedState.needsReconnect" class="text-center q-pa-xl" role="alert">
          <q-icon name="mdi-lock-clock" size="64px" class="q-mb-md text-muted" />
          <div class="text-h6">Votre session a expiré</div>
          <div class="text-body2 text-muted q-mt-sm">
            Ressaisissez votre mot de passe pour retrouver vos fichiers. Ils sont toujours dans le cloud.
          </div>
          <q-btn
            class="q-mt-lg"
            color="primary"
            icon="mdi-login"
            label="Se reconnecter"
            unelevated
            @click="methods.reconnect"
          />
        </div>

        <!-- Liste jamais reçue -->
        <div
          v-else-if="cloud.sharedState.error && !cloud.sharedState.isListLoaded && !cloud.sharedState.isLoading"
          class="text-center q-pa-xl"
          role="alert"
        >
          <q-icon name="mdi-cloud-alert" size="64px" class="q-mb-md text-muted" />
          <div class="text-h6">Liste non chargée</div>
          <div class="text-body2 text-muted q-mt-sm">{{ cloud.sharedState.error }}</div>
          <q-btn
            class="q-mt-lg"
            color="primary"
            icon="mdi-refresh"
            label="Réessayer"
            unelevated
            @click="methods.refresh"
          />
        </div>

        <q-list v-else separator>
          <!-- Empty state -->
          <div v-if="cloud.sharedState.isListLoaded && cloud.sharedState.remoteChronicles.length === 0 && !cloud.sharedState.isLoading" class="text-center q-pa-xl text-muted">
            <q-icon name="mdi-cloud-off-outline" size="64px" class="q-mb-md" />
            <div class="text-h6">Aucun fichier dans le cloud</div>
            <div class="text-body2 q-mt-sm">
              Uploadez vos chroniques depuis la page d'accueil
            </div>
          </div>

          <!-- Loading -->
          <div v-if="cloud.sharedState.isLoading && cloud.sharedState.remoteChronicles.length === 0" class="text-center q-pa-xl">
            <q-spinner-dots size="40px" color="control" />
            <div class="q-mt-md text-muted">Chargement...</div>
          </div>

          <!-- Chronicle items -->
          <q-item
            v-for="chronicle in cloud.sharedState.remoteChronicles"
            :key="chronicle.id"
            class="chronicle-item"
          >
            <q-item-section avatar>
              <q-avatar
                :color="chronicle.isJchronic ? 'primary' : 'grey-5'"
                text-color="white"
                :icon="chronicle.isJchronic ? 'mdi-file-document' : 'mdi-file-clock'"
              />
            </q-item-section>

            <q-item-section>
              <q-item-label class="text-weight-medium">
                {{ chronicle.name }}
              </q-item-label>
              <q-item-label caption>
                <q-chip
                  :color="chronicle.isJchronic ? 'primary' : 'grey'"
                  text-color="white"
                  size="sm"
                  dense
                  class="q-mr-xs"
                >
                  {{ chronicle.isJchronic ? '.jchronic' : '.chronic' }}
                </q-chip>
                <span class="text-muted">
                  {{ formatDate(chronicle.updatedAt) }}
                </span>
              </q-item-label>
              <q-item-label v-if="!chronicle.isJchronic" caption class="text-notice q-mt-xs">
                <q-icon name="mdi-information" size="14px" class="q-mr-xs" />
                Format ancien .chronic — converti à la volée à l'import
              </q-item-label>
            </q-item-section>

            <q-item-section side>
              <div class="row q-gutter-xs">
                <q-btn
                  round
                  flat
                  color="notice"
                  icon="mdi-download"
                  aria-label="Télécharger"
                  @click="methods.downloadChronicle(chronicle)"
                  :loading="state.downloadingId === chronicle.id"
                />
                <q-btn
                  round
                  flat
                  color="muted"
                  icon="mdi-share-variant"
                  aria-label="Partager"
                  @click="methods.shareChronicle(chronicle)"
                  :loading="state.sharingId === chronicle.id"
                />
                <q-btn
                  round
                  flat
                  color="danger"
                  icon="mdi-delete"
                  aria-label="Supprimer"
                  @click="methods.confirmDelete(chronicle)"
                  :loading="state.deletingId === chronicle.id"
                />
              </div>
            </q-item-section>
          </q-item>
        </q-list>
      </q-card-section>

      <!-- Footer -->
      <q-card-section class="cloud-sync-footer bg-grey-1 q-py-sm">
        <div class="text-center text-caption text-muted">
          Limite : {{ cloud.cloudLimit }} fichiers par compte
        </div>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent, reactive, onMounted } from 'vue';
import { useDialogPluginComponent, useQuasar } from 'quasar';
import { useCloud } from '@composables/use-cloud';
import CloudLoginDialog from './CloudLoginDialog.vue';
import { shareService } from '@services/share.service';
import { actographCloudService, type ICloudChronicle } from '@services/actograph-cloud.service';
import { toChronicleFileName } from '@utils/chronicle-name';

export default defineComponent({
  name: 'CloudSyncDialog',
  emits: [...useDialogPluginComponent.emits],
  setup() {
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    const $q = useQuasar();
    const cloud = useCloud();

    const state = reactive({
      downloadingId: null as number | null,
      deletingId: null as number | null,
      sharingId: null as number | null,
    });

    const formatDate = (dateString: string): string => {
      try {
        const date = new Date(dateString);
        return date.toLocaleDateString('fr-FR', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        });
      } catch {
        return dateString;
      }
    };

    const methods = {
      async refresh() {
        await cloud.methods.refreshList();
      },

      reconnect() {
        // La connexion recharge elle-même la liste.
        $q.dialog({
          component: CloudLoginDialog,
          componentProps: { email: cloud.sharedState.currentEmail ?? '' },
        });
      },

      async changeAccount() {
        $q.dialog({
          title: 'Changer de compte',
          message: 'Voulez-vous vous déconnecter et utiliser un autre compte ?',
          cancel: true,
          persistent: true,
        }).onOk(async () => {
          await cloud.methods.logout();
          onDialogOK({ action: 'logout' });
        });
      },

      async downloadChronicle(chronicle: ICloudChronicle) {
        state.downloadingId = chronicle.id;

        try {
          const result = await cloud.methods.downloadChronicle(chronicle);

          if (result.success) {
            $q.notify({
              type: 'positive',
              message: 'Chronique téléchargée !',
              caption: `${chronicle.name} a été importée sur votre appareil.`,
            });
            onDialogOK({ action: 'downloaded', observationId: result.observationId });
          } else {
            $q.notify({
              type: 'negative',
              message: 'Erreur de téléchargement',
              caption: result.error,
            });
          }
        } finally {
          state.downloadingId = null;
        }
      },

      confirmDelete(chronicle: ICloudChronicle) {
        $q.dialog({
          title: 'Supprimer du cloud',
          message: `Voulez-vous supprimer "${chronicle.name}" du cloud ? Cette action est irréversible.`,
          cancel: true,
          persistent: true,
          ok: {
            label: 'Supprimer',
            color: 'negative',
          },
        }).onOk(() => methods.deleteChronicle(chronicle));
      },

      async shareChronicle(chronicle: ICloudChronicle) {
        state.sharingId = chronicle.id;
        try {
          // .chronic => binaire (base64), .jchronic => texte
          const downloadResult = await actographCloudService.downloadChronicle(chronicle.id, {
            binary: !chronicle.isJchronic,
          });
          if (!downloadResult.success || !downloadResult.content) {
            $q.notify({
              type: 'negative',
              message: 'Erreur de téléchargement',
              caption: downloadResult.error || 'Impossible de récupérer le fichier',
            });
            return;
          }

          const fileName = toChronicleFileName(chronicle.name, chronicle.isJchronic);
          const result = chronicle.isJchronic
            ? await shareService.shareContent(downloadResult.content as string, fileName)
            : await shareService.shareBinaryContent(
                downloadResult.content as string,
                fileName
              );
          if (!result.success) {
            $q.notify({
              type: 'negative',
              message: 'Erreur de partage',
              caption: result.error,
            });
          }
        } finally {
          state.sharingId = null;
        }
      },

      async deleteChronicle(chronicle: ICloudChronicle) {
        state.deletingId = chronicle.id;

        try {
          const result = await cloud.methods.deleteChronicle(chronicle.id);

          if (result.success) {
            $q.notify({
              type: 'positive',
              message: 'Fichier supprimé',
              caption: `${chronicle.name} a été supprimé du cloud.`,
            });
          } else {
            $q.notify({
              type: 'negative',
              message: 'Erreur de suppression',
              caption: result.error,
            });
          }
        } finally {
          state.deletingId = null;
        }
      },
    };

    const onCloseClick = () => {
      onDialogCancel();
    };

    onMounted(() => {
      cloud.methods.refreshList();
    });

    return {
      dialogRef,
      onDialogHide,
      onCloseClick,
      cloud,
      state,
      methods,
      formatDate,
    };
  },
});
</script>

<style scoped lang="scss">
.cloud-sync-dialog {
  height: 100%;
}

// La fenêtre couvre tout l'écran : dégager la barre d'état et la barre du bas.
// Sur iPhone, Quasar le fait déjà (`q-ios-padding`).
body:not(.q-ios-padding) .cloud-sync-header {
  padding-top: calc(16px + env(safe-area-inset-top));
}

body:not(.q-ios-padding) .cloud-sync-footer {
  padding-bottom: calc(8px + env(safe-area-inset-bottom)) !important;
}

.chronicle-item {
  transition: background-color 0.2s ease;

  &:active {
    background-color: rgba(0, 0, 0, 0.05);
  }
}
</style>
