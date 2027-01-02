<template>
  <DPage :padding="true">
    <!-- Si chronique chargée -->
    <template v-if="chronicle.hasChronicle.value">
      <q-card class="chronicle-card q-mb-md">
        <q-card-section class="chronicle-header">
          <div class="row items-center">
            <q-avatar color="accent-strong" text-color="white" icon="mdi-clipboard-text" size="48px" class="q-mr-md" />
            <div class="col" style="min-width: 0; overflow-wrap: anywhere">
              <div class="text-h6">{{ chronicle.sharedState.currentChronicle?.name }}</div>
              <div class="text-caption chronicle-description">
                {{ chronicle.sharedState.currentChronicle?.description || 'Aucune description' }}
              </div>
            </div>
          </div>
        </q-card-section>

        <q-card-section class="stats-section">
          <div class="row no-wrap">
            <div class="stat-item col text-center">
              <div class="text-h4 text-weight-bold stat-value">{{ chronicle.sharedState.currentReadings.length }}</div>
              <div class="stat-label text-caption">
                <q-icon name="mdi-database" size="14px" class="q-mr-xs" />
                Relevés
              </div>
            </div>
            <q-separator vertical />
            <div class="stat-item col text-center">
              <div class="text-h4 text-weight-bold stat-value">{{ chronicle.sharedState.currentProtocol.length }}</div>
              <div class="stat-label text-caption">
                <q-icon name="mdi-folder-outline" size="14px" class="q-mr-xs" />
                Catégories
              </div>
            </div>
          </div>
        </q-card-section>

        <q-card-actions vertical class="q-pa-md">
          <div v-if="!chronicle.canRecord.value" class="text-body2 text-muted text-center q-mb-md">
            Cette chronique se consulte seulement sur le téléphone.
            Une nouvelle observation reprendra son protocole.
          </div>

          <!-- Primary CTA -->
          <q-btn
            color="accent-strong"
            :label="chronicle.canRecord.value ? 'Faire une observation' : 'Nouvelle observation'"
            icon="mdi-binoculars"
            @click="methods.startObservation"
            class="home-primary-btn full-width q-mb-md"
            unelevated
          />

          <!-- Tertiary actions -->
          <q-btn
            flat
            label="Partager"
            icon="mdi-share-variant"
            @click="methods.shareCurrentChronicle"
            :loading="state.sharingId === chronicle.sharedState.currentChronicle?.id"
            class="full-width home-action-btn"
          />
          <q-separator class="q-my-sm" />
          <q-btn
            flat
            label="Charger une autre chronique"
            icon="mdi-swap-horizontal"
            @click="methods.unloadCurrentChronicle"
            class="full-width home-action-btn"
            size="sm"
          />
        </q-card-actions>
      </q-card>
    </template>

    <!-- Si pas de chronique -->
    <template v-else>
      <div class="empty-state q-pa-lg text-center">
        <AppLogo :width="190" class="q-mb-md" />
        <div class="text-h5 q-mt-md text-weight-medium">Bienvenue sur ActoGraph</div>
        <div class="text-body1 text-muted q-mb-lg">
          Créez ou chargez une chronique pour commencer
        </div>

        <q-btn
          color="accent-strong"
          label="Nouvelle chronique"
          icon="mdi-plus"
          @click="state.showCreateDialog = true"
          class="home-primary-btn"
          unelevated
        />
      </div>

      <!-- Chargement -->
      <div v-if="state.loading" class="text-center q-pa-lg">
        <q-spinner-dots size="40px" color="control" />
      </div>

      <!-- Liste des chroniques existantes -->
      <q-card v-else-if="state.chronicles.length > 0" class="chronicles-list q-mt-md">
        <q-card-section class="q-pb-none">
          <div class="text-subtitle1 text-weight-medium">Chroniques sur l'appareil</div>
        </q-card-section>

        <q-list separator>
          <q-item
            v-for="chr in state.chronicles"
            :key="chr.id"
            class="chronicle-item"
          >
            <q-item-section avatar @click="methods.loadChronicle(chr.id)" class="cursor-pointer">
              <q-avatar color="primary" text-color="white" icon="mdi-clipboard-text" />
            </q-item-section>
            <q-item-section @click="methods.loadChronicle(chr.id)" class="cursor-pointer">
              <q-item-label class="text-weight-medium">{{ chr.name }}</q-item-label>
              <q-item-label caption>
                <q-icon name="mdi-database" size="12px" class="q-mr-xs" />
                {{ chr.readings_count }} relevés
              </q-item-label>
            </q-item-section>
            <q-item-section side>
              <div class="row items-center no-wrap">
                <q-btn
                  flat
                  round
                  dense
                  icon="mdi-delete-outline"
                  color="danger"
                  :aria-label="`Supprimer ${chr.name}`"
                  :loading="state.deletingId === chr.id"
                  @click.stop="methods.confirmDeleteChronicle(chr)"
                />
                <q-icon name="mdi-chevron-right" color="muted" class="cursor-pointer" @click="methods.loadChronicle(chr.id)" />
              </div>
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>

      <!-- Empty list state -->
      <div v-else class="text-center q-mt-xl text-muted">
        <q-icon name="mdi-clipboard-text-off-outline" size="48px" />
        <div class="q-mt-sm text-body2">Aucune chronique enregistrée</div>
      </div>
    </template>

    <q-file
      v-model="state.importFile"
      label="Importer un fichier"
      hint=".chronic ou .jchronic — sans connexion"
      accept=".chronic,.jchronic,application/json,application/octet-stream"
      outlined
      class="q-mt-md q-mb-lg"
      :loading="state.importing"
      :disable="state.importing || chronicle.sharedState.isPlaying || chronicle.sharedState.isPaused"
      @update:model-value="methods.importLocalFile"
    >
      <template #prepend><q-icon name="mdi-file-import" class="text-control" /></template>
    </q-file>

    <!-- Section Cloud - Toujours visible -->
    <q-card class="cloud-card q-mt-md">
      <q-card-section class="cloud-header">
        <div class="row items-center justify-between">
          <div class="row items-center">
            <q-avatar 
              :color="cloud.sharedState.isAuthenticated ? 'primary' : 'blue-grey-7'" 
              text-color="white" 
              icon="mdi-cloud" 
              size="40px" 
              class="q-mr-md" 
            />
            <div>
              <div class="text-subtitle1 text-weight-medium">Cloud ActoGraph</div>
              <div v-if="cloud.sharedState.isAuthenticated" class="text-caption text-muted">
                {{ cloud.sharedState.currentEmail }}
              </div>
              <div v-else-if="cloud.sharedState.needsReconnect" class="text-caption text-muted">
                Session expirée — {{ cloud.sharedState.currentEmail }}
              </div>
              <div v-else class="text-caption text-muted">
                Facultatif — connexion pour les échanges en ligne
              </div>
            </div>
          </div>
          <q-chip 
            v-if="cloud.sharedState.isListLoaded" 
            :color="cloud.isCloudFull.value ? 'warning' : 'primary'" 
            :text-color="cloud.isCloudFull.value ? 'primary' : 'white'" 
            dense
            class="q-ml-sm"
          >
            {{ cloud.chroniclesCount.value }}/{{ cloud.cloudLimit }}
          </q-chip>
        </div>
      </q-card-section>

      <q-card-section class="q-pt-none">
        <div class="row q-gutter-sm">
          <!-- Bouton principal : Connexion ou Voir le cloud -->
          <q-btn
            v-if="!cloud.sharedState.isAuthenticated"
            color="primary"
            :label="cloud.sharedState.needsReconnect ? 'Se reconnecter' : 'Se connecter'"
            icon="mdi-login"
            @click="methods.openCloud"
            class="col"
            unelevated
          />
          <template v-else>
            <q-btn
              color="primary"
              label="Voir le cloud"
              icon="mdi-cloud-search"
              @click="methods.openCloudSyncDialog"
              class="col"
              unelevated
            />
            <!-- Bouton upload pour chronique active -->
            <q-btn
              v-if="chronicle.hasChronicle.value"
              color="accent-strong"
              icon="mdi-cloud-upload"
              :aria-label="cloud.isCloudFull.value ? 'Cloud plein' : 'Envoyer la chronique active'"
              @click="methods.uploadCurrentChronicle"
              :loading="state.uploadingId === chronicle.sharedState.currentChronicle?.id"
              :disable="cloud.isCloudFull.value"
              unelevated
              class="cloud-upload-btn"
            />
          </template>
        </div>
      </q-card-section>
    </q-card>

    <!-- Dialog création -->
    <q-dialog v-model="state.showCreateDialog">
      <q-card style="min-width: 320px" class="create-dialog">
        <q-card-section class="bg-primary text-white">
          <div class="text-h6">Nouvelle chronique</div>
        </q-card-section>

        <q-card-section class="q-pt-md">
          <q-input
            v-model="state.newChronicle.name"
            label="Nom de la chronique"
            outlined
            autofocus
            :rules="[val => !!val?.trim() || 'Le nom est requis']"
          />
          <q-input
            v-model="state.newChronicle.description"
            label="Description (optionnel)"
            outlined
            type="textarea"
            rows="3"
            class="q-mt-md"
          />
        </q-card-section>

        <q-card-actions align="right" class="q-px-md q-pb-md">
          <q-btn flat label="Annuler" color="muted" v-close-popup />
          <q-btn
            color="accent-strong"
            label="Créer"
            unelevated
            @click="methods.createChronicle"
            :disable="!state.newChronicle.name.trim()"
            :loading="state.creating"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </DPage>
</template>

<script lang="ts">
import { defineComponent, reactive, onMounted } from 'vue';
import { useQuasar } from 'quasar';
import { useChronicle, useObservationLaunch, useCloud } from '@composables';
import { observationService } from '@services/observation.service';
import { importService } from '@services/import.service';
import { shareService } from '@services/share.service';
import { AppLogo, DPage } from '@components';
import CloudLoginDialog from '@components/CloudLoginDialog.vue';
import CloudSyncDialog from '@components/CloudSyncDialog.vue';
import type { IObservationWithCounts } from '@database/repositories/observation.repository';

export default defineComponent({
  name: 'HomePage',
  components: {
    AppLogo,
    DPage,
  },
  setup() {
    const $q = useQuasar();
    const chronicle = useChronicle();
    const observationLaunch = useObservationLaunch();
    const cloud = useCloud();

    const state = reactive({
      chronicles: [] as IObservationWithCounts[],
      loading: false,
      importing: false,
      importFile: null as File | null,
      creating: false,
      showCreateDialog: false,
      newChronicle: {
        name: '',
        description: '',
      },
      uploadingId: null as number | null,
      sharingId: null as number | null,
      deletingId: null as number | null,
    });

    const methods = {
      importLocalFile: async (file: File | null) => {
        if (!file || state.importing) return;
        state.importing = true;
        try {
          const result = await importService.importFile(file);
          if (!result.success || !result.observationId) throw new Error(result.error || 'Import impossible');
          await chronicle.methods.loadChronicle(result.observationId);
          await methods.loadChronicles();
          $q.notify({
            type: 'positive',
            message: `Chronique « ${result.observationName} » importée`,
            caption: result.renamedCategoriesCount
              ? `${result.renamedCategoriesCount} catégorie(s) renommée(s) car leur nom existait déjà`
              : undefined,
          });
        } catch (error) {
          $q.notify({ type: 'negative', message: error instanceof Error ? error.message : 'Import impossible' });
        } finally {
          state.importing = false;
          state.importFile = null;
        }
      },
      loadChronicles: async () => {
        state.loading = true;
        try {
          state.chronicles = await observationService.getAll();
        } finally {
          state.loading = false;
        }
      },

      loadChronicle: async (id: number) => {
        try {
          await chronicle.methods.loadChronicle(id);
        } catch (error) {
          $q.notify({ type: 'negative', message: error instanceof Error ? error.message : 'Chargement impossible' });
        }
      },

      unloadCurrentChronicle: () => {
        if (!chronicle.sharedState.isPlaying && !chronicle.sharedState.isPaused) {
          chronicle.methods.unloadChronicle();
          return;
        }
        $q.dialog({
          title: 'Enregistrement en cours',
          message: 'L’enregistrement sera arrêté avant de changer de chronique.',
          cancel: true,
          persistent: true,
          ok: { label: 'Arrêter et changer', color: 'negative' },
        }).onOk(async () => {
          try {
            await chronicle.methods.closeActiveSession();
            chronicle.methods.unloadChronicle();
            await methods.loadChronicles();
          } catch (error) {
            $q.notify({ type: 'negative', message: error instanceof Error ? error.message : 'Arrêt impossible' });
          }
        });
      },

      confirmDeleteChronicle: (chr: IObservationWithCounts) => {
        $q.dialog({
          title: 'Supprimer la chronique',
          message: `« ${chr.name} » et ses ${chr.readings_count} relevé(s) seront supprimés de l’appareil. Cette action est irréversible.`,
          cancel: true,
          persistent: true,
          ok: { label: 'Supprimer', color: 'negative' },
        }).onOk(async () => {
          state.deletingId = chr.id;
          try {
            await observationService.delete(chr.id);
            await methods.loadChronicles();
            $q.notify({ type: 'positive', message: `Chronique « ${chr.name} » supprimée` });
          } catch (error) {
            $q.notify({ type: 'negative', message: error instanceof Error ? error.message : 'Suppression impossible' });
          } finally {
            state.deletingId = null;
          }
        });
      },

      createChronicle: async () => {
        if (state.creating || !state.newChronicle.name.trim()) return;
        state.creating = true;
        try {
          await chronicle.methods.createChronicle({
            name: state.newChronicle.name.trim(),
            description: state.newChronicle.description || undefined,
          });
          state.showCreateDialog = false;
          state.newChronicle.name = '';
          state.newChronicle.description = '';
          await methods.loadChronicles();
        } catch (error) {
          console.error('Failed to create chronicle:', error);
          $q.notify({
            type: 'negative',
            message: 'Erreur lors de la création de la chronique',
            caption: error instanceof Error ? error.message : 'Erreur inconnue',
            position: 'top',
          });
        } finally {
          state.creating = false;
        }
      },

      openCloud: async () => {
        // Initialiser le cloud si nécessaire
        await cloud.methods.init();

        if (!cloud.sharedState.isAuthenticated) {
          // Ouvrir le dialog de login
          $q.dialog({
            component: CloudLoginDialog,
            componentProps: { email: cloud.sharedState.currentEmail ?? '' },
          }).onOk(() => {
            // Connexion réussie, ouvrir le dialog de sync
            methods.openCloudSyncDialog();
          });
        } else {
          // Déjà connecté, ouvrir directement le dialog de sync
          methods.openCloudSyncDialog();
        }
      },

      openCloudSyncDialog: () => {
        $q.dialog({
          component: CloudSyncDialog,
        }).onOk((result: { action: string; observationId?: number }) => {
          if (result.action === 'logout') {
            // Utilisateur déconnecté, réouvrir le login
            methods.openCloud();
          } else if (result.action === 'downloaded' && result.observationId) {
            methods.loadChronicles();
            // Ouvrir une autre chronique arrêterait l'enregistrement en cours.
            if (chronicle.sharedState.isPlaying || chronicle.sharedState.isPaused) return;
            methods.loadChronicle(result.observationId);
          }
        });
      },

      uploadChronicle: async (id: number, name: string) => {
        // Initialiser le cloud si nécessaire
        await cloud.methods.init();

        if (!cloud.sharedState.isAuthenticated) {
          // Ouvrir le dialog de login d'abord
          $q.dialog({
            component: CloudLoginDialog,
            componentProps: { email: cloud.sharedState.currentEmail ?? '' },
          }).onOk(() => {
            // Connexion réussie, uploader
            methods.doUpload(id, name);
          });
        } else {
          await methods.doUpload(id, name);
        }
      },

      doUpload: async (id: number, name: string) => {
        // Vérifier si le cloud est plein
        if (cloud.isCloudFull.value) {
          $q.notify({
            type: 'warning',
            message: 'Cloud plein',
            caption: `Limite de ${cloud.cloudLimit} fichiers atteinte. Supprimez des fichiers pour en ajouter.`,
          });
          return;
        }

        state.uploadingId = id;

        try {
          const result = await cloud.methods.uploadChronicle(id);

          if (result.success) {
            $q.notify({
              type: 'positive',
              message: 'Chronique envoyée',
              caption: `${name} a été envoyée vers le cloud.`,
            });
          } else {
            $q.notify({
              type: 'negative',
              message: 'Échec de l’envoi',
              caption: result.error,
            });
          }
        } finally {
          state.uploadingId = null;
        }
      },

      uploadCurrentChronicle: async () => {
        const current = chronicle.sharedState.currentChronicle;
        if (current) {
          await methods.uploadChronicle(current.id, current.name);
        }
      },

      shareCurrentChronicle: async () => {
        const current = chronicle.sharedState.currentChronicle;
        if (!current) return;

        state.sharingId = current.id;
        try {
          const result = await shareService.shareChronicle(current.id);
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

      startObservation: () => {
        observationLaunch.launchObservation({
          onChronicleListChanged: methods.loadChronicles,
        });
      },
    };

    onMounted(async () => {
      await Promise.all([
        methods.loadChronicles(),
        // Initialiser le cloud en arrière-plan
        cloud.methods.init(),
      ]);
    });

    return {
      chronicle,
      cloud,
      state,
      methods,
    };
  },
});
</script>

<style scoped lang="scss">
.empty-state {
  min-height: 300px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.chronicle-card {
  border-radius: 16px;
  overflow: hidden;
}

.home-action-btn {
  color: #ffffff !important;

  :deep(.q-btn__content),
  :deep(.q-icon) {
    color: #ffffff !important;
  }
}

body.body--light .home-action-btn {
  color: var(--text) !important;

  :deep(.q-btn__content),
  :deep(.q-icon) {
    color: var(--text) !important;
  }
}

.chronicle-header {
  background: linear-gradient(135deg, rgba(249, 115, 22, 0.08) 0%, transparent 100%);
  border-bottom: 1px solid rgba(0, 0, 0, 0.05);
}

.chronicle-description,
.stat-label {
  color: var(--text-secondary);
}

// `.text-primary` is hardcoded to brand (#1f2937) in both themes, so near-invisible
// on the dark-mode card. Prefer theme-aware --text (black light / white dark).
.stat-value {
  color: var(--text);
}

body.body--dark {
  .chronicle-description,
  .stat-label {
    color: #e2e8f0;
  }
}

.stats-section {
  background: rgba(31, 41, 55, 0.02);
  padding: 16px 8px;
}

body.body--dark .stats-section {
  background: rgba(255, 255, 255, 0.04);
}

.stat-item {
  padding: 4px 8px;
}

.stat-label {
  display: inline-flex;
  align-items: center;
  margin-top: 2px;
}

.chronicles-list {
  border-radius: 12px;
}

.chronicle-item {
  transition: background-color 0.2s ease;
  
  &:active {
    background-color: rgba(249, 115, 22, 0.1);
  }
}

.create-dialog {
  border-radius: 12px;
  overflow: hidden;
}

.home-primary-btn {
  min-width: 180px;
}

.cloud-card {
  border-radius: 12px;
  background: linear-gradient(135deg, rgba(59, 130, 246, 0.05) 0%, rgba(59, 130, 246, 0.02) 100%);
  border: 1px solid rgba(59, 130, 246, 0.1);
}

.cloud-header {
  border-bottom: 1px solid rgba(0, 0, 0, 0.05);
}

// Square footprint so the icon-only upload sits visually balanced next to the
// flexible "Voir le cloud" CTA (avoids a tiny lopsided button on the right).
.cloud-upload-btn {
  min-width: 56px;
  width: 56px;
}
</style>
