<template>
  <q-dialog ref="dialogRef" class="actograph-dialog" @hide="onDialogHide">
    <DDialogCard
      :title="$t('preferences.title')"
      size="sm"
      :cancelLabel="$t('preferences.close')"
      @cancel="onCancelClick"
    >
      <div class="column q-gutter-md">
        <div class="column q-gutter-sm">
          <div class="text-subtitle2 text-weight-medium">{{ $t('preferences.language') }}</div>
          <q-btn-toggle
            v-model="state.locale"
            :options="localeOptions"
            spread
            no-caps
            toggle-color="accent"
            toggle-text-color="white"
            :color="$q.dark.isActive ? 'grey-8' : 'grey-3'"
            :text-color="$q.dark.isActive ? 'white' : 'grey-8'"
            @update:model-value="methods.onLocaleChange"
          />
        </div>

        <q-separator />

        <div class="column q-gutter-sm">
          <div class="text-subtitle2 text-weight-medium">{{ $t('preferences.theme') }}</div>
          <q-toggle
            v-model="state.darkMode"
            :label="$t('preferences.darkMode')"
            color="accent"
            @update:model-value="methods.onThemeChange"
          />
        </div>
        <template v-if="isWeb">
          <q-separator />
          <div class="column q-gutter-sm">
            <div class="text-subtitle2">{{ $t('observationTabs.openIn') }}</div>
            <q-btn-toggle
              v-model="state.panelTarget" no-caps spread toggle-color="accent-strong"
              :options="[
                { label: $t('observationTabs.tab'), value: 'tab' },
                { label: $t('observationTabs.window'), value: 'window' },
              ]"
              @update:model-value="methods.savePanelTarget"
            />
          </div>
          <q-separator />
          <div class="column q-gutter-sm">
            <div class="text-subtitle2">{{ $t('web.privacy') }}</div>
            <p class="text-body2 q-mb-none">{{ $t('web.export') }}</p>
            <router-link
              :to="{ name: 'web_privacy' }" target="_blank" rel="noopener"
              class="self-start q-mt-sm text-text-link" data-testid="preferences-privacy"
            >{{ $t('preferences.privacyPage') }}</router-link>
            <q-btn
              outline no-caps color="negative" icon="delete_forever" :loading="state.deleting"
              :label="$t('web.delete')" @click="methods.confirmDelete"
            />
          </div>
        </template>
        <template v-if="showLicense || showDevLogout">
          <q-separator />
          <div class="column q-gutter-sm">
            <div class="text-subtitle2 text-weight-medium">{{ $t('preferences.license') }}</div>
            <q-btn
              v-if="showLicense" outline no-caps class="self-start"
              icon="mdi-card-account-details-outline" :label="$t('drawer.changeLicense')"
              data-testid="preferences-license" @click="methods.leaveFor('change-license')"
            />
            <q-btn
              v-if="showDevLogout" outline no-caps class="self-start"
              icon="logout" :label="$t('layout.closeDevSession')"
              @click="methods.leaveFor('logout')"
            />
          </div>
        </template>
        <McpPreferencesSection :initially-open="mcpOpen" />
      </div>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent, reactive, onMounted } from 'vue';
import { useDialogPluginComponent, useQuasar } from 'quasar';
import { useRouter } from 'vue-router';
import { useAuth } from '@lib-improba/composables/use-auth';
import { UserService } from '@services/users/user.service';
import { isDesktop, isDesktopTest, isWeb } from 'src/platform/runtime';
import { useI18n } from 'vue-i18n';
import { DDialogCard } from '@lib-improba/components';
import McpPreferencesSection from './mcp/McpPreferencesSection.vue';
import type { PreferencesNext } from './preferences-next';
import {
  loadPreferences,
  savePreferences,
} from '@utils/preferences.utils';

export default defineComponent({
  name: 'PreferencesDialog',
  components: { DDialogCard, McpPreferencesSection },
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
      { label: 'FR', value: 'fr' },
      { label: 'EN', value: 'en-US' },
    ];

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
      methods,
    };
  },
});
</script>
