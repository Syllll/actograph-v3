<template>
  <div class="atelier-display graph-bar row items-center no-wrap" data-test="atelier-display">
    <q-resize-observer @resize="onResize" />
    <graph-tools-bar :density="density" />
    <q-space />
    <q-btn
      v-if="density !== 'small'"
      flat
      dense
      no-caps
      no-wrap
      class="graph-bar-btn"
      icon="mdi-palette-outline"
      :label="t('atelierUi.palette')"
      :disable="disabled"
      data-test="atelier-palette"
      @click="palette.openPaletteDialog()"
    />
    <graph-display-menu :density="density">
      <template #start>
        <h3>{{ t('graphTools.display.friezes') }}</h3>
        <q-list class="graph-display-menu__list">
          <q-item>
            <q-item-section>{{ t('atelierUi.height') }}</q-item-section>
            <q-item-section side>
              <q-btn-toggle
                :model-value="settings.axisOptions.graphFriezeHeight"
                :options="heightOptions"
                dense
                no-caps
                unelevated
                toggle-color="accent"
                class="atelier-display__height"
                role="group"
                :aria-label="t('atelierUi.height')"
                :disable="disabled"
                data-test="atelier-height"
                @update:model-value="(value: number) => settings.methods.setFriezeHeight(value)"
              />
            </q-item-section>
          </q-item>
          <q-item tag="label" clickable :disable="disabled">
            <q-item-section>{{ t('atelierUi.labels') }}</q-item-section>
            <q-item-section side>
              <q-toggle
                :model-value="settings.axisOptions.graphFriezeLabels !== 'off'"
                dense
                color="accent"
                :aria-label="t('atelierUi.labels')"
                :disable="disabled"
                data-test="atelier-labels"
                @update:model-value="(on: boolean) => settings.methods.setFriezeLabels(on ? 'auto' : 'off')"
              />
            </q-item-section>
          </q-item>
          <q-item
            v-if="density === 'small'"
            v-close-popup
            clickable
            :disable="disabled"
            data-test="atelier-palette"
            @click="palette.openPaletteDialog()"
          >
            <q-item-section>{{ t('atelierUi.palette') }}</q-item-section>
            <q-item-section side><q-icon name="mdi-palette-outline" size="20px" /></q-item-section>
          </q-item>
        </q-list>
        <q-separator class="q-my-sm" />
        <full-interface-button
          no-wrap
          target="user_analyse"
          :label="t('atelierUi.allSettings')"
          icon="mdi-tune-variant"
          no-tooltip
          dense
          class="full-width"
          data-test="atelier-all-settings"
        />
      </template>
    </graph-display-menu>
    <q-btn
      flat
      dense
      no-caps
      no-wrap
      class="graph-bar-btn"
      icon="mdi-download"
      :label="density === 'small' ? undefined : t('atelierUi.exportImage')"
      :aria-label="t('atelierUi.exportImage')"
      :disable="settings.graphControlsDisabled.value"
      data-test="atelier-export"
      @click="exportImage"
    >
      <q-tooltip v-if="density === 'small'">{{ t('atelierUi.exportImage') }}</q-tooltip>
    </q-btn>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { GraphSettings } from 'src/pages/userspace/analyse/_components/graph/use-graph-settings';
import { useGraphPalette } from 'src/composables/use-graph-palette';
import { useBarDensity } from 'src/composables/graph-tools/use-bar-density';
import GraphDisplayMenu from 'src/components/graph-tools/GraphDisplayMenu.vue';
import GraphToolsBar from 'src/components/graph-tools/GraphToolsBar.vue';
import FullInterfaceButton from 'src/components/chronicle-interface/FullInterfaceButton.vue';

/** Hauteurs des bandeaux proposées (px écran) : petit, moyen, grand. */
const FRIEZE_HEIGHTS = [18, 26, 40] as const;

/**
 * Même barre que la page Graphe : outils et historique, puis couleurs,
 * « Affichage » (hauteur, étiquettes, tous les réglages) et export de l'image.
 * Chaque action appelle les réglages du graphe (`useGraphSettings`) ou les
 * couleurs (`useGraphPalette`).
 */
export default defineComponent({
  name: 'AtelierDisplayBar',
  components: { FullInterfaceButton, GraphDisplayMenu, GraphToolsBar },
  props: {
    settings: { type: Object as PropType<GraphSettings>, required: true },
    readOnly: { type: Boolean, default: false },
  },
  setup(props) {
    const { t } = useI18n();
    const palette = useGraphPalette();
    const heightOptions = computed(() => FRIEZE_HEIGHTS.map((value, index) => ({
      label: t(['atelierUi.heightSmall', 'atelierUi.heightMedium', 'atelierUi.heightLarge'][index]),
      value,
    })));
    const disabled = computed(() => props.readOnly || props.settings.graphControlsDisabled.value);

    /** Image PNG du graphe, plage visible, par l'export existant. */
    const exportImage = () => {
      Object.assign(props.settings.exportSelection, { content: 'graph', format: 'png', timeRange: 'visible' });
      void props.settings.methods.runExport();
    };

    return { t, ...useBarDensity(940, 820), palette, heightOptions, disabled, exportImage };
  },
});
</script>

<style scoped lang="scss">
.atelier-display__height {
  gap: 2px;
  padding: 3px;
  border-radius: 9px;
  background: var(--tint);

  :deep(.q-btn) {
    padding: 0 8px;
    border-radius: 6px;
  }
}
</style>
