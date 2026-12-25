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
    <p class="q-mb-none text-caption" data-testid="mcp-history-keep">{{ $t('mcp.history.keep') }}</p>
    <div v-if="state.lost" role="status" class="mcp-history__lost" data-testid="mcp-undo-lost">
      <q-icon name="info" size="20px" aria-hidden="true" />
      <span>{{ $t(`mcp.history.${state.lost}`) }} {{ $t('mcp.history.undoneHere') }}</span>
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
            {{ actionLabel(item) }} {{ author(item) }}, {{ formatDate(item.createdAt) }}
            <strong v-if="item.status === 'undone'">{{ $t('mcp.history.status.undone') }}</strong>
          </q-item-label>
          <q-item-label v-if="blocked(item) === 'expired'" class="text-caption" data-testid="mcp-expired">
            {{ $t('mcp.history.blocked.expired') }}
          </q-item-label>
          <details class="text-caption">
            <summary>{{ $t('mcp.history.detail') }}</summary>
            <div v-if="blocked(item) === 'later'" data-testid="mcp-later">
              {{ $t('mcp.history.blocked.later') }}
            </div>
            <div v-if="item.protocolBasis" class="q-mb-xs" data-testid="mcp-protocol-basis">
              {{ $t(`mcp.history.protocol.${item.protocolBasis.source}`) }}
              <div v-if="item.protocolBasis.goal">
                {{ $t('mcp.history.protocol.goal') }} {{ item.protocolBasis.goal }}
              </div>
              <template v-if="item.protocolBasis.hypotheses">
                {{ $t('mcp.history.protocol.hypotheses') }}
                <ul class="q-my-none">
                  <li v-for="(hypothesis, index) in item.protocolBasis.hypotheses" :key="index">{{ hypothesis }}</li>
                </ul>
              </template>
            </div>
            <!-- Rédigé pour l'IA, en anglais. -->
            <div>{{ $t('mcp.history.summary') }} <span lang="en">{{ item.summary }}</span></div>
          </details>
          <div v-if="item.canUndo && restores(item)" class="q-mt-xs">
            <q-btn v-bind="undoButton(item)" @click="methods.undo(item)" />
          </div>
        </q-item-section>
        <q-item-section v-if="item.canUndo && !restores(item)" side>
          <q-btn v-bind="undoButton(item)" @click="methods.undo(item)" />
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
import { undoneMessage } from 'src/utils/mcp-undone';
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
      /** Ce que la dernière annulation a défait en plus, à dire tant qu'on est là. */
      lost: null as string | null,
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
      async undo(item: McpIntervention, includeLater = false) {
        const { id } = item;
        state.undoing = id;
        state.lost = null;
        try {
          const message = undoneMessage([await activity.undo(id, includeLater)]);
          if (message !== 'undone') state.lost = message;
          $q.notify({
            type: 'positive',
            message: t(`mcp.history.${restores(item) ? 'restored' : 'undone'}`),
          });
        } catch (error: any) {
          const code = error?.response?.data?.code;
          if (code === 'LATER_INTERVENTIONS' && !includeLater) {
            methods.confirmLater(item);
            return;
          }
          const reason = KNOWN_ERRORS.includes(code) ? code : 'other';
          $q.notify({ type: 'negative', message: t(`mcp.history.errors.${reason}`) });
          void methods.load();
        } finally {
          state.undoing = null;
        }
      },
      confirmLater(item: McpIntervention) {
        $q.dialog({
          title: t('mcp.history.laterTitle'),
          message: t('mcp.history.laterMessage'),
          cancel: { label: t('mcp.history.laterCancel'), flat: true, noCaps: true },
          ok: { label: t('mcp.history.laterConfirm'), color: 'negative', noCaps: true },
        })
          .onOk(() => { void methods.undo(item, true); })
          .onCancel(() => { void methods.load(); });
      },
    };

    const actionLabel = ({ tool, kind }: McpIntervention) => {
      if (kind !== 'undo' && KNOWN_TOOLS.includes(tool)) return t(`mcp.history.tools.${tool}`);
      return t(`mcp.history.kinds.${kind}`);
    };

    /** Annuler une suppression, c'est restaurer la chronique. */
    const restores = ({ kind }: McpIntervention) => kind === 'delete';

    /** Les annulations de l'utilisateur sont inscrites au nom de l'application. */
    const author = ({ clientName }: McpIntervention) => (clientName === 'ActoGraph'
      ? t('mcp.history.byYou')
      : t('mcp.history.by', { name: clientName }));

    /** Pourquoi une ligne n'a pas de bouton, quand elle ne le dit pas elle-même. */
    const blocked = (item: McpIntervention): 'later' | 'expired' | null => {
      if (item.canUndo || item.status === 'undone' || item.observationName === null) return null;
      const later = state.items.some((other) => other.observationId === item.observationId
        && other.id > item.id && other.status === 'done' && other.kind !== 'undo');
      return later ? 'later' : 'expired';
    };

    const undoButton = (item: McpIntervention) => ({
      outline: true,
      dense: true,
      noCaps: true,
      class: 'q-px-sm',
      label: t(restores(item) ? 'mcp.history.restore' : 'mcp.undo'),
      'aria-label': restores(item)
        ? t('mcp.history.restoreLabel', { name: item.observationName ?? '' })
        : t('mcp.history.undoLabel', { action: actionLabel(item) }),
      loading: state.undoing === item.id,
      disable: state.undoing !== null,
      'data-testid': 'mcp-undo',
    });

    const formatDate = (at: number) => new Date(at).toLocaleString(locale.value, {
      dateStyle: 'short',
      timeStyle: 'short',
    });

    // Avancé par toute annulation, et par l'IA pendant que la liste est affichée.
    watch(externalChangeRevision, () => { void methods.load(); });
    onMounted(methods.load);

    return { state, methods, actionLabel, author, blocked, restores, undoButton, formatDate };
  },
});
</script>

<style lang="scss" scoped>
.mcp-history__lost {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 8px 0;
  padding: 10px;
  border-radius: 8px;
  background: var(--notice-bg);
  color: var(--notice-text);

  .q-icon {
    flex: none;
  }
}

.mcp-history {
  max-height: 320px;
  overflow-y: auto;

  summary {
    width: fit-content;
    padding: 8px 0;
    cursor: pointer;
    text-decoration: underline;
  }

  // Quasar grise ce côté de la ligne : le bouton paraîtrait inactif.
  :deep(.q-item__section--side) {
    color: inherit;
  }
}
</style>
