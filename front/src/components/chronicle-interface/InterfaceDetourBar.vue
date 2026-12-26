<template>
  <nav v-if="detour" class="interface-detour" :aria-label="$t('atelierUi.fullInterface')" data-test="interface-bar">
    <q-btn
      flat
      dense
      no-caps
      no-wrap
      icon="mdi-arrow-left"
      class="interface-detour__back"
      :aria-label="detour.back.backLabel ?? detour.back.label"
      data-test="interface-bar-back"
      @click="navigateTo(detour.back)"
    >
      <span class="interface-detour__long">{{ detour.back.backLabel ?? detour.back.label }}</span>
      <span class="interface-detour__short">{{ detour.back.label }}</span>
    </q-btn>
    <span class="interface-detour__title" aria-hidden="true">{{ $t('atelierUi.fullInterface') }}</span>
    <div class="interface-detour__pages">
      <q-btn
        v-for="step in detour.steps"
        :key="step.key"
        flat
        dense
        no-caps
        no-wrap
        :icon="step.icon"
        :label="step.label"
        :disable="step.disabled"
        :class="{ 'interface-detour__page--active': step.isActive() }"
        :aria-current="step.isActive() ? 'page' : undefined"
        :data-test="`interface-bar-${step.key}`"
        @click="navigateTo(step)"
      >
        <q-tooltip v-if="step.tooltip">{{ step.tooltip }}</q-tooltip>
      </q-btn>
    </div>
  </nav>
</template>

<script lang="ts">
/**
 * Sous le bandeau d'une page ouverte hors du menu de la chronique (les pages
 * complètes d'un Parcours) : revenir à l'interface de la chronique, et passer
 * d'une de ces pages à l'autre. Rien si la page est au menu. Tout vient de la
 * navigation : ni type ni interface ici.
 */
import { defineComponent } from 'vue';
import { useChronicleNavigation } from 'src/composables/use-chronicle-navigation';

export default defineComponent({
  name: 'InterfaceDetourBar',
  setup() {
    const { detour, navigateTo } = useChronicleNavigation();
    return { detour, navigateTo };
  },
});
</script>

<style lang="scss" scoped>
// Dans le bandeau : la largeur mesurée est celle de `chronicle-header-bar`.
.interface-detour {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 2px 12px 2px 8px;
  background: var(--tint);
  border-top: 1px solid var(--line);

  :deep(.q-btn) {
    min-height: 34px;
    padding: 0 10px;
    border-radius: 8px;
    font-weight: 500;
    color: var(--text-strong);

    .q-icon {
      font-size: 18px;
    }

    .on-left {
      margin-right: 6px;
    }
  }

  :deep(.interface-detour__back) {
    font-weight: 600;
    color: var(--accent-text);
  }
}

.interface-detour__long,
.interface-detour__short {
  margin-left: 6px;
}

.interface-detour__short {
  display: none;
}

.interface-detour__title {
  margin-left: 4px;
  padding-left: 16px;
  border-left: 1px solid var(--line);
  color: var(--text-strong);
  font-size: 0.8125rem;
  white-space: nowrap;
}

.interface-detour__pages {
  display: flex;
  gap: 2px;
  min-width: 0;

  :deep(.interface-detour__page--active) {
    font-weight: 700;
    background: var(--surface);
    box-shadow: inset 0 -2px 0 var(--accent);
  }
}

@container (max-width: 640px) {
  .interface-detour {
    gap: 4px;
    padding: 2px 4px;

    :deep(.q-btn) {
      min-height: 40px;
      padding: 0 8px;
    }
  }

  .interface-detour__title,
  .interface-detour__long,
  .interface-detour__pages :deep(.q-icon) {
    display: none;
  }

  .interface-detour__short {
    display: inline;
  }

  .interface-detour__pages {
    flex: 1;
    justify-content: space-around;
  }
}

@container (max-width: 350px) {
  .interface-detour {
    gap: 0;

    :deep(.q-btn) {
      padding: 0 4px;
      font-size: 0.8125rem;
    }
  }
}

// Téléphone couché : la hauteur manque.
@media (max-height: 480px) {
  .interface-detour {
    min-height: 32px;
    padding-block: 0;

    :deep(.q-btn) {
      min-height: 32px;
    }
  }
}
</style>
