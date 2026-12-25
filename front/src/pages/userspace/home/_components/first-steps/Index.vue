<template>
  <div class="first-steps fit column">
    <component :is="compactWorkspace ? 'div' : QScrollArea" class="col">
      <div class="column">
        <!-- Section : Exemples intégrés -->
        <div class="help-section q-pa-md q-mb-md">
          <div class="text-subtitle2 text-weight-bold text-primary">
            {{ $t('helpLinks.examplesSection') }}
          </div>
          <div class="text-caption text-neutral-high q-mb-md">
            {{ $t('helpLinks.examplesHint') }}
          </div>
          <div class="column q-gutter-sm">
            <q-item
              clickable
              v-ripple
              @click="$emit('load-named-example', 'faire-le-cafe')"
              class="help-link"
            >
              <q-item-section avatar>
                <q-icon name="mdi-coffee" color="primary" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ $t('helpLinks.exampleFaireLeCafe') }}</q-item-label>
              </q-item-section>
            </q-item>
            <q-item
              clickable
              v-ripple
              data-testid="example-parcours"
              @click="$emit('load-named-example', 'parcours')"
              class="help-link"
            >
              <q-item-section avatar>
                <q-icon name="mdi-timeline-text-outline" color="primary" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ $t('helpLinks.exampleParcours') }}</q-item-label>
                <q-item-label caption>{{ $t('helpLinks.exampleParcoursCaption') }}</q-item-label>
              </q-item-section>
            </q-item>
          </div>
        </div>

        <!-- Section : Documentation et aide -->
        <div v-if="!isWeb || siteUrl('', locale)" class="help-section q-pa-md q-mb-md">
          <div class="text-subtitle2 text-weight-bold text-primary q-mb-md">
            {{ $t('helpLinks.docSection') }}
          </div>
          <div class="column q-gutter-sm">
            <q-item
              v-if="!isWeb || siteUrl('features', locale)"
              clickable
              v-ripple
              @click="methods.openExternalLink(isWeb ? siteUrl('features', locale) : 'https://www.actograph.io/fr/features')"
              class="help-link"
            >
              <q-item-section avatar>
                <q-icon name="mdi-book-open-variant" color="primary" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ $t('helpLinks.tutorialFirstSteps') }}</q-item-label>
              </q-item-section>
              <q-item-section side>
                <q-icon name="open_in_new" size="xs" color="primary" />
              </q-item-section>
            </q-item>

            <q-item
              v-if="!isWeb || siteUrl('resources', locale)"
              clickable
              v-ripple
              @click="methods.openExternalLink(isWeb ? siteUrl('resources', locale) + '#tutorials' : 'https://www.actograph.io/fr/resources#tutorials')"
              class="help-link"
            >
              <q-item-section avatar>
                <q-icon name="mdi-school-outline" color="primary" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ $t('helpLinks.tutorials') }}</q-item-label>
              </q-item-section>
              <q-item-section side>
                <q-icon name="open_in_new" size="xs" color="primary" />
              </q-item-section>
            </q-item>

            <q-item
              v-if="!isWeb || siteUrl('resources', locale)"
              clickable
              v-ripple
              @click="methods.openExternalLink(isWeb ? siteUrl('resources', locale) + '#faq' : 'https://www.actograph.io/fr/resources#faq')"
              class="help-link"
            >
              <q-item-section avatar>
                <q-icon name="mdi-help-circle-outline" color="primary" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ $t('helpLinks.faq') }}</q-item-label>
              </q-item-section>
              <q-item-section side>
                <q-icon name="open_in_new" size="xs" color="primary" />
              </q-item-section>
            </q-item>
          </div>
        </div>

        <!-- Section : Liens externes -->
        <div v-if="!isWeb || siteUrl('', locale)" class="help-section q-pa-md q-mb-md">
          <div class="text-subtitle2 text-weight-bold text-primary q-mb-md">
            {{ $t('helpLinks.learnMore') }}
          </div>
          <div class="column q-gutter-sm">
            <q-item
              v-if="isWeb && siteUrl('download', locale)" clickable v-ripple class="help-link"
              @click="methods.openExternalLink(siteUrl('download', locale))"
            >
              <q-item-section avatar><q-icon name="mdi-download" color="primary" /></q-item-section>
              <q-item-section>{{ $t('web.download') }}</q-item-section>
            </q-item>
            <q-item
              v-if="!isWeb || siteUrl('', locale)"
              clickable
              v-ripple
              @click="methods.openExternalLink(isWeb ? siteUrl('', locale) : 'https://www.actograph.io')"
              class="help-link"
            >
              <q-item-section avatar>
                <q-icon name="mdi-web" color="primary" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ $t('helpLinks.actographSite') }}</q-item-label>
              </q-item-section>
              <q-item-section side>
                <q-icon name="open_in_new" size="xs" color="primary" />
              </q-item-section>
            </q-item>
          </div>
        </div>

        <!-- Section : Informations légales -->
        <div v-if="!isWeb || siteUrl('', locale)" class="help-section q-pa-md">
          <div class="text-subtitle2 text-weight-bold text-primary q-mb-md">
            {{ isWeb ? $t('helpLinks.infoSection') : 'Informations' }}
          </div>
          <div class="column q-gutter-sm">
            <q-item
              v-if="!isWeb || siteUrl('contact', locale)"
              clickable
              v-ripple
              @click="methods.openExternalLink(isWeb ? siteUrl('contact', locale) : 'https://www.actograph.io/web/fr/contact')"
              class="help-link"
            >
              <q-item-section avatar>
                <q-icon name="mdi-email-outline" size="sm" color="primary" />
              </q-item-section>
              <q-item-section>
                <q-item-label class="text-body2">{{ $t('helpLinks.contact') }}</q-item-label>
              </q-item-section>
              <q-item-section side>
                <q-icon name="open_in_new" size="xs" color="primary" />
              </q-item-section>
            </q-item>
          </div>
        </div>
      </div>
    </component>
    <SoftwareVersion class="col-auto" />
  </div>
</template>

<script lang="ts">
import { compactWorkspace } from 'src/composables/use-drawer';
import { QScrollArea } from 'quasar';
import { isWeb } from 'src/platform/runtime';
import { siteUrl } from 'src/platform/site';
import { useI18n } from 'vue-i18n';
import { defineComponent } from 'vue';
import SoftwareVersion from '@components/changelog/SoftwareVersion.vue';

export default defineComponent({
  name: 'FirstSteps',
  components: { SoftwareVersion },
  emits: ['load-named-example'],
  setup() {
    const { locale } = useI18n();
    const methods = {
      openExternalLink: (url: string) => {
        // Check if we're in Electron environment
        if (window.api && window.api.openExternal) {
          window.api.openExternal(url);
        } else {
          // Fallback for web environment
          window.open(url, '_blank');
        }
      },
    };

    return {
      compactWorkspace,
      QScrollArea,
      isWeb, siteUrl, locale, methods,
    };
  },
});
</script>

<style lang="scss" scoped>
.first-steps {
  .help-section {
    background-color: var(--tint);
    border-left: 3px solid var(--text-strong);
    border-radius: 0.5rem;
  }

  .help-link {
    border-radius: 0.25rem;
    padding: 0.5rem;
    min-height: auto;
    
    &:hover {
      background-color: color-mix(in srgb, var(--control) 16%, transparent);
    }
  }
}
</style>
