<template>
  <section>
    <div class="row items-center justify-between">
      <div class="text-weight-medium">{{ $t('mcp.history.title') }}</div>
      <q-btn
        flat
        dense
        no-caps
        icon="refresh"
        :label="$t('mcp.history.refresh')"
        :loading="state.loading"
        @click="methods.load"
      />
    </div>
    <p v-if="state.failed" role="alert" class="q-mb-none">{{ $t('mcp.history.loadFailed') }}</p>
    <p v-else-if="state.loaded && !state.items.length" class="q-mb-none">
      {{ $t('mcp.history.empty') }}
    </p>
    <q-list separator class="mcp-history">
      <q-item v-for="item in state.items" :key="item.id" class="q-px-none" data-testid="mcp-intervention">
        <q-item-section>
          <q-item-label>{{ item.observationName ?? $t('mcp.history.deletedChronicle') }}</q-item-label>
          <q-item-label class="text-caption">
            {{ actionLabel(item) }}, {{ formatDate(item.createdAt) }}
            <strong v-if="item.status === 'undone'">{{ $t('mcp.history.status.undone') }}</strong>
          </q-item-label>
          <!-- Rédigé pour l'IA, en anglais. -->
          <q-item-label class="text-caption mcp-history__summary" lang="en">{{ item.summary }}</q-item-label>
        </q-item-section>
        <q-item-section v-if="item.canUndo" side>
          <q-btn
            outline
            dense
            no-caps
            class="q-px-sm"
            :label="$t('mcp.undo')"
            :aria-label="$t('mcp.history.undoLabel', { action: actionLabel(item) })"
            :loading="state.undoing === item.id"
            :disable="state.undoing !== null"
            data-testid="mcp-undo"
            @click="methods.undo(item.id)"
          />
        </q-item-section>
      </q-item>
    </q-list>
  </section>
</template>

<script lang="ts">
import { defineComponent, onMounted, reactive, watch } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import messages from 'src/i18n/fr/mcp';
import { mcpService, type McpIntervention } from '@services/mcp/index.service';
import { useMcpActivity } from 'src/composables/use-mcp-activity';
import { externalChangeRevision } from 'src/utils/observation-mutation-guard';

const KNOWN_ERRORS = [
  'RECORDING_IN_PROGRESS',
  'UNDO_EXPIRED',
  'ALREADY_UNDONE',
  'CHRONICLE_QUOTA_REACHED',
];

/** Outils qui ont un libellé ; pour un outil plus récent, le genre de changement suffit. */
const KNOWN_TOOLS = Object.keys(messages.history.tools);

export default defineComponent({
  name: 'McpHistory',
  setup() {
    const $q = useQuasar();
    const { t, locale } = useI18n();
    const activity = useMcpActivity();

    const state = reactive({
      items: [] as McpIntervention[],
      loading: false,
      loaded: false,
      failed: false,
      undoing: null as number | null,
    });

    let generation = 0;
    const methods = {
      async load() {
        const current = ++generation;
        state.loading = true;
        try {
          const items = await mcpService.interventions();
          if (current !== generation) return;
          state.items = items;
          state.loaded = true;
          state.failed = false;
        } catch {
          if (current === generation) state.failed = true;
        } finally {
          if (current === generation) state.loading = false;
        }
      },
      async undo(id: number, includeLater = false) {
        state.undoing = id;
        try {
          const { overwroteManualWork } = await activity.undo(id, includeLater);
          $q.notify(overwroteManualWork
            ? { type: 'warning', message: t('mcp.history.undoneManual'), timeout: 10000 }
            : { type: 'positive', message: t('mcp.history.undone') });
        } catch (error: any) {
          const code = error?.response?.data?.code;
          if (code === 'LATER_INTERVENTIONS' && !includeLater) {
            methods.confirmLater(id);
            return;
          }
          const reason = KNOWN_ERRORS.includes(code) ? code : 'other';
          $q.notify({ type: 'negative', message: t(`mcp.history.errors.${reason}`) });
          void methods.load();
        } finally {
          state.undoing = null;
        }
      },
      confirmLater(id: number) {
        $q.dialog({
          title: t('mcp.history.laterTitle'),
          message: t('mcp.history.laterMessage'),
          cancel: { label: t('mcp.history.laterCancel'), flat: true, noCaps: true },
          ok: { label: t('mcp.history.laterConfirm'), color: 'negative', noCaps: true },
        })
          .onOk(() => { void methods.undo(id, true); })
          .onCancel(() => { void methods.load(); });
      },
    };

    const actionLabel = ({ tool, kind }: McpIntervention) => {
      if (kind !== 'undo' && KNOWN_TOOLS.includes(tool)) return t(`mcp.history.tools.${tool}`);
      return t(`mcp.history.kinds.${kind}`);
    };

    const formatDate = (at: number) => new Date(at).toLocaleString(locale.value, {
      dateStyle: 'short',
      timeStyle: 'short',
    });

    // Avancé par toute annulation, et par l'IA pendant que la liste est affichée.
    watch(externalChangeRevision, () => { void methods.load(); });
    onMounted(methods.load);

    return { state, methods, actionLabel, formatDate };
  },
});
</script>

<style lang="scss" scoped>
.mcp-history {
  max-height: 320px;
  overflow-y: auto;

  &__summary {
    opacity: 0.7;
  }

  // Quasar grise ce côté de la ligne : le bouton paraîtrait inactif.
  :deep(.q-item__section--side) {
    color: inherit;
  }
}
</style>
