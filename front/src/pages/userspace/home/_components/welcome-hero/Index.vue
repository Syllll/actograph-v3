<template>
  <div class="welcome-hero column items-center" :class="{ 'web-welcome': isWeb }">
    <div class="text-center q-mb-lg">
      <h1 class="text-h4 text-weight-bold text-primary q-mt-none q-mb-xs">
        {{ $t('chronicle.welcomeTitle') }}
      </h1>
      <div class="text-body1 text-grey-7">
        {{ $t('chronicle.welcomeTagline') }}
      </div>
    </div>

    <div class="action-cards q-mb-md" :class="{ pair: !cloudEnabled, trio: true }">
      <button
        type="button"
        class="action-card cursor-pointer"
        v-ripple
        @click="$emit('create')"
      >
        <q-icon name="mdi-plus-circle-outline" size="40px" color="accent" class="action-card__icon" />
        <span class="action-card__title text-subtitle1 text-weight-bold">
          {{ $t('chronicle.newChronicle') }}
        </span>
        <span class="action-card__caption text-caption text-neutral-high">
          {{ $t('chronicle.newChronicleBlank') }}
        </span>
      </button>

      <button type="button" class="action-card cursor-pointer" v-ripple @click="editor = {mode:'create'}">
        <q-icon name="mdi-folder-plus-outline" size="40px" color="accent" class="action-card__icon" />
        <span class="action-card__title text-subtitle1 text-weight-bold">{{ $t('projects.new') }}</span>
        <span class="action-card__caption text-caption text-neutral-high">{{ $t('projects.intro') }}</span>
      </button>

      <button
        type="button"
        class="action-card cursor-pointer"
        v-ripple
        @click="$emit('import')"
      >
        <q-icon name="mdi-file-import-outline" size="40px" color="accent" class="action-card__icon" />
        <span class="action-card__title text-subtitle1 text-weight-bold">
          {{ $t('chronicle.importShort') }}
        </span>
        <span class="action-card__caption text-caption text-neutral-high">
          {{ $t('projects.formats') }}
        </span>
      </button>

      <button
        type="button"
        v-if="cloudEnabled"
        class="action-card cursor-pointer"
        v-ripple
        @click="$emit('cloud')"
      >
        <q-icon
          :name="isCloudAuthenticated ? 'mdi-cloud-sync-outline' : 'mdi-cloud-upload-outline'"
          size="40px"
          :color="isCloudAuthenticated ? 'positive' : 'accent'"
          class="action-card__icon"
        />
        <span class="action-card__title text-subtitle1 text-weight-bold">
          {{ $t('chronicle.cloudCardTitle') }}
        </span>
        <span class="action-card__caption text-caption text-neutral-high">
          {{
            isCloudAuthenticated
              ? $t('chronicle.cloudSyncCaption')
              : $t('chronicle.cloudLoginCaption')
          }}
        </span>
      </button>
    </div>

    <q-btn
      flat
      no-caps
      color="primary"
      class="text-body2"
      @click="$emit('load-example')"
    >
      <q-icon name="mdi-play-circle-outline" size="xs" class="q-mr-xs" />
      {{ $t('chronicle.loadExample') }}
    </q-btn>
  </div>
</template>

<script lang="ts">
import {editor} from 'src/composables/use-projects';
import { cloudEnabled, isWeb } from 'src/platform/runtime';
import { defineComponent } from 'vue';

export default defineComponent({
  name: 'WelcomeHero',
  setup() { return { editor, cloudEnabled, isWeb }; },
  props: {
    isCloudAuthenticated: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['create', 'import', 'cloud', 'load-example'],
});
</script>

<style lang="scss" scoped>
.welcome-hero {
  padding: 2rem 1rem;
}

.action-cards {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: stretch;
  gap: 1rem;
  width: 100%;
  max-width: 56rem;

  @media (min-width: 601px) {
    &.pair {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      max-width: 30rem;
    }
  }

  @media (min-width: 601px) { &.pair.trio { grid-template-columns: repeat(3, minmax(0, 1fr)); max-width: 44rem; } }

  @media (max-width: 600px) {
    grid-template-columns: 1fr;
    max-width: 280px;
  }
}

.action-card {
  font: inherit;
  position: relative;
  overflow: hidden;
  display: grid;
  grid-template-rows: 40px 3.5rem 2.5rem;
  justify-items: center;
  align-items: start;
  row-gap: 0.5rem;
  text-align: center;
  min-width: 0;
  box-sizing: border-box;
  padding: 1.5rem 1rem;
  border-radius: 0.75rem;
  border: 1px solid var(--line);
  // Fond adapté au thème (clair/sombre) au lieu d'un blanc fixe, qui rendait
  // le texte illisible en thème sombre (retour bêta-test, "noir sur noir").
  background: var(--secondary);
  color: var(--text);
  transition: all 0.2s ease;

  &:focus-visible {
    outline: 3px solid var(--text-link);
    outline-offset: 3px;
  }

  &:hover {
    border-color: var(--accent);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
    transform: translateY(-2px);
  }
}

.action-card__icon {
  width: 40px;
  height: 40px;
}

// Fixed row heights: wrapped FR titles/captions stay on the same
// horizontal lines as the one-line cards (Importer / Cloud).
.action-card__title {
  width: 100%;
  margin: 0;
  line-height: 1.75rem;
}

.action-card__caption {
  width: 100%;
  margin: 0;
  line-height: 1.25rem;
}

@media (min-width: 1024px) {
  .web-welcome {
    padding: clamp(12px, 3vh, 32px) 16px 12px;

    h1 { font-size: 24px; line-height: 1.25; }
    .text-center { margin-bottom: 16px; }
    .action-cards { max-width: 36rem; margin-bottom: 8px; }
    .action-card {
      grid-template-rows: 40px auto auto;
      padding: 16px;
      row-gap: 4px;
    }
  }
}

@media (min-width: 1024px) and (max-height: 680px) {
  .web-welcome .action-card {
    grid-template-columns: 40px 1fr;
    grid-template-rows: auto auto;
    column-gap: 12px;
    padding: 12px;
    text-align: left;
  }
  .web-welcome .action-card__icon {
    grid-row: span 2;
    align-self: center;
  }
}
</style>
