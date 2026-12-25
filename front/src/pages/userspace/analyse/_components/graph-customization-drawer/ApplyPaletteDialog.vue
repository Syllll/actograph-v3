<template>
  <q-dialog ref="dialogRef" class="actograph-dialog" @hide="onDialogHide">
    <DDialogCard
      :title="$t('graphUi.paletteDialogTitle')"
      size="md"
      :cancelLabel="$t('dialogs.cancel')"
      :submitLabel="$t('graphUi.paletteApply')"
      :submitDisable="changedCount === 0"
      @cancel="onDialogCancel"
      @submit="onSubmit"
    >
      <template #footer-hint>
        <span v-if="disabledReason" role="status" data-testid="palette-disabled-reason">{{ disabledReason }}</span>
      </template>

      <div class="column q-gutter-md">
        <div>
          <div class="text-subtitle2 q-mb-xs">{{ $t('graphUi.paletteLabel') }}</div>
          <q-list dense>
            <q-item
              v-for="palette in palettes"
              :key="palette.id"
              tag="label"
              dense
              :data-testid="`palette-option-${palette.id}`"
            >
              <q-item-section avatar>
                <q-radio v-model="state.paletteId" :val="palette.id" dense />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ $t(`graphUi.paletteNames.${palette.id}`) }}</q-item-label>
              </q-item-section>
              <q-item-section side>
                <div class="row no-wrap palette-swatches">
                  <span
                    v-for="color in palette.colors"
                    :key="color"
                    class="palette-swatch"
                    :style="{ backgroundColor: color }"
                  />
                </div>
              </q-item-section>
            </q-item>
          </q-list>
        </div>

        <q-select
          v-model="state.targetKey"
          :options="targetOptions"
          :label="$t('graphUi.paletteTargetLabel')"
          data-testid="palette-target"
          emit-value
          map-options
          outlined
          dense
        />

        <div>
          <div class="text-subtitle2 q-mb-xs">{{ $t('graphUi.palettePreviewTitle') }}</div>
          <div v-if="isShades" class="text-caption text-grey-7 q-mb-xs">{{ $t('graphUi.paletteShadesHint') }}</div>
          <div v-if="preview.length === 0" class="text-caption text-grey-7" data-testid="palette-preview-empty">
            {{ $t('graphUi.palettePreviewEmpty') }}
          </div>
          <div v-else class="palette-preview" data-testid="palette-preview">
            <div
              v-for="row in preview"
              :key="row.observableId"
              class="row items-center no-wrap q-py-xs palette-preview-row"
              :data-testid="`palette-row-${row.observableId}`"
            >
              <div class="col ellipsis text-body2">
                <span v-if="!isSingleCategory" class="text-grey-7">{{ row.categoryName }} · </span>{{ row.observableName }}
              </div>
              <span class="palette-swatch" :style="{ backgroundColor: row.currentColor }" :title="row.currentColor" />
              <q-icon name="arrow_forward" size="xs" class="q-mx-xs text-grey-7" />
              <span class="palette-swatch" :style="{ backgroundColor: row.newColor }" :title="row.newColor" />
              <span v-if="!row.changed" class="text-caption text-grey-7 q-ml-xs">{{ $t('graphUi.paletteUnchanged') }}</span>
            </div>
          </div>
        </div>

        <div class="text-caption text-grey-7" data-testid="palette-no-undo">{{ $t('graphUi.paletteNoUndo') }}</div>
      </div>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent, PropType, reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDialogPluginComponent } from 'quasar';
import { DDialogCard } from '@lib-improba/components';
import {
  colorsForObservables,
  GRAPH_PALETTES,
  paletteUsesShades,
  type GraphPaletteId,
} from '@actograph/core';
import type { ProtocolItem } from '@services/observations/protocol.service';
import {
  buildPalettePreview,
  categoriesForPaletteTarget,
  detectCurrentPalette,
  paletteTargetKey,
  parsePaletteTargetKey,
  type PalettePreviewRow,
} from 'src/utils/graph-palette-plan';

export type ApplyPaletteDialogResult = PalettePreviewRow[];

/**
 * Choix d'une palette et de sa cible, avec aperçu des couleurs. Renvoie les
 * lignes de l'aperçu à l'accord ; rien n'est écrit ici.
 */
export default defineComponent({
  name: 'ApplyPaletteDialog',
  components: { DDialogCard },
  props: {
    items: {
      type: Array as PropType<ProtocolItem[]>,
      required: true,
    },
    groupNames: {
      type: Array as PropType<string[]>,
      default: () => [],
    },
  },
  emits: [...useDialogPluginComponent.emits],
  setup(props) {
    const { t } = useI18n();
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();

    const state = reactive({
      paletteId: detectCurrentPalette(props.items) as GraphPaletteId,
      targetKey: paletteTargetKey({ kind: 'graph' }),
    });

    // Pastilles : les couleurs réellement écrites (une couleur trop claire est assombrie).
    const palettes = GRAPH_PALETTES.map((palette) => ({
      id: palette.id,
      colors: colorsForObservables(palette, palette.colors.length),
    }));

    const categories = computed(() => props.items.filter((item) => item.type === 'category'));

    const targetOptions = computed(() => [
      { label: t('graphUi.paletteTargetGraph'), value: paletteTargetKey({ kind: 'graph' }) },
      ...props.groupNames.map((name) => ({
        label: t('graphUi.paletteTargetGroup', { name }),
        value: paletteTargetKey({ kind: 'group', groupName: name }),
      })),
      ...categories.value.map((category) => ({
        label: t('graphUi.paletteTargetCategory', { name: category.name }),
        value: paletteTargetKey({ kind: 'category', categoryId: category.id }),
      })),
    ]);

    const target = computed(() => parsePaletteTargetKey(state.targetKey));
    const isSingleCategory = computed(() => target.value.kind === 'category');
    const isShades = computed(() => paletteUsesShades(categoriesForPaletteTarget(props.items, target.value)));
    const preview = computed(() => buildPalettePreview(props.items, state.paletteId, target.value));
    const changedCount = computed(() => preview.value.filter((row) => row.changed).length);

    /** Pourquoi « Appliquer » est bloqué, dit à côté du bouton. */
    const disabledReason = computed(() => {
      if (changedCount.value > 0) return '';
      return t(preview.value.length === 0 ? 'graphUi.palettePreviewEmpty' : 'graphUi.paletteAlreadyApplied');
    });

    const onSubmit = () => {
      if (changedCount.value === 0) return;
      onDialogOK(preview.value);
    };

    return {
      dialogRef,
      onDialogHide,
      onDialogCancel,
      onSubmit,
      state,
      palettes,
      targetOptions,
      isSingleCategory,
      isShades,
      preview,
      changedCount,
      disabledReason,
    };
  },
});
</script>

<style scoped lang="scss">
.palette-swatch {
  display: inline-block;
  width: 16px;
  height: 16px;
  border-radius: 3px;
  border: 1px solid rgba(0, 0, 0, 0.2);
  flex-shrink: 0;
}

.palette-swatches {
  gap: 2px;
}

.palette-preview {
  max-height: 280px;
  overflow-y: auto;
}

.palette-preview-row {
  gap: 2px;
}
</style>
