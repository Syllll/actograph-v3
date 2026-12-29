<template>
  <q-dialog ref="dialogRef" class="actograph-dialog" @hide="onDialogHide">
    <DDialogCard
      :title="$t('preferences.title')"
      size="sm"
      :cancelLabel="$t('preferences.close')"
      @cancel="onCancelClick"
    >
      <div class="prefs">
        <div class="prefs__row">
          <span>{{ $t('preferences.language') }}</span>
          <graph-segmented
            v-model="state.locale"
            small
            density="medium"
            :options="localeOptions"
            :aria-label="$t('preferences.language')"
            @update:model-value="methods.onLocaleChange"
          />
        </div>
        <label class="prefs__row">
          <span>{{ $t('preferences.darkMode') }}</span>
          <q-toggle
            v-model="state.darkMode"
            dense
            color="accent"
            :aria-label="$t('preferences.darkMode')"
            @update:model-value="methods.onThemeChange"
          />
        </label>
        <div v-if="isWeb" class="prefs__row">
          <span>{{ $t('observationTabs.openIn') }}</span>
          <graph-segmented
            v-model="state.panelTarget"
            small
            density="medium"
            :options="panelOptions"
            :aria-label="$t('observationTabs.openIn')"
            @update:model-value="methods.savePanelTarget"
          />
        </div>
        <button
          v-if="showLicense"
          type="button"
          class="prefs__row prefs__row--link"
          data-testid="preferences-license"
          @click="methods.leaveFor('change-license')"
        >
          <span>{{ $t('drawer.changeLicense') }}</span>
          <q-icon name="mdi-chevron-right" size="20px" />
        </button>
        <McpPreferencesSection :initially-open="mcpOpen" />
        <q-expansion-item v-if="isWeb" :label="$t('web.privacy')" data-testid="preferences-data">
          <div class="prefs__detail">
            <p>{{ $t('web.export') }}</p>
            <router-link
              :to="{ name: 'web_privacy' }" target="_blank" rel="noopener"
              class="text-text-link" data-testid="preferences-privacy"
            >{{ $t('preferences.privacyPage') }}</router-link>
            <q-btn
              flat dense no-caps color="negative" class="self-start" :loading="state.deleting"
              :label="`${$t('web.delete')}…`" data-testid="preferences-delete" @click="methods.confirmDelete"
            />
          </div>
        </q-expansion-item>
        <q-btn
          v-if="showDevLogout" flat no-caps icon="logout"
          :label="$t('layout.closeDevSession')" @click="methods.leaveFor('logout')"
        />
      </div>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent, reactive, onMounted } from 'vue';
import { useDialogPluginComponent, useQuasar } from 'quasar';
import { useRouter } from 'vue-router';
import { useAuth } from '@lib-improba/composables/use-auth';
import { UserService } from '@services/users/user.service';
import { isDesktop, isDesktopTest, isWeb } from 'src/platform/runtime';
import { useI18n } from 'vue-i18n';
import { DDialogCard } from '@lib-improba/components';
import GraphSegmented from 'src/components/graph-tools/GraphSegmented.vue';
import McpPreferencesSection from './mcp/McpPreferencesSection.vue';
import type { PreferencesNext } from './preferences-next';
import {
  loadPreferences,
  savePreferences,
} from '@utils/preferences.utils';

export default defineComponent({
  name: 'PreferencesDialog',
  components: { DDialogCard, GraphSegmented, McpPreferencesSection },
  props: {
    /** Ouvre la section des assistants IA, au retour d'une reconnexion. */
    mcpOpen: { type: Boolean, default: false },
  },
  emits: [...useDialogPluginComponent.emits],
  setup() {
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    const i18n = useI18n();
    const $q = useQuasar();
    const auth = useAuth(useRouter());

    const state = reactive({
      locale: 'fr' as string,
      darkMode: false,
      panelTarget: 'tab' as 'tab' | 'window',
      deleting: false,
    });

    const localeOptions = [
      { id: 'fr', icon: '', label: 'Français', testid: 'preferences-fr' },
      { id: 'en-US', icon: '', label: 'English', testid: 'preferences-en' },
    ];
    const panelOptions = computed(() => [
      { id: 'tab', icon: '', label: i18n.t('observationTabs.tab'), testid: 'preferences-tab' },
      { id: 'window', icon: '', label: i18n.t('observationTabs.window'), testid: 'preferences-window' },
    ]);

    onMounted(() => {
      try {
        const prefs = loadPreferences();
        state.locale = prefs.locale;
        state.darkMode = prefs.darkMode;
        state.panelTarget = prefs.panelTarget;
      } catch (e) {
        console.error('Erreur chargement préférences:', e);
      }
    });

    const methods = {
      leaveFor(next: PreferencesNext) {
        onDialogOK(next);
      },
      savePanelTarget() {
        savePreferences({ ...loadPreferences(), panelTarget: state.panelTarget });
      },
      confirmDelete() {
        const word = i18n.t('web.keyword');
        $q.dialog({
          title: i18n.t('web.delete'),
          message: i18n.t('web.confirm', { word }),
          prompt: { model: '', label: word, isValid: (value: string) => value === word },
          cancel: { label: i18n.t('dialogs.cancel'), noCaps: true, flat: true },
          ok: { label: i18n.t('web.delete'), color: 'negative', noCaps: true },
        }).onOk(async (value: string) => {
          if (value !== word || state.deleting) return;
          state.deleting = true;
          try {
            await UserService.deleteCurrentUser();
            for (const key of [
              'actograph_preferences', 'actograph.graph-export-preferences.v1',
              'actograph.observation.uiScale', 'actograph.miniGraph.rect.v1',
            ]) localStorage.removeItem(key);
            await auth.methods.logout(false);
          } catch {
            $q.notify({ type: 'negative', message: i18n.t('web.deleteFailed') });
            state.deleting = false;
          }
        });
      },
      onLocaleChange: (value: string) => {
        try {
          i18n.locale.value = value;
          savePreferences({ locale: value, darkMode: state.darkMode });
        } catch (e) {
          console.error('Erreur sauvegarde préférences:', e);
          $q.notify({ type: 'negative', message: i18n.t('preferences.saveFailed') });
        }
      },
      onThemeChange: (value: boolean) => {
        try {
          $q.dark.set(value);
          savePreferences({ locale: state.locale, darkMode: value });
        } catch (e) {
          console.error('Erreur sauvegarde préférences:', e);
          $q.notify({ type: 'negative', message: i18n.t('preferences.saveFailed') });
        }
      },
    };

    return {
      dialogRef,
      isWeb,
      showLicense: isDesktop && !isDesktopTest,
      // Les utilisateurs du bureau sont reconnectés d'office au démarrage.
      showDevLogout: isDesktop && process.env.DEV,
      onDialogHide,
      onCancelClick: onDialogCancel,
      state,
      localeOptions,
      panelOptions,
      methods,
    };
  },
});
</script>

<style lang="scss">
/* Une ligne par réglage, y compris celles de la section des assistants : styles non limités au composant. */
.prefs {
  > * + * {
    border-top: 1px solid var(--line);
  }

  .q-expansion-item > .q-expansion-item__container > .q-item {
    min-height: 52px;
    padding: 6px 0;
  }
}

.prefs__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 52px;
  padding: 6px 0;
}

.prefs__row--link {
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid var(--accent-text);
  }
}

.prefs__detail {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 2px 0 12px;
  font-size: 0.875rem;

  p {
    margin: 0;
    color: var(--text-muted);
  }
}
</style>
