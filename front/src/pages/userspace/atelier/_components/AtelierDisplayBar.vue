<template>
  <div class="atelier-display row items-center q-px-md q-py-xs" data-test="atelier-display">
    <graph-tools-bar />

    <div class="row items-center no-wrap q-gutter-x-xs">
      <span class="text-caption text-grey-7">{{ t('atelierUi.height') }}</span>
      <q-btn-toggle
        :model-value="settings.axisOptions.graphFriezeHeight"
        :options="heightOptions"
        dense
        no-caps
        unelevated
        toggle-color="accent"
        class="atelier-display__height"
        :disable="disabled"
        data-test="atelier-height"
        @update:model-value="(value: number) => settings.methods.setFriezeHeight(value)"
      />
    </div>

    <q-toggle
      :model-value="settings.axisOptions.graphFriezeLabels !== 'off'"
      dense
      color="accent"
      :label="t('atelierUi.labels')"
      :disable="disabled"
      data-test="atelier-labels"
      @update:model-value="(on: boolean) => settings.methods.setFriezeLabels(on ? 'auto' : 'off')"
    />

    <q-btn
      flat
      dense
      no-caps
      no-wrap
      icon="mdi-palette-outline"
      :label="t('atelierUi.palette')"
      :disable="disabled"
      data-test="atelier-palette"
      @click="palette.openPaletteDialog()"
    />

    <q-btn
      flat
      dense
      no-caps
      no-wrap
      icon="mdi-image-outline"
      :label="t('atelierUi.exportImage')"
      :disable="settings.graphControlsDisabled.value"
      data-test="atelier-export"
      @click="exportImage"
    />

    <q-space />
    <full-interface-button
      no-wrap
      target="user_analyse"
      :label="t('atelierUi.allSettings')"
      icon="mdi-tune-variant"
      no-tooltip
      data-test="atelier-all-settings"
    />
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { GraphSettings } from 'src/pages/userspace/analyse/_components/graph/use-graph-settings';
import { useGraphPalette } from 'src/composables/use-graph-palette';
import GraphToolsBar from 'src/components/graph-tools/GraphToolsBar.vue';
import FullInterfaceButton from 'src/components/chronicle-interface/FullInterfaceButton.vue';

/** Hauteurs des bandeaux proposées (px écran) : petit, moyen, grand. */
const FRIEZE_HEIGHTS = [18, 26, 40] as const;

/**
 * Outils du graphe (`GraphToolsBar`), puis affichage : hauteur des bandeaux, étiquettes, palette, export de
 * l'image et accès à tous les réglages. Chaque action appelle les réglages
 * du graphe (`useGraphSettings`) ou les couleurs (`useGraphPalette`).
 */
export default defineComponent({
  name: 'AtelierDisplayBar',
  components: { FullInterfaceButton, GraphToolsBar },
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

    return { t, palette, heightOptions, disabled, exportImage };
  },
});
</script>

<style scoped lang="scss">
.atelier-display__height :deep(.q-btn) {
  padding: 0 8px;
}

.atelier-display {
  border-bottom: 1px solid rgba(0, 0, 0, 0.08);
  min-height: 40px;
  gap: 4px 16px;
}
</style>
