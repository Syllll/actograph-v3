<template>
  <div v-if="tool === 'adjust'" class="adjust-hint-bar row items-center q-px-sm q-py-xs text-caption" :class="{ 'no-wrap': narrow }">
    <span v-if="!narrow || denseCount === 0" class="text-grey-8" :class="{ ellipsis: narrow }" data-testid="adjust-hint">
      <q-icon :name="pointer === 'touch' ? 'mdi-gesture-tap-hold' : 'mdi-cursor-default-click-outline'" size="xs" class="q-mr-xs" />
      {{ hint }}
    </span>
    <span
      v-if="denseCount > 0"
      class="text-weight-medium"
      :class="{ ellipsis: narrow }"
      role="status"
      data-testid="adjust-dense-hint"
    >
      <q-icon name="mdi-magnify-plus-outline" size="xs" class="q-mr-xs" />
      {{ t(narrow ? 'graphTools.hint.denseShort' : 'graphTools.hint.dense', { count: denseCount }, denseCount) }}
    </span>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar } from 'quasar';
import { resolveGraphEditingPolicy } from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { usePointerKind } from 'src/composables/use-pointer-kind';
import { useGraphTools } from 'src/composables/graph-tools/use-graph-tools';
import { NARROW_WINDOW_PX } from 'src/utils/anchored-position';

/**
 * Bandeau de l'outil Ajuster, le même sur la page Graphe et dans l'Atelier :
 * les gestes, et le nombre de points trop rapprochés pour être ajustés. Posé
 * par l'écran sur toute sa largeur ; en fenêtre étroite, une seule ligne.
 */
export default defineComponent({
  name: 'AdjustHintBar',
  setup() {
    const { t } = useI18n();
    const $q = useQuasar();
    const { tool, disabledTargetCount } = useGraphTools();
    const observation = useObservation();
    const pointer = usePointerKind();

    const narrow = computed(() => $q.screen.width < NARROW_WINDOW_PX);
    const hint = computed(() => {
      if (narrow.value) return t(`graphTools.hint.${pointer.value}Short`);
      const { tap } = resolveGraphEditingPolicy(observation.sharedState.currentObservation);
      return t(`graphTools.hint.${pointer.value}${tap === 'editor' ? 'Editor' : 'Menu'}`);
    });

    return { t, tool, pointer, narrow, hint, denseCount: disabledTargetCount };
  },
});
</script>

<style scoped lang="scss">
.adjust-hint-bar {
  flex-shrink: 0;
  gap: 2px 16px;
}
</style>
