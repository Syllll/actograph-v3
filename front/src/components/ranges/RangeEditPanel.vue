<template>
  <div
    v-if="view"
    ref="panelRef"
    class="range-edit-panel q-pa-md"
    role="dialog"
    :aria-label="ariaLabel"
    :style="position"
    data-test="range-edit-panel"
    @keydown.esc.stop.prevent="controller.cancel()"
  >
    <range-edit-panel-form
      v-if="view.kind === 'edit'"
      :key="formKey"
      :request="view.request"
      :color-of="colorOf"
      @answer="controller.answer"
      @cancel="controller.cancel()"
    />

    <div v-else-if="view.kind === 'adjust'" data-test="range-panel-adjust">
      <div class="text-subtitle2">{{ t('rangesUi.conflictTitle') }}</div>
      <div class="text-body2 q-mt-xs">{{ t(`rangesUi.conflictMessage_${chosen?.kind}`) }}</div>
      <q-option-group
        v-if="view.request.alternative"
        v-model="adjustState.choice"
        class="q-mt-xs"
        :options="choiceOptions"
        type="radio"
        dense
        inline
        color="accent"
        data-test="range-panel-choice"
      />
      <div class="range-edit-panel__line q-mt-sm" :title="beforeLine" data-test="range-panel-before">
        <span class="text-weight-medium">{{ t('rangesUi.conflictBefore') }} :</span> {{ beforeLine }}
      </div>
      <div class="range-edit-panel__line" :title="afterLine" data-test="range-panel-after">
        <span class="text-weight-medium">{{ t('rangesUi.conflictAfter') }} :</span> {{ afterLine }}
      </div>
      <div class="row justify-end q-mt-sm q-gutter-xs">
        <q-btn flat dense no-caps :label="t('dialogs.cancel')" data-test="range-panel-adjust-cancel" @click="controller.cancel()" />
        <q-btn
          ref="primaryRef"
          unelevated
          dense
          no-caps
          color="accent"
          text-color="white"
          class="q-px-sm"
          :label="t('rangesUi.applyAdjustment')"
          data-test="range-panel-apply"
          @click="controller.answer(chosen)"
        />
      </div>
    </div>

    <div v-else-if="view.kind === 'confirm'" data-test="range-panel-confirm">
      <div class="text-subtitle2">{{ view.request.title }}</div>
      <div class="text-body2 q-mt-xs">{{ view.request.message }}</div>
      <div class="row justify-end q-mt-sm q-gutter-xs">
        <q-btn flat dense no-caps :label="view.request.cancelLabel ?? t('dialogs.cancel')" data-test="range-panel-confirm-cancel" @click="controller.answer(false)" />
        <q-btn
          ref="primaryRef"
          unelevated
          dense
          no-caps
          :color="view.request.destructive ? 'negative' : 'accent'"
          text-color="white"
          class="q-px-sm"
          :label="view.request.okLabel"
          data-test="range-panel-confirm-ok"
          @click="controller.answer(true)"
        />
      </div>
    </div>

    <div v-else class="row justify-center q-pa-sm" data-test="range-panel-busy">
      <q-spinner-dots color="accent" size="24px" />
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onUnmounted, reactive, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { RangeAdjustment, StateRange } from '@actograph/core';
import { formatRangeTime } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';
import RangeEditPanelForm from './RangeEditPanelForm.vue';
import type { RangeEditPanelController } from './use-range-edit-panel';

/** Largeur du panneau (px) et marge au bord de la fenêtre. */
const PANEL_WIDTH = 380;
const MARGIN = 8;
const OFFSET = 12;

/**
 * Panneau flottant d'édition de plage, posé près du geste qui l'a ouvert
 * (`controller.state.anchor`, coordonnées client) et gardé dans la fenêtre.
 * Montre l'étape en cours de `useRangeEditing` : édition, ajustement
 * proposé (avant et après, une ligne chacun), confirmation. Échap ou un
 * geste hors du panneau annulent l'étape.
 */
export default defineComponent({
  name: 'RangeEditPanel',
  components: { RangeEditPanelForm },
  props: {
    controller: { type: Object as PropType<RangeEditPanelController>, required: true },
    colorOf: { type: Function as PropType<(categoryId: string, name: string) => string | null>, required: true },
  },
  setup(props) {
    const { t } = useI18n();
    const panelRef = ref<HTMLElement | null>(null);
    const primaryRef = ref<{ $el?: HTMLElement } | null>(null);
    const size = reactive({ height: 0 });
    const viewport = reactive({ width: window.innerWidth, height: window.innerHeight });
    const view = computed(() => props.controller.state.view);
    let formCount = 0;
    const formKey = ref(0);

    const position = computed(() => {
      const anchor = props.controller.state.anchor;
      const width = Math.min(PANEL_WIDTH, viewport.width - 2 * MARGIN);
      const x = anchor ? anchor.clientX + OFFSET : (viewport.width - width) / 2;
      const y = anchor ? anchor.clientY + OFFSET : viewport.height / 3;
      const maxLeft = viewport.width - width - MARGIN;
      // Pas la place à droite du geste : à gauche.
      const left = x > maxLeft && anchor ? anchor.clientX - OFFSET - width : x;
      const maxTop = viewport.height - size.height - MARGIN;
      const top = y > maxTop && anchor ? Math.max(MARGIN, anchor.clientY - OFFSET - size.height) : y;
      return {
        width: `${width}px`,
        left: `${Math.round(Math.max(MARGIN, Math.min(left, maxLeft)))}px`,
        top: `${Math.round(Math.max(MARGIN, Math.min(top, maxTop)))}px`,
      };
    });

    const measure = () => {
      viewport.width = window.innerWidth;
      viewport.height = window.innerHeight;
      size.height = panelRef.value?.offsetHeight ?? 0;
    };

    const adjustState = reactive({ choice: 'adjustment' as 'adjustment' | 'alternative' });
    const chosen = computed<RangeAdjustment | null>(() => {
      const current = view.value;
      if (current?.kind !== 'adjust') return null;
      return adjustState.choice === 'alternative' && current.request.alternative
        ? current.request.alternative
        : current.request.adjustment;
    });
    const choiceOptions = computed(() => [
      { label: t('rangesUi.choiceSplit'), value: 'adjustment' },
      { label: t('rangesUi.choiceShorten'), value: 'alternative' },
    ]);
    const line = (ranges: StateRange[]) => {
      const current = view.value;
      if (current?.kind !== 'adjust') return '';
      const options = {
        kind: current.request.timeKind,
        timeZone: current.request.timeZone,
        durationOrigin: current.request.durationOrigin,
      };
      return ranges.map((range) => `${range.observableName} ${range.end
        ? t('rangesUi.period', { start: formatRangeTime(range.start, options), end: formatRangeTime(range.end, options) })
        : t('rangesUi.periodOpen', { start: formatRangeTime(range.start, options) })}`).join(' ; ');
    };
    const beforeLine = computed(() => line(chosen.value?.before ?? []));
    const afterLine = computed(() => line(chosen.value?.after ?? []));

    const ariaLabel = computed(() => {
      const current = view.value;
      if (current?.kind === 'adjust') return t('rangesUi.conflictTitle');
      if (current?.kind === 'confirm') return current.request.title;
      return t('rangePanel.title');
    });

    watch(view, (current, previous) => {
      if (current?.kind === 'edit' && previous?.kind !== 'edit') formKey.value = ++formCount;
      if (current?.kind === 'adjust') adjustState.choice = 'adjustment';
      void nextTick(() => {
        measure();
        if (current?.kind === 'adjust' || current?.kind === 'confirm') primaryRef.value?.$el?.focus();
      });
    });

    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    // Un geste ailleurs (autre plage, autre ligne) annule l'étape affichée :
    // le clic suivant sur le graphe ouvre alors son propre éditeur.
    const onPointerDown = (event: PointerEvent) => {
      const current = view.value;
      if (!current || current.kind === 'busy') return;
      const target = event.target as Node | null;
      if (target && panelRef.value?.contains(target)) return;
      // Menus et fenêtres de Quasar (sélecteur de couleur) restent dans l'étape.
      if (target instanceof Element && target.closest('.q-menu, .q-dialog')) return;
      props.controller.cancel();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    onUnmounted(() => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('pointerdown', onPointerDown, true);
    });

    return {
      t,
      panelRef,
      primaryRef,
      view,
      formKey,
      position,
      adjustState,
      chosen,
      choiceOptions,
      beforeLine,
      afterLine,
      ariaLabel,
    };
  },
});
</script>

<style scoped lang="scss">
.range-edit-panel {
  position: fixed;
  z-index: 3000;
  background: #fff;
  border-radius: 8px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18);
  border: 1px solid rgba(0, 0, 0, 0.08);
}

.range-edit-panel__line {
  font-size: 0.85rem;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
