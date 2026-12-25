<template>
  <q-btn
    flat
    dense
    no-caps
    no-wrap
    class="graph-bar-btn"
    icon="mdi-tune"
    :label="density === 'small' ? undefined : t('graphTools.display.button')"
    :aria-label="t('graphTools.display.button')"
    data-testid="graph-display-menu"
  >
    <q-tooltip v-if="!state.open">{{ t('graphTools.display.hint') }}</q-tooltip>
    <q-menu v-model="state.open" anchor="bottom right" self="top right" :offset="[0, 8]" max-height="80vh" max-width="96vw">
      <div class="graph-display-menu" :class="{ 'graph-display-menu--wide': wide }">
        <section>
          <h3>{{ t('graphTools.display.onGraph') }}</h3>
          <q-list class="graph-display-menu__list">
            <q-item tag="label" clickable>
              <q-item-section>{{ t('graphTools.annotations') }}</q-item-section>
              <q-item-section side>
                <q-toggle
                  :model-value="annotationsVisible"
                  dense
                  color="accent"
                  :aria-label="t('graphTools.annotations')"
                  data-testid="graph-annotations-toggle"
                  @update:model-value="setAnnotationsVisible"
                />
              </q-item-section>
            </q-item>
          </q-list>
          <slot name="start" />
          <template v-if="original.hasOriginal.value">
            <h3>{{ t('graphTools.original.menu') }}</h3>
            <q-list class="graph-display-menu__list"><original-readings-items /></q-list>
          </template>
        </section>
        <section v-if="$slots.end"><slot name="end" /></section>
      </div>
    </q-menu>
  </q-btn>
</template>

<script lang="ts">
import { defineComponent, reactive, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { GraphBarDensity } from 'src/composables/graph-tools/use-bar-density';
import { useGraphAnnotations } from 'src/composables/graph-tools/use-graph-annotations';
import { useOriginalReadings } from 'src/composables/graph-tools/use-original-readings';
import OriginalReadingsItems from './OriginalReadingsItems.vue';

/**
 * Bouton « Affichage » : tout ce qui change l'aspect du graphe sans toucher
 * aux relevés. Le début est commun ; chaque écran ajoute ses réglages (`start`, `end`).
 */
export default defineComponent({
  name: 'GraphDisplayMenu',
  components: { OriginalReadingsItems },
  props: {
    density: { type: String as PropType<GraphBarDensity>, default: 'large' },
    /** Deux colonnes quand la fenêtre le permet. */
    wide: { type: Boolean, default: false },
  },
  setup() {
    const { t } = useI18n();
    const annotations = useGraphAnnotations();
    const original = useOriginalReadings();
    const state = reactive({ open: false });
    return {
      t,
      state,
      original,
      annotationsVisible: annotations.visible,
      setAnnotationsVisible: (visible: boolean) => { void annotations.setVisible(visible); },
    };
  },
});
</script>

<style lang="scss">
/* Contenu téléporté et emplacements : styles non limités au composant. */
.graph-display-menu {
  display: grid;
  gap: 4px 28px;
  width: min(300px, 92vw);
  padding: 16px;

  h3 {
    margin: 0 0 8px;
    font-size: 13px;
    font-weight: 600;
    line-height: 1.4;
    letter-spacing: 0;
    color: var(--text-muted);
  }

  section > * + h3 {
    margin-top: 18px;
  }

  .q-field + .q-field {
    margin-top: 10px;
  }
}

@media (min-width: 700px) {
  .graph-display-menu--wide {
    grid-template-columns: 1fr 1fr;
    width: 620px;
  }
}

.graph-display-menu__list {
  margin: 0 -8px;

  .q-item {
    min-height: 38px;
    padding: 4px 8px;
    border-radius: 6px;
  }
}

.graph-display-menu__value {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;

  span:last-child {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  & + .q-slider {
    margin-bottom: 6px;
  }
}

/* Boutons de la barre du graphe : une seule taille, un seul dessin. */
.q-btn.graph-bar-btn {
  flex-shrink: 0;
  min-width: 36px;
  min-height: 36px;
  padding: 0 8px;
  border-radius: 8px;
  font-weight: 500;
  color: var(--text-strong);

  .q-icon {
    font-size: 20px;
  }

  .on-left {
    margin-right: 6px;
  }

  .on-right {
    margin-left: 2px;
  }

  @media (max-width: 359px) {
    padding: 0 4px;
    min-width: 32px;
  }

  @media (pointer: coarse) and (min-width: 360px) {
    min-width: 40px;
    min-height: 40px;
  }
}

.graph-tool-strip .q-btn.graph-bar-btn {
  min-height: 32px;
  font-size: 13px;
}

.q-separator--vertical.graph-bar-separator {
  align-self: center;
  height: 22px;
  margin: 0 8px;
  background: var(--line);
}
</style>
