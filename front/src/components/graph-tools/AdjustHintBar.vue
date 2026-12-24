<template>
  <div v-if="tool === 'adjust'" class="adjust-hint-bar row items-center q-px-sm q-py-xs text-caption">
    <span class="text-grey-8" data-testid="adjust-hint">
      <q-icon :name="touch ? 'mdi-gesture-tap-hold' : 'mdi-cursor-default-click-outline'" size="xs" class="q-mr-xs" />
      {{ hint }}
    </span>
    <span v-if="denseCount > 0" class="text-weight-medium" role="status" data-testid="adjust-dense-hint">
      <q-icon name="mdi-magnify-plus-outline" size="xs" class="q-mr-xs" />
      {{ t('graphTools.hint.dense', { count: denseCount }, denseCount) }}
    </span>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar } from 'quasar';
import { resolveGraphEditingPolicy } from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { adjustDenseCount } from 'src/composables/graph-tools/use-graph-adjusting';
import { useGraphTools } from 'src/composables/graph-tools/use-graph-tools';

/**
 * Bandeau de l'outil Ajuster, le même sur la page Graphe et dans l'Atelier :
 * les gestes, et le nombre de points trop rapprochés pour être ajustés.
 */
export default defineComponent({
  name: 'AdjustHintBar',
  setup() {
    const { t } = useI18n();
    const $q = useQuasar();
    const { tool } = useGraphTools();
    const observation = useObservation();

    const touch = computed(() => $q.platform.has.touch);
    const hint = computed(() => {
      const editor = resolveGraphEditingPolicy(observation.sharedState.currentObservation).tap === 'editor';
      if (touch.value) return t(editor ? 'graphTools.hint.touchEditor' : 'graphTools.hint.touchMenu');
      return t(editor ? 'graphTools.hint.mouseEditor' : 'graphTools.hint.mouseMenu');
    });

    return { t, tool, touch, hint, denseCount: adjustDenseCount };
  },
});
</script>

<style scoped lang="scss">
.adjust-hint-bar {
  flex-shrink: 0;
  gap: 2px 16px;
}
</style>
