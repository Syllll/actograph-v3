<template>
  <section class="column mcp-connections" data-testid="mcp-connections">
    <div class="text-weight-medium">{{ $t('mcp.connections.title') }}</div>
    <p v-if="state.failed" role="alert" class="q-mb-none">
      {{ $t('mcp.connections.loadFailed') }}
      <q-btn flat dense no-caps :label="$t('mcp.retry')" @click="methods.load" />
    </p>
    <p v-else-if="state.loaded && !state.items.length" class="q-mb-none" data-testid="mcp-no-connection">
      {{ $t('mcp.connections.empty') }}
    </p>

    <article
      v-for="item in state.items"
      :key="item.id"
      :class="['mcp-connections__item', { 'mcp-connections__item--new': item.isNew }]"
      data-testid="mcp-connection"
    >
      <div v-if="item.isNew" class="mcp-connections__new" data-testid="mcp-connection-new">
        {{ $t('mcp.connections.new') }}
      </div>
      <div v-if="item.application.local" class="text-weight-medium">{{ where(item) }}</div>
      <McpRedirectHost v-else :host="item.application.redirectHost" />
      <div v-if="isRecognized(item.application)">
        <q-icon name="verified" color="positive" aria-hidden="true" />
        {{ item.application.name }}, {{ $t('mcp.connections.recognized') }}
      </div>
      <template v-else>
        <div v-if="item.application.name">
          {{ $t('mcp.connections.claims', { name: item.application.name }) }}
        </div>
        <div>
          <q-icon name="warning" color="warning" aria-hidden="true" />
          {{ $t('mcp.connections.unrecognized') }}
        </div>
      </template>
      <div class="text-caption">
        <div>{{ $t('mcp.connections.createdAt', { date: formatDate(item.createdAt) }) }}</div>
        <div>
          {{ item.lastUsedAt
            ? $t('mcp.connections.lastUsedAt', { date: formatDate(item.lastUsedAt) })
            : $t('mcp.connections.neverUsed') }}
        </div>
        <div>{{ $t('mcp.connections.expiresAt', { date: formatDate(item.expiresAt) }) }}</div>
      </div>
      <q-btn
        outline
        dense
        no-caps
        color="negative"
        class="q-mt-sm q-px-sm"
        :label="$t('mcp.connections.cut')"
        :aria-label="$t('mcp.connections.cutLabel', { where: where(item) })"
        :loading="state.cutting === item.id"
        :disable="state.cutting !== null"
        data-testid="mcp-cut"
        @click="methods.ask(item)"
      />
    </article>

    <div>
      <div>{{ $t('mcp.connections.address') }}</div>
      <div class="row no-wrap items-center">
        <code class="col" data-testid="mcp-address">{{ address }}</code>
        <q-btn
          flat
          round
          dense
          icon="content_copy"
          :aria-label="$t('mcp.copy')"
          data-testid="mcp-copy-address"
          @click="methods.copyAddress"
        />
      </div>
    </div>
  </section>
</template>

<script lang="ts">
import { defineComponent, onBeforeUnmount, onMounted, reactive, watch } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { mcpService, type McpWebConnection } from '@services/mcp/index.service';
import { externalChangeRevision } from 'src/utils/observation-mutation-guard';
import { isRecognized, redirectHostText } from 'src/utils/redirect-host';
import McpRedirectHost from './McpRedirectHost.vue';

/** Web : applications qui ont reçu un accès, et l'adresse à donner aux autres. */
export default defineComponent({
  name: 'McpConnections',
  components: { McpRedirectHost },
  setup() {
    const $q = useQuasar();
    const { t, locale } = useI18n();
    const address = mcpService.webAddress();

    const state = reactive({
      items: [] as McpWebConnection[],
      loaded: false,
      failed: false,
      cutting: null as number | null,
    });

    // Pas « cet appareil » : la liste peut être lue depuis un autre appareil.
    const where = ({ application }: McpWebConnection) =>
      application.local ? t('mcp.connections.local') : redirectHostText(application.redirectHost);

    let generation = 0;
    const cut = async (id: number) => {
      state.cutting = id;
      try {
        await mcpService.disconnect(id);
      } catch (error: any) {
        // 404 : déjà coupée ou expirée, le résultat voulu est atteint.
        if (error?.response?.status !== 404) {
          $q.notify({ type: 'negative', message: t('mcp.connections.cutFailed') });
          return;
        }
      } finally {
        state.cutting = null;
      }
      // Une liste demandée avant la coupure la montrerait encore.
      generation += 1;
      // Sans relire la liste, qui perdrait les marques « Nouvelle connexion ».
      state.items = state.items.filter((item) => item.id !== id);
      $q.notify({ type: 'positive', message: t('mcp.connections.cutDone') });
    };

    const methods = {
      async load() {
        const current = ++generation;
        try {
          const items = await mcpService.connections();
          if (current !== generation) return;
          state.items = items;
          state.loaded = true;
          state.failed = false;
        } catch {
          if (current === generation) state.failed = true;
        }
      },
      ask(item: McpWebConnection) {
        $q.dialog({
          title: t('mcp.connections.cutTitle'),
          message: t('mcp.connections.cutMessage', { where: where(item) }),
          cancel: { label: t('mcp.disable.cancel'), flat: true, noCaps: true },
          ok: { label: t('mcp.connections.cut'), color: 'negative', noCaps: true },
        }).onOk(() => { void cut(item.id); });
      },
      async copyAddress() {
        try {
          await copyToClipboard(address);
          $q.notify({ type: 'positive', message: t('mcp.copied') });
        } catch {
          $q.notify({ type: 'negative', message: t('mcp.copyFailed') });
        }
      },
    };

    const formatDate = (at: number) => new Date(at).toLocaleString(locale.value, {
      dateStyle: 'short',
      timeStyle: 'short',
    });

    // L'accord se donne dans un autre onglet : la liste a pu changer au retour ici.
    const onVisibility = () => { if (!document.hidden) void methods.load(); };
    watch(externalChangeRevision, () => { void methods.load(); });
    onMounted(() => {
      document.addEventListener('visibilitychange', onVisibility);
      return methods.load();
    });
    onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibility));

    return { state, address, isRecognized, where, methods, formatDate };
  },
});
</script>

<style lang="scss" scoped>
.mcp-connections {
  gap: 12px;

  &__item {
    padding: 12px;
    border: 1px solid var(--button-rest-bg);
    border-radius: 8px;

    &--new {
      border: 2px solid var(--accent-strong);
    }
  }

  &__new {
    width: fit-content;
    margin-bottom: 4px;
    padding: 2px 8px;
    border-radius: 4px;
    background: var(--accent-strong);
    color: white;
    font-size: 0.75rem;
    font-weight: 600;
  }

  code {
    overflow-wrap: anywhere;
    user-select: text;
  }
}
</style>
