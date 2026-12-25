<template>
  <DPage>
    <div class="atelier-workspace fit column no-wrap">
      <div class="atelier-header row items-center no-wrap q-px-md q-py-sm">
        <q-input
          :model-value="nameDraft ?? chronicleName"
          class="col atelier-header__name"
          dense
          borderless
          :readonly="readOnly || !hasChronicle"
          :aria-label="$t('atelierUi.chronicleName')"
          data-test="atelier-chronicle-name"
          @update:model-value="(value: string | number | null) => { nameDraft = String(value ?? '') }"
          @focus="selectAll"
          @blur="renameChronicle"
          @keydown.enter="blurTarget"
          @keydown.esc="cancelRename"
        />
        <open-chronicle-chip />
        <full-interface-button class="q-ml-sm" />
      </div>

      <template v-if="hasChronicle">
        <atelier-display-bar v-if="hasCategories" :settings="settings" :read-only="readOnly" />

        <div
          v-if="availability.block.value === 'recording'"
          class="atelier-hint row items-center no-wrap q-px-md text-caption text-grey-8"
          data-test="atelier-recording-hint"
        >
          <q-icon name="mdi-information-outline" class="q-mr-xs" />
          <span class="col">{{ $t('atelierUi.recordingHint') }}</span>
          <full-interface-button
            target="user_observation"
            :label="$t('atelierUi.openObservation')"
            icon="mdi-binoculars"
            dense
            data-test="atelier-open-observation"
          />
        </div>

        <atelier-empty-state v-if="!hasCategories" class="col" :read-only="readOnly" @added="focusGroup = $event" />

        <template v-else>
          <graph-tool-strip />
          <div class="atelier-body col row no-wrap" data-test="atelier-body">
            <div ref="columnRef" class="atelier-column">
              <atelier-rows-column
                :layout="layout"
                :frame="frame"
                :read-only="readOnly"
                :canvas="canvasEl"
                :focus-group="focusGroup"
                @footer-height="(height) => { footerHeight = height }"
              >
                <template #footer>
                  <atelier-events :read-only="readOnly" />
                </template>
              </atelier-rows-column>
            </div>
            <div ref="graphRef" class="atelier-graph col column no-wrap" :style="{ '--atelier-footer': `${footerHeight}px` }">
              <graph-core
                :settings="settings"
                hide-category-labels
                wheel-zooms-time
                align-top
                event-labels-always
              />
              <atelier-row-guides :layout="layout" :frame="frame" />
            </div>
          </div>
        </template>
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
import { Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import type { GraphRowLayout, PixiApp } from '@actograph/graph';
import { useObservation } from 'src/composables/use-observation';
import { RANGE_EDITING_PRESENTER } from 'src/composables/use-range-editing';
import { useGraphSettings } from 'src/pages/userspace/analyse/_components/graph/use-graph-settings';
import { usePlotEditingAvailability } from 'src/composables/use-plot-editing-availability';
import GraphCore from 'src/pages/userspace/analyse/_components/graph/GraphCore.vue';
import FullInterfaceButton from 'src/components/chronicle-interface/FullInterfaceButton.vue';
import OpenChronicleChip from 'src/components/chronicle-identity/OpenChronicleChip.vue';
import GraphToolStrip from 'src/components/graph-tools/GraphToolStrip.vue';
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
 * surface de saisie : avec l'outil Ajuster, un clic ouvre l'éditeur de plage
 * ancré (`RangeEditPanel`, fourni à `useRangeEditing` par `provide`). La colonne
 * des lignes suit la disposition du moteur (`getRowLayout`, événement
 * `layout`). Aucun calcul ni format ici.
 */
export default defineComponent({
  name: 'AtelierPage',
  components: {
    GraphToolStrip,
    GraphCore,
    FullInterfaceButton,
    OpenChronicleChip,
    RangeEditPanel,
    AtelierRowsColumn,
    AtelierDisplayBar,
    AtelierEvents,
    AtelierEmptyState,
    AtelierRowGuides,
  },
  setup() {
    const router = useRouter();
    const { t } = useI18n();
    const observation = useObservation();
    const settings = useGraphSettings();
    const availability = usePlotEditingAvailability();
    // Dans cet écran, une date avant le début le recule sans question.
    const panel = useRangeEditPanel({ confirmStartMove: async () => true });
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
    /** Hauteur du pied de la colonne, à côté de la réglette de temps. */
    const footerHeight = ref(0);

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

    /** Groupe créé depuis l'état vide : la colonne met son titre en saisie. */
    const focusGroup = ref<string | null>(null);

    // Nom de la chronique, modifiable sur place.
    const nameDraft = ref<string | null>(null);
    const renameChronicle = async () => {
      const value = nameDraft.value?.trim() ?? '';
      nameDraft.value = null;
      const current = observation.sharedState.currentObservation;
      if (!current?.id || !value || value === current.name || readOnly.value) return;
      try {
        await observation.methods.updateObservation(current.id, { name: value });
      } catch (error) {
        console.error('Failed to rename the chronicle:', error);
        Notify.create({ type: 'negative', message: t('atelierUi.renameFailed') });
      }
    };
    const cancelRename = (event: KeyboardEvent) => {
      nameDraft.value = null;
      (event.target as HTMLElement | null)?.blur();
    };
    const selectAll = (event: FocusEvent) => (event.target as HTMLInputElement | null)?.select?.();
    const blurTarget = (event: KeyboardEvent) => (event.target as HTMLElement | null)?.blur();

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
      footerHeight,
      focusGroup,
      nameDraft,
      renameChronicle,
      cancelRename,
      selectAll,
      blurTarget,
    };
  },
});
</script>

<style lang="scss" scoped>
.atelier-header {
  border-bottom: 1px solid var(--line);
}

.atelier-header__name :deep(input) {
  font-size: 1.25rem;
  font-weight: 500;
}

.atelier-hint {
  min-height: 32px;
  background: var(--tint);
  border-bottom: 1px solid var(--line);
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

  /* La réglette laisse au pied de la colonne la place de tout montrer ; au-delà de 160 px, le pied défile. */
  :deep(.time-range-slider) {
    min-height: min(var(--atelier-footer), 160px);
    align-content: center;
  }
}
</style>
