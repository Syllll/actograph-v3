<template>
  <DPage>
    <div class="atelier-workspace fit column no-wrap">
      <div class="atelier-header row items-center no-wrap q-px-md q-py-sm">
        <div class="text-h6 col ellipsis" data-test="atelier-chronicle-name">
          {{ chronicleName }}
        </div>
        <q-btn
          flat
          no-caps
          icon="mdi-chart-box"
          :label="$t('atelierUi.statistics')"
          :to="{ name: 'user_statistics' }"
          data-test="atelier-statistics"
        />
        <full-interface-button />
      </div>

      <template v-if="hasChronicle">
        <atelier-display-bar v-if="hasCategories" :settings="settings" :read-only="readOnly" />

        <div
          v-if="availability.block.value === 'live'"
          class="atelier-hint row items-center no-wrap q-px-md text-caption text-grey-8"
          data-test="atelier-live-hint"
        >
          <q-icon name="mdi-information-outline" class="q-mr-xs" />
          <span class="col">{{ $t('atelierUi.liveHint') }}</span>
          <full-interface-button
            target="user_observation"
            :label="$t('atelierUi.openObservation')"
            icon="mdi-binoculars"
            dense
            data-test="atelier-open-observation"
          />
        </div>

        <atelier-empty-state v-if="!hasCategories" class="col" :read-only="readOnly" />

        <div v-else class="atelier-body col row no-wrap" data-test="atelier-body">
          <div ref="columnRef" class="atelier-column">
            <atelier-rows-column :layout="layout" :frame="frame" :read-only="readOnly" :canvas="canvasEl">
              <template #footer>
                <atelier-events :read-only="readOnly" />
              </template>
            </atelier-rows-column>
          </div>
          <div ref="graphRef" class="atelier-graph col column no-wrap">
            <graph-core :settings="settings" hide-category-labels />
            <atelier-row-guides :layout="layout" :frame="frame" />
          </div>
        </div>
      </template>
    </div>

    <teleport to="body">
      <range-edit-panel :controller="panel" :color-of="panel.colorOf" />
    </teleport>
  </DPage>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { GraphRowLayout, PixiApp } from '@actograph/graph';
import { useObservation } from 'src/composables/use-observation';
import { RANGE_EDITING_PRESENTER } from 'src/composables/use-range-editing';
import { useGraphSettings } from 'src/pages/userspace/analyse/_components/graph/use-graph-settings';
import { usePlotEditingAvailability } from 'src/pages/userspace/analyse/_components/graph/use-graph-plot-editing';
import GraphCore from 'src/pages/userspace/analyse/_components/graph/GraphCore.vue';
import FullInterfaceButton from 'src/components/chronicle-interface/FullInterfaceButton.vue';
import RangeEditPanel from 'src/components/ranges/RangeEditPanel.vue';
import { useRangeEditPanel } from 'src/components/ranges/use-range-edit-panel';
import AtelierRowsColumn from './_components/AtelierRowsColumn.vue';
import AtelierDisplayBar from './_components/AtelierDisplayBar.vue';
import AtelierEvents from './_components/AtelierEvents.vue';
import AtelierEmptyState from './_components/AtelierEmptyState.vue';
import AtelierRowGuides from './_components/AtelierRowGuides.vue';

/**
 * Atelier : un autre écran sur les mêmes briques que l'interface complète.
 * Le graphe (`GraphCore`, noms des catégories affichés par la colonne) est la
 * surface de saisie : le clic ouvre l'éditeur de plage ancré
 * (`RangeEditPanel`, fourni à `useRangeEditing` par `provide`). La colonne
 * des lignes suit la disposition du moteur (`getRowLayout`, événement
 * `layout`). Aucun calcul ni format ici.
 */
export default defineComponent({
  name: 'AtelierPage',
  components: {
    GraphCore,
    FullInterfaceButton,
    RangeEditPanel,
    AtelierRowsColumn,
    AtelierDisplayBar,
    AtelierEvents,
    AtelierEmptyState,
    AtelierRowGuides,
  },
  setup() {
    const router = useRouter();
    const observation = useObservation();
    const settings = useGraphSettings();
    const availability = usePlotEditingAvailability();
    const panel = useRangeEditPanel();
    provide(RANGE_EDITING_PRESENTER, panel.presenter);

    const chronicleName = computed(() => observation.sharedState.currentObservation?.name ?? '');
    const hasChronicle = computed(() => !!observation.sharedState.currentObservation);
    const hasCategories = computed(() =>
      (observation.protocol.sharedState.currentProtocol?._items ?? []).some((item) => item.type === 'category'));
    const readOnly = computed(() => availability.block.value === 'locked');

    // Arrivée sans chronique ouverte : l'accueil. Vérifié à l'arrivée seulement
    // (après un chargement en cours) : ouvrir une autre chronique depuis
    // l'écran passe un instant par « aucune chronique ».
    let arrivalChecked = false;
    watch(
      () => observation.sharedState.loading,
      (loading) => {
        if (loading || arrivalChecked) return;
        arrivalChecked = true;
        if (!hasChronicle.value) void router.replace({ name: 'user_home' });
      },
      { immediate: true },
    );

    const columnRef = ref<HTMLElement | null>(null);
    const graphRef = ref<HTMLElement | null>(null);
    const canvasEl = shallowRef<HTMLElement | null>(null);
    const layout = shallowRef<GraphRowLayout | null>(null);
    const frame = ref({ top: 0, height: 0 });

    /** Place du canevas dans la colonne : les lignes s'y posent. */
    const measureFrame = () => {
      const container = graphRef.value?.querySelector<HTMLElement>('.canvas-container') ?? null;
      canvasEl.value = container?.querySelector('canvas') ?? null;
      const column = columnRef.value;
      if (!container || !column) return;
      const box = container.getBoundingClientRect();
      const top = Math.round(box.top - column.getBoundingClientRect().top);
      const height = Math.round(box.height);
      if (top !== frame.value.top || height !== frame.value.height) frame.value = { top, height };
    };

    const onLayout = (next: GraphRowLayout) => {
      layout.value = next;
      measureFrame();
    };

    const pixiApp = computed(() => settings.graph.sharedState.pixiApp as PixiApp | null);
    watch(pixiApp, (app, previous) => {
      previous?.events.off('layout', onLayout);
      layout.value = app?.getRowLayout() ?? null;
      app?.events.on('layout', onLayout);
    }, { immediate: true });

    let resizeObserver: ResizeObserver | null = null;
    const observe = () => {
      resizeObserver?.disconnect();
      if (typeof ResizeObserver === 'undefined' || !graphRef.value) return;
      resizeObserver = new ResizeObserver(() => measureFrame());
      resizeObserver.observe(graphRef.value);
      measureFrame();
    };
    onMounted(observe);
    watch(hasCategories, () => { void nextTick(observe); });
    onBeforeUnmount(() => {
      resizeObserver?.disconnect();
      pixiApp.value?.events.off('layout', onLayout);
      panel.presenter.close?.();
    });

    return {
      settings,
      availability,
      panel,
      chronicleName,
      hasChronicle,
      hasCategories,
      readOnly,
      columnRef,
      graphRef,
      canvasEl,
      layout,
      frame,
    };
  },
});
</script>

<style lang="scss" scoped>
.atelier-header {
  border-bottom: 1px solid rgba(0, 0, 0, 0.08);
}

.atelier-hint {
  min-height: 32px;
  background: #f5f7fa;
  border-bottom: 1px solid rgba(0, 0, 0, 0.06);
}

.atelier-body {
  min-height: 0;
}

.atelier-column {
  width: 260px;
  flex-shrink: 0;
  min-height: 0;
}

.atelier-graph {
  position: relative;
  min-width: 0;
  min-height: 0;
}
</style>
