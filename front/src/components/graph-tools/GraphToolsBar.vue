<template>
  <div
    class="graph-tools-bar row items-center"
    role="toolbar"
    :aria-label="t('graphTools.toolbar')"
    data-testid="graph-tools-bar"
  >
    <div class="graph-tools-bar__choices row no-wrap" role="group">
      <span v-for="option in toolOptions" :key="option.id" class="graph-tools-bar__choice">
        <q-btn
          flat
          no-caps
          no-wrap
          :icon="option.icon"
          :label="compact ? undefined : option.label"
          :aria-label="option.label"
          :aria-pressed="tool === option.id ? 'true' : 'false'"
          :class="{ 'graph-tools-bar__btn--active': tool === option.id }"
          :disable="option.disabled"
          :loading="option.loading"
          :data-testid="`graph-tool-${option.id}`"
          @click="selectTool(option.id)"
        />
        <q-tooltip>{{ option.hint }}</q-tooltip>
      </span>
    </div>

    <div
      v-if="tool === 'annotate'"
      class="graph-tools-bar__choices row no-wrap"
      role="group"
      :aria-label="t('graphTools.annotationKind')"
    >
      <span v-for="option in kindOptions" :key="option.id" class="graph-tools-bar__choice">
        <q-btn
          flat
          no-caps
          no-wrap
          :icon="option.icon"
          :label="compact ? undefined : option.label"
          :aria-label="option.label"
          :aria-pressed="annotationKind === option.id ? 'true' : 'false'"
          :class="{ 'graph-tools-bar__btn--active': annotationKind === option.id }"
          :data-testid="`graph-annotation-${option.id}`"
          @click="annotationKind = option.id"
        />
      </span>
    </div>

    <div class="row items-center no-wrap">
      <q-btn
        flat
        dense
        no-caps
        no-wrap
        icon="mdi-undo"
        :label="compact ? undefined : t('graphTools.undo')"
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
        no-caps
        no-wrap
        icon="mdi-redo"
        :label="compact ? undefined : t('graphTools.redo')"
        :aria-label="t('graphTools.redoLabel')"
        :disable="!history.canRedo.value"
        data-testid="graph-redo"
        @click="history.redo()"
      >
        <q-tooltip>{{ t('graphTools.redoLabel') }}</q-tooltip>
      </q-btn>
      <history-menu :compact="compact" />
    </div>

    <q-toggle
      :model-value="annotationsVisible"
      dense
      color="accent"
      :aria-label="t('graphTools.annotations')"
      data-testid="graph-annotations-toggle"
      @update:model-value="setAnnotationsVisible"
    >
      <q-icon v-if="compact" name="mdi-comment-text-multiple-outline" size="sm" />
      <template v-else>{{ t('graphTools.annotations') }}</template>
      <q-tooltip>{{ t('graphTools.annotationsHint') }}</q-tooltip>
    </q-toggle>

    <!-- Place réservée avant la copie : la barre ne change pas de hauteur au premier ajustement. -->
    <template v-if="original.hasOriginal.value || original.keepsOriginal.value">
      <q-toggle
        v-model="showGhost"
        :class="{ invisible: !original.hasOriginal.value }"
        dense
        color="accent"
        :disable="!original.snapshot.value"
        :aria-label="t('graphTools.ghost')"
        data-testid="graph-ghost-toggle"
      >
        <q-icon v-if="compact" name="mdi-vector-polyline" size="sm" />
        <template v-else>{{ t('graphTools.ghost') }}</template>
        <q-tooltip>{{ t('graphTools.ghostHint') }}</q-tooltip>
      </q-toggle>
      <q-btn
        :class="{ invisible: !original.hasOriginal.value }"
        flat
        dense
        no-caps
        no-wrap
        icon="mdi-restore"
        :label="compact ? undefined : t('graphTools.original.menu')"
        :aria-label="t('graphTools.original.menu')"
        data-testid="graph-original-menu"
      >
        <q-menu v-model="menus.original" anchor="bottom left" self="top left" :offset="[0, 4]">
          <q-list>
            <q-item v-close-popup clickable data-testid="graph-original-view" @click="viewOriginal">
              <q-item-section>{{ t('graphTools.original.view') }}</q-item-section>
            </q-item>
            <q-item
              v-close-popup
              clickable
              :disable="!original.canRestore.value"
              data-testid="graph-original-restore"
              @click="restoreOriginal"
            >
              <q-item-section>{{ t('graphTools.original.restore') }}</q-item-section>
            </q-item>
          </q-list>
        </q-menu>
      </q-btn>
    </template>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar } from 'quasar';
import type { AnnotationToolKind, GraphToolId } from '@actograph/graph';
import { useGraphAnnotations } from 'src/composables/graph-tools/use-graph-annotations';
import { useGraphHistory } from 'src/composables/graph-tools/use-graph-history';
import { useGraphTools } from 'src/composables/graph-tools/use-graph-tools';
import { useOriginalReadings } from 'src/composables/graph-tools/use-original-readings';
import { NARROW_WINDOW_PX } from 'src/utils/anchored-position';
import { askDialog } from 'src/utils/dialog-promise';
import { trackOpenEditor } from 'src/utils/open-editors';
import HistoryMenu from './HistoryMenu.vue';
import OriginalReadingsDialog from './OriginalReadingsDialog.vue';
import RestoreOriginalDialog from './RestoreOriginalDialog.vue';

const TOOL_ICONS: Record<GraphToolId, string> = {
  view: 'mdi-eye-outline',
  adjust: 'mdi-arrow-expand-horizontal',
  annotate: 'mdi-comment-outline',
};
const KIND_ICONS: Record<AnnotationToolKind, string> = {
  note: 'mdi-comment-text-outline',
  zone: 'mdi-select-drag',
};

/**
 * Barre des outils du graphe, la même sur la page Graphe et dans l'Atelier :
 * outil, historique, annotations, relevés d'origine. Aucune logique ici, tout
 * vient de `composables/graph-tools`.
 */
export default defineComponent({
  name: 'GraphToolsBar',
  components: { HistoryMenu },
  setup() {
    const { t } = useI18n();
    const $q = useQuasar();
    const { tool, annotationKind, availability, asking, selectTool } = useGraphTools();
    const history = useGraphHistory();
    const annotations = useGraphAnnotations();
    const original = useOriginalReadings();

    const menus = reactive({ original: false });
    trackOpenEditor(() => menus.original);

    /** Fenêtre étroite : des icônes à la place des libellés. */
    const compact = computed(() => $q.screen.width < NARROW_WINDOW_PX);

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
      };
    }));
    const kindOptions = computed(() => (['note', 'zone'] as const).map((id) => (
      { id, icon: KIND_ICONS[id], label: t(`graphTools.${id}`) })));

    const restoreOriginal = () => { void askDialog({ component: RestoreOriginalDialog }); };
    const viewOriginal = async () => {
      const next = await askDialog<'restore'>({ component: OriginalReadingsDialog });
      if (next === 'restore') restoreOriginal();
    };

    return {
      t,
      menus,
      compact,
      tool,
      annotationKind,
      selectTool,
      toolOptions,
      kindOptions,
      history,
      annotationsVisible: annotations.visible,
      setAnnotationsVisible: (visible: boolean) => { void annotations.setVisible(visible); },
      original,
      showGhost: original.showGhost,
      viewOriginal,
      restoreOriginal,
    };
  },
});
</script>

<style scoped lang="scss">
.graph-tools-bar {
  gap: 4px 12px;

  :deep(.q-btn) {
    min-width: 40px;
    min-height: 40px;
  }

  :deep(.q-toggle) {
    min-height: 40px;
  }
}

.graph-tools-bar__choices {
  overflow: hidden;
  border: 1px solid rgba(0, 0, 0, 0.24);
  border-radius: 8px;
}

.graph-tools-bar__choice {
  display: inline-flex;

  & + & {
    border-left: 1px solid rgba(0, 0, 0, 0.24);
  }

  :deep(.q-btn) {
    padding: 0 12px;
    border-radius: 0;
  }

  /* Un bouton désactivé n'émet pas d'événement de survol : l'infobulle est sur son cadre. */
  :deep(.q-btn.disabled) {
    pointer-events: none;
  }
}

.graph-tools-bar__btn--active {
  color: #fff;
  background: var(--accent-strong);
}
</style>
