<template>
  <div
    class="graph-tools-bar row items-center no-wrap"
    role="toolbar"
    :aria-label="t('graphTools.toolbar')"
    data-testid="graph-tools-bar"
  >
    <graph-segmented
      :model-value="tool"
      :options="toolOptions"
      :density="density"
      :aria-label="t('graphTools.toolbar')"
      @update:model-value="(id) => selectTool(id as GraphToolId)"
    />
    <q-separator vertical class="graph-bar-separator" />
    <div class="row items-center no-wrap">
      <q-btn
        flat
        dense
        class="graph-bar-btn"
        icon="mdi-undo"
        :aria-label="t('graphTools.undoLabel')"
        :disable="!history.canUndo.value"
        data-testid="graph-undo"
        @click="history.undo()"
      >
        <q-tooltip>{{ t('graphTools.undoLabel') }}</q-tooltip>
      </q-btn>
      <q-btn
        flat
        dense
        class="graph-bar-btn"
        icon="mdi-redo"
        :aria-label="t('graphTools.redoLabel')"
        :disable="!history.canRedo.value"
        data-testid="graph-redo"
        @click="history.redo()"
      >
        <q-tooltip>{{ t('graphTools.redoLabel') }}</q-tooltip>
      </q-btn>
      <history-menu :density="density" />
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { GraphToolId } from '@actograph/graph';
import { useGraphHistory } from 'src/composables/graph-tools/use-graph-history';
import { useGraphTools } from 'src/composables/graph-tools/use-graph-tools';
import type { GraphBarDensity } from 'src/composables/graph-tools/use-bar-density';
import GraphSegmented from './GraphSegmented.vue';
import HistoryMenu from './HistoryMenu.vue';

const TOOL_ICONS: Record<GraphToolId, string> = {
  view: 'mdi-eye-outline',
  adjust: 'mdi-arrow-expand-horizontal',
  annotate: 'mdi-comment-outline',
};

/**
 * Début de la barre du graphe, le même sur la page Graphe et dans l'Atelier :
 * choix de l'outil, puis annuler, rétablir et liste des actions. Les commandes
 * propres à l'outil choisi sont dans `GraphToolStrip`, ce qui touche à
 * l'affichage dans `GraphDisplayMenu`.
 */
export default defineComponent({
  name: 'GraphToolsBar',
  components: { GraphSegmented, HistoryMenu },
  props: {
    density: { type: String as PropType<GraphBarDensity>, default: 'large' },
  },
  setup() {
    const { t } = useI18n();
    const { tool, availability, asking, selectTool } = useGraphTools();
    const history = useGraphHistory();

    /** Raison affichée quand l'outil est indisponible, sinon ce qu'il fait. */
    const hintOf = (id: GraphToolId, disabled: boolean): string => {
      const block = availability.block.value;
      return disabled && block && block !== 'consent' ? t(`graphTools.blocked.${block}`) : t(`graphTools.${id}Hint`);
    };
    const toolOptions = computed(() => (['view', 'adjust', 'annotate'] as const).map((id) => {
      const disabled = (id === 'adjust' && !availability.canAdjust.value)
        || (id === 'annotate' && !availability.canAnnotate.value);
      return {
        id,
        icon: TOOL_ICONS[id],
        label: t(`graphTools.${id}`),
        hint: hintOf(id, disabled),
        disabled,
        loading: id === 'adjust' && asking.value,
        testid: `graph-tool-${id}`,
      };
    }));

    return { t, tool, selectTool, toolOptions, history };
  },
});
</script>
