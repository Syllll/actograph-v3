<template>
  <q-btn
    flat
    dense
    no-caps
    no-wrap
    icon="mdi-format-list-bulleted"
    :label="compact ? undefined : t('graphTools.history.button', { count: cursor }, cursor)"
    :aria-label="t('graphTools.history.hint')"
    data-testid="graph-history"
  >
    <!-- Avec libellé, l'infobulle ne ferait que couvrir le menu ouvert. -->
    <q-tooltip v-if="compact">{{ t('graphTools.history.hint') }}</q-tooltip>
    <q-menu v-model="state.open" anchor="bottom left" self="top left" :offset="[0, 4]" max-width="min(380px, 94vw)">
      <div class="history-menu q-py-sm" data-testid="graph-history-menu">
        <div class="q-px-md text-weight-medium">{{ t('graphTools.history.title') }}</div>
        <div class="q-px-md q-pb-xs text-caption text-grey-8" data-testid="graph-history-intro">
          {{ t(entries.length > 0 ? 'graphTools.history.intro' : 'graphTools.history.empty') }}
        </div>
        <q-list v-if="entries.length > 0" dense>
          <q-item
            v-for="row in rows"
            :key="row.id"
            v-close-popup
            :clickable="row.done && canUndo"
            :class="{ 'history-menu__undone': !row.done }"
            :data-testid="`graph-history-entry-${row.number}`"
            @click="undoFrom(row)"
          >
            <q-item-section side top class="text-weight-medium">{{ row.number }}.</q-item-section>
            <q-item-section>
              <q-item-label>{{ row.text }}</q-item-label>
              <q-item-label caption>
                {{ row.time }}<template v-if="!row.done"> · {{ t('graphTools.history.undone') }}</template>
              </q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
        <template v-if="entries.length > 0">
          <q-separator class="q-my-xs" />
          <q-item
            v-close-popup
            clickable
            :disable="!canUndo"
            class="text-negative"
            data-testid="graph-undo-all"
            @click="confirmUndoAll"
          >
            <q-item-section side><q-icon name="mdi-undo" color="negative" size="sm" /></q-item-section>
            <q-item-section>{{ t('graphTools.history.undoAll', { count: cursor }) }}</q-item-section>
          </q-item>
        </template>
      </div>
    </q-menu>
  </q-btn>
</template>

<script lang="ts">
import { computed, defineComponent, reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import { useGraphHistory } from 'src/composables/graph-tools/use-graph-history';
import { useAdjustSummaryText } from 'src/composables/graph-tools/use-adjust-summary-text';
import ReadingsConfirmDialog from 'src/pages/userspace/observation/_components/readings-side/ReadingsConfirmDialog.vue';
import { confirmDialog } from 'src/utils/dialog-promise';
import { trackOpenEditor } from 'src/utils/open-editors';

interface HistoryRow {
  id: string;
  /** Rang de l'action, à partir de 1. */
  number: number;
  text: string;
  time: string;
  /** Faux : action annulée, encore rétablissable. */
  done: boolean;
}

/**
 * Liste des actions faites sur le graphe, la plus récente en haut. Choisir une
 * action l'annule avec celles qui la suivent.
 */
export default defineComponent({
  name: 'HistoryMenu',
  props: {
    /** Bouton sans libellé (fenêtre étroite). */
    compact: { type: Boolean, default: false },
  },
  setup() {
    const { t, locale } = useI18n();
    const { entries, cursor, canUndo, undoTo, undoAll } = useGraphHistory();
    const { summaryText } = useAdjustSummaryText();
    const state = reactive({ open: false });
    trackOpenEditor(() => state.open);

    const rows = computed<HistoryRow[]>(() => entries.value.map((entry, index) => ({
      id: entry.id,
      number: index + 1,
      text: summaryText(entry.label),
      time: new Date(entry.at).toLocaleTimeString(locale.value),
      done: index < cursor.value,
    })).reverse());

    const undoFrom = (row: HistoryRow) => {
      if (row.done) void undoTo(row.number - 1);
    };

    const confirmUndoAll = async () => {
      const count = cursor.value;
      if (count === 0) return;
      const confirmed = await confirmDialog({
        component: ReadingsConfirmDialog,
        componentProps: {
          title: t('graphTools.history.undoAllTitle'),
          message: t('graphTools.history.undoAllMessage', { count }, count),
          okLabel: t('graphTools.history.undoAll', { count }),
          destructive: true,
        },
      });
      if (confirmed) await undoAll();
    };

    return { t, state, entries, cursor, canUndo, rows, undoFrom, confirmUndoAll };
  },
});
</script>

<style scoped lang="scss">
.history-menu {
  width: min(380px, 94vw);

  :deep(.q-item) {
    min-height: 40px;
  }
}

.history-menu__undone {
  color: rgba(0, 0, 0, 0.55);
  text-decoration: line-through;
}
</style>
