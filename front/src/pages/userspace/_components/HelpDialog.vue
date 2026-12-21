<template>
  <q-dialog ref="dialogRef" class="actograph-dialog" @hide="onDialogHide">
    <DDialogCard
      :title="$t('help.title')"
      size="md"
      :cancelLabel="$t('help.close')"
      @cancel="onCancelClick"
    >
      <q-tabs
        v-model="state.tab"
        dense
        class="text-neutral-high"
        active-color="primary"
        indicator-color="primary"
        align="justify"
      >
        <q-tab name="guide" :label="$t('help.tabGuide')" />
        <q-tab name="links" :label="$t('help.tabLinks')" />
        <q-tab name="about" :label="$t('help.tabAbout')" />
      </q-tabs>
      <q-separator />
      <q-tab-panels v-model="state.tab" animated>
        <q-tab-panel name="guide">
          <div class="column q-gutter-md q-pa-sm">
            <div
              v-for="(step, i) in steps"
              :key="i"
              class="row items-start q-gutter-sm"
            >
              <q-avatar
                size="28px"
                color="primary"
                text-color="white"
                class="col-auto"
              >
                {{ i + 1 }}
              </q-avatar>
              <div class="col">
                <div class="text-weight-bold">{{ step.title }}</div>
                <div class="text-body2 text-neutral-high">{{ step.description }}</div>
              </div>
            </div>
          </div>
        </q-tab-panel>
        <q-tab-panel name="links">
          <div class="column q-gutter-sm q-pa-sm">
            <q-item
              v-for="(link, i) in usefulLinks"
              :key="i"
              clickable
              v-ripple
              @click="methods.openExternalLink(link.url)"
              class="help-link"
            >
              <q-item-section avatar>
                <q-icon :name="link.icon" color="primary" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ link.label }}</q-item-label>
              </q-item-section>
              <q-item-section side>
                <q-icon name="open_in_new" size="xs" color="primary" />
              </q-item-section>
            </q-item>
          </div>
        </q-tab-panel>
        <q-tab-panel name="about">
          <div class="column q-gutter-md q-pa-sm">
            <div class="text-body1">{{ appVersion }}</div>
            <code v-if="buildSha" class="text-caption">{{ buildSha }}</code>
            <q-btn
              v-if="testUpdates"
              no-caps outline color="primary" icon="system_update_alt"
              :label="$t('help.importTestReader')"
              :loading="state.importing"
              @click="methods.importReader"
            />
            <q-separator />
            <div class="text-subtitle2 text-weight-medium">{{ $t('help.shortcuts') }}</div>
            <div class="text-caption text-neutral-high">{{ $t('help.shortcutsEmpty') }}</div>
            <q-separator />
            <div class="text-caption text-neutral-high">{{ $t('help.credits') }}</div>
          </div>
        </q-tab-panel>
      </q-tab-panels>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent, reactive, computed } from 'vue';
import { useDialogPluginComponent, useQuasar } from 'quasar';
import { isWeb } from 'src/platform/runtime';
import { siteUrl } from 'src/platform/site';
import { useI18n } from 'vue-i18n';
import { DDialogCard } from '@lib-improba/components';
import { isDesktopTest } from 'src/platform/runtime';

export default defineComponent({
  name: 'HelpDialog',
  components: { DDialogCard },
  emits: [...useDialogPluginComponent.emits],
  setup() {
    const { dialogRef, onDialogHide, onDialogCancel } = useDialogPluginComponent();

    const $q = useQuasar();
    const state = reactive({
      importing: false,
      tab: 'guide' as 'guide' | 'links' | 'about',
    });

    const { t, locale } = useI18n();
    const steps = isWeb ? [
      { title: t('chronicle.newChronicle'), description: t('web.guideCreate') },
      { title: t('chronicle.ctaProtocol'), description: t('web.guideProtocol') },
      { title: t('chronicle.ctaObservation'), description: t('web.guideObserve') },
      { title: t('chronicle.ctaGraph'), description: t('web.guideAnalyse') },
    ] : [
      { title: 'Créer une chronique', description: "Depuis l'accueil, créez une nouvelle chronique (in situ ou vidéo)." },
      { title: 'Définir le protocole', description: "Ajoutez des catégories et observables dans l'onglet Protocole." },
      { title: 'Observer', description: "Lancez l'enregistrement et cliquez sur les boutons d'observables." },
      { title: 'Analyser', description: "Consultez le graphe d'activité et les statistiques." },
    ];

    const usefulLinks = isWeb ? [
      { label: t('web.download'), url: siteUrl('download', locale.value), icon: 'mdi-download' },
      { label: t('helpLinks.documentation'), url: siteUrl('resources', locale.value), icon: 'mdi-book-open-variant' },
      { label: t('helpLinks.contact'), url: siteUrl('contact', locale.value), icon: 'mdi-email-outline' },
    ].filter(link => link.url) : [
      { label: 'Didacticiel "Premiers pas"', url: 'https://www.actograph.io/web/fr/software/description', icon: 'mdi-book-open-variant' },
      { label: 'Documentation', url: 'https://www.actograph.io/web/fr/software/install', icon: 'mdi-file-document-outline' },
      { label: 'Tutoriels', url: 'https://www.actograph.io/web/fr/software/tutorial', icon: 'mdi-school-outline' },
      { label: 'FAQ', url: 'https://www.actograph.io/web/fr/faq', icon: 'mdi-help-circle-outline' },
      { label: 'Site ActoGraph.io', url: 'https://www.actograph.io', icon: 'mdi-web' },
      { label: 'Contact', url: 'https://www.actograph.io/web/fr/contact', icon: 'mdi-email-outline' },
    ];

    const appVersion = computed(
      () => isDesktopTest
        ? `${process.env.ACTOGRAPH_DESKTOP_PRODUCT_NAME} v${process.env.APP_VERSION}`
        : `ActoGraph V3 — v${process.env.APP_VERSION ?? '0.0.0'}`
    );

    const methods = {
      importReader: async () => {
        if (!isDesktopTest || !window.api) return;
        state.importing = true;
        try {
          if (await window.api.invoke('import-test-reader', undefined)) {
            $q.notify({ type: 'positive', message: t('help.testReaderAccepted') });
          }
        } catch {
          $q.notify({ type: 'negative', message: t('help.testReaderFailed') });
        } finally {
          state.importing = false;
        }
      },
      openExternalLink: (url: string) => {
        if (window.api && window.api.openExternal) {
          window.api.openExternal(url);
        } else {
          window.open(url, '_blank');
        }
      },
    };

    return {
      dialogRef,
      onDialogHide,
      onCancelClick: onDialogCancel,
      state,
      steps,
      usefulLinks,
      appVersion,
      testUpdates: isDesktopTest && process.env.ACTOGRAPH_TEST_UPDATES === '1',
      buildSha: isDesktopTest ? process.env.ACTOGRAPH_BUILD_SHA : '',
      methods,
    };
  },
});
</script>

<style lang="scss" scoped>
.help-link {
  border-radius: 0.25rem;
  padding: 0.5rem;
  min-height: auto;

  &:hover {
    background-color: var(--neutral-lower);
  }
}
</style>
