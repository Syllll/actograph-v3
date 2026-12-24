<!--
  Menu d'un toucher avec l'outil Ajuster, ouvert par `Dialog.create` près du
  point touché (en bas d'écran si la fenêtre est étroite). N'écrit rien : `ok`
  rend le choix (`AdjustMenuChoice`), fermer sans choisir ne fait rien.
-->
<template>
  <q-dialog
    ref="dialogRef"
    class="adjust-menu-dialog"
    :position="narrow ? 'bottom' : 'standard'"
    :no-backdrop-dismiss="!ready"
    transition-show="fade"
    transition-hide="fade"
    :aria-label="heading"
    @hide="onDialogHide"
  >
    <q-card
      class="adjust-menu"
      :class="{ 'adjust-menu--bottom': narrow, 'adjust-menu--arming': !ready }"
      :style="cardStyle"
      data-testid="adjust-menu"
    >
      <div class="row items-start no-wrap q-pl-md q-pr-sm q-pt-sm">
        <div class="col adjust-menu__title">
          <div class="text-subtitle1 text-weight-medium" data-testid="adjust-menu-title">{{ heading }}</div>
          <div v-if="detail" class="text-caption text-grey-8" data-testid="adjust-menu-detail">{{ detail }}</div>
        </div>
        <q-btn
          v-close-popup
          flat
          round
          dense
          icon="mdi-close"
          :aria-label="t('graphTools.menu.close')"
          data-testid="adjust-menu-close"
        />
      </div>

      <q-list class="q-pb-xs">
        <template v-for="section in sections" :key="section.kind">
          <q-separator class="q-my-xs" />
          <q-item-label header class="q-py-xs">{{ section.label }}</q-item-label>
          <q-item
            v-for="option in section.options"
            :key="option.name"
            clickable
            :data-testid="`adjust-menu-${section.kind}-${option.name}`"
            @click="onDialogOK({ kind: section.kind, observableName: option.name })"
          >
            <q-item-section side>
              <span class="adjust-menu__dot" :style="{ background: option.color }" />
            </q-item-section>
            <q-item-section>{{ option.name }}</q-item-section>
          </q-item>
        </template>

        <q-separator v-if="actions.length" class="q-my-xs" />
        <q-item
          v-for="action in actions"
          :key="action.kind"
          clickable
          :class="{ 'text-negative': action.kind === 'delete' }"
          :data-testid="`adjust-menu-${action.kind}`"
          @click="onDialogOK({ kind: action.kind })"
        >
          <q-item-section side>
            <q-icon :name="ICONS[action.kind]" size="sm" :color="action.kind === 'delete' ? 'negative' : 'grey-8'" />
          </q-item-section>
          <q-item-section>{{ action.label }}</q-item-section>
        </q-item>
      </q-list>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, ref, type PropType } from 'vue';
import { useDialogPluginComponent, useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';

export type AdjustMenuChoice =
  | { kind: 'replace' | 'switch' | 'add'; observableName: string }
  | { kind: 'delete' | 'exact' | 'zoom' };

/** Une question et les observables qui y répondent. */
export interface AdjustMenuSection {
  kind: 'replace' | 'switch' | 'add';
  label: string;
  options: Array<{ name: string; color: string }>;
}

export interface AdjustMenuAction {
  kind: 'delete' | 'exact' | 'zoom';
  label: string;
}

const ICONS: Record<AdjustMenuAction['kind'], string> = {
  delete: 'mdi-delete-outline',
  exact: 'mdi-calendar-edit',
  zoom: 'mdi-magnify-plus-outline',
};

/** Largeur de fenêtre sous laquelle le menu se pose en bas de l'écran. */
const NARROW_BELOW_PX = 600;
const WIDTH = 300;
const MARGIN = 12;
/** Le menu apparaît sous le doigt : un double toucher ne doit ni choisir ni fermer. */
const ARMING_MS = 350;

export default defineComponent({
  name: 'AdjustSegmentMenu',
  props: {
    heading: { type: String, required: true },
    detail: { type: String, default: '' },
    sections: { type: Array as PropType<AdjustMenuSection[]>, default: () => [] },
    actions: { type: Array as PropType<AdjustMenuAction[]>, default: () => [] },
    /** Point touché, en coordonnées de la fenêtre. */
    client: { type: Object as PropType<{ x: number; y: number }>, required: true },
  },
  emits: [...useDialogPluginComponent.emits],
  setup(props) {
    const { t } = useI18n();
    const $q = useQuasar();
    const { dialogRef, onDialogHide, onDialogOK } = useDialogPluginComponent();
    const narrow = computed(() => $q.screen.width < NARROW_BELOW_PX);

    const ready = ref(false);
    const timer = setTimeout(() => { ready.value = true; }, ARMING_MS);
    onBeforeUnmount(() => clearTimeout(timer));

    /** À droite et sous le point, de l'autre côté s'il n'y a pas la place. */
    const cardStyle = computed(() => {
      if (narrow.value) return {};
      const { x, y } = props.client;
      const { width, height } = $q.screen;
      const right = x + MARGIN;
      const left = right + WIDTH + MARGIN <= width ? right : x - MARGIN - WIDTH;
      const below = y <= height / 2;
      const room = (below ? height - y : y) - 2 * MARGIN;
      return {
        left: `${Math.max(MARGIN, left)}px`,
        ...(below ? { top: `${y + MARGIN}px` } : { bottom: `${height - y + MARGIN}px` }),
        maxHeight: `${room}px`,
      };
    });

    return { t, dialogRef, onDialogHide, onDialogOK, narrow, ready, cardStyle, ICONS };
  },
});
</script>

<style lang="scss">
/* Fenêtre large : un menu ancré, pas un dialogue ; le graphe reste lisible derrière. */
@media (min-width: 600px) {
  .adjust-menu-dialog .q-dialog__backdrop {
    background: transparent;
  }
}
</style>

<style scoped lang="scss">
.adjust-menu {
  position: fixed;
  width: 300px;
  max-width: calc(100vw - 24px);
  overflow-y: auto;
}

.adjust-menu--bottom {
  position: static;
  width: 100%;
  max-width: 100vw;
  max-height: 70vh;
}

.adjust-menu--arming {
  pointer-events: none;
}

.adjust-menu__title {
  overflow-wrap: anywhere;
}

.adjust-menu__dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
}
</style>
