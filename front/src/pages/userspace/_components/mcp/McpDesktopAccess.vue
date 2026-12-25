<template>
  <div class="column mcp-access">
    <div role="status" data-testid="mcp-status">
      <template v-if="access.error">
        <q-icon name="error" color="negative" /> {{ $t(`mcp.desktop.errors.${access.error}`) }}
      </template>
      <template v-else-if="access.listening">
        <q-icon name="check_circle" color="positive" /> {{ $t('mcp.desktop.listening') }}
      </template>
      <template v-else>{{ $t('mcp.desktop.stopped') }}</template>
      <div v-if="access.error || !access.listening">
        <q-btn
          flat
          dense
          no-caps
          icon="refresh"
          :label="$t('mcp.desktop.refresh')"
          @click="$emit('refresh')"
        />
      </div>
    </div>

    <div class="column mcp-access__key">
      <p class="q-mb-none">
        <template v-if="access.key">
          {{ $t('mcp.desktop.keyCreated', { date: formatDate(access.key.createdAt) }) }}
          {{ access.key.lastUsedAt
            ? $t('mcp.desktop.keyUsed', { date: formatDate(access.key.lastUsedAt) })
            : $t('mcp.desktop.keyUnused') }}
        </template>
        <template v-else>{{ $t('mcp.desktop.noKey') }}</template>
      </p>
      <q-btn
        no-caps
        :outline="!!access.key"
        :class="['self-start', access.key ? '' : 'bg-accent-strong text-white']"
        :label="$t(access.key ? 'mcp.desktop.newKey' : 'mcp.desktop.createKey')"
        :loading="state.creating"
        data-testid="mcp-create-key"
        @click="methods.askKey"
      />
      <div v-if="state.key" class="mcp-access__secret" data-testid="mcp-key">
        <div class="text-weight-medium">{{ $t('mcp.desktop.keyLabel') }}</div>
        <code>{{ state.key }}</code>
        <div>{{ $t('mcp.desktop.keyOnce') }}</div>
        <q-btn
          flat
          dense
          no-caps
          icon="content_copy"
          :label="$t('mcp.copy')"
          @click="methods.copy(state.key)"
        />
      </div>
    </div>

    <div v-if="access.key || state.key" class="column mcp-access__key">
      <div class="text-weight-medium">{{ $t('mcp.desktop.configTitle') }}</div>
      <p v-if="state.launchFailed" role="alert" class="q-mb-none">
        {{ $t('mcp.desktop.configFailed') }}
        <q-btn flat dense no-caps :label="$t('mcp.retry')" @click="methods.loadLaunch" />
      </p>
      <template v-else-if="block">
        <p class="q-mb-none">{{ $t('mcp.desktop.anyClient') }}</p>
        <q-select
          v-model="state.client"
          outlined
          dense
          emit-value
          map-options
          :options="clientOptions"
          :label="$t('mcp.desktop.client')"
        />
        <p class="q-mb-none">
          {{ $t(`mcp.desktop.hints.${block.id}`) }}
          <template v-if="block.language === 'json'">
            {{ $t('mcp.desktop.merge', { name: serverName }) }}
          </template>
        </p>
        <p v-if="!state.key" class="q-mb-none">
          {{ $t('mcp.desktop.configWithoutKey', { placeholder: $t('mcp.desktop.keyPlaceholder') }) }}
        </p>
        <dl v-if="block.language === 'fields'" class="mcp-access__fields" data-testid="mcp-fields">
          <div v-for="field in block.fields" :key="field.name" class="row no-wrap items-center">
            <div class="col">
              <dt class="text-caption">{{ fieldLabel(field.name) }}</dt>
              <dd><code>{{ field.value }}</code></dd>
            </div>
            <q-btn
              flat
              round
              dense
              icon="content_copy"
              :aria-label="`${$t('mcp.copy')} : ${fieldLabel(field.name)}`"
              @click="methods.copy(field.value)"
            />
          </div>
        </dl>
        <template v-else>
          <pre data-testid="mcp-config" tabindex="0">{{ block.text }}</pre>
          <q-btn
            outline
            no-caps
            class="self-start"
            icon="content_copy"
            :label="$t('mcp.copy')"
            data-testid="mcp-copy-config"
            @click="methods.copy(block.text)"
          />
        </template>
      </template>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, PropType, reactive } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { mcpService, type McpDesktopAccess, type McpLaunch } from '@services/mcp/index.service';
import {
  buildMcpClientBlocks,
  MCP_SERVER_NAME,
  type McpClientId,
} from 'src/utils/mcp-client-config';

export default defineComponent({
  name: 'McpDesktopAccess',
  props: {
    access: { type: Object as PropType<McpDesktopAccess>, required: true },
  },
  emits: ['refresh'],
  setup(props, { emit }) {
    const $q = useQuasar();
    const { t, locale } = useI18n();

    const state = reactive({
      /** Connue seulement juste après sa création, le temps de cet écran. */
      key: null as string | null,
      creating: false,
      launch: null as McpLaunch | null,
      launchFailed: false,
      client: 'claude-desktop' as McpClientId,
    });

    const blocks = computed(() => state.launch
      ? buildMcpClientBlocks({
        ...state.launch,
        endpointFile: props.access.endpointFile,
        key: state.key ?? t('mcp.desktop.keyPlaceholder'),
      })
      : []);
    const block = computed(() => blocks.value.find(({ id }) => id === state.client));
    const clientOptions = computed(() =>
      blocks.value.map((item) => ({
        value: item.id,
        label: 'label' in item ? item.label : t('mcp.desktop.otherClient'),
      })));
    /** Une variable d'environnement garde son nom exact, à recopier tel quel. */
    const fieldLabel = (name: string) => name === 'command' || name === 'argument'
      ? t(`mcp.desktop.fields.${name}`)
      : t('mcp.desktop.fields.variable', { name });

    const createKey = async () => {
      state.creating = true;
      try {
        state.key = (await mcpService.createDesktopKey()).key;
        emit('refresh');
      } catch {
        $q.notify({ type: 'negative', message: t('mcp.desktop.keyFailed') });
      } finally {
        state.creating = false;
      }
    };

    const methods = {
      async loadLaunch() {
        state.launch = await mcpService.launch().catch(() => null);
        state.launchFailed = !state.launch;
      },
      askKey() {
        if (!props.access.key) {
          void createKey();
          return;
        }
        $q.dialog({
          title: t('mcp.desktop.newKeyTitle'),
          message: t('mcp.desktop.newKeyMessage'),
          cancel: { label: t('dialogs.cancel'), flat: true, noCaps: true },
          ok: { label: t('mcp.desktop.newKey'), color: 'negative', noCaps: true },
        }).onOk(() => { void createKey(); });
      },
      async copy(text: string) {
        try {
          await copyToClipboard(text);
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

    onMounted(methods.loadLaunch);

    return { state, block, clientOptions, fieldLabel, methods, formatDate, serverName: MCP_SERVER_NAME };
  },
});
</script>

<style lang="scss" scoped>
.mcp-access {
  gap: 16px;

  &__key {
    gap: 8px;
  }

  &__secret {
    padding: 12px;
    border: 1px solid var(--accent-strong);
    border-radius: 8px;
  }

  &__fields {
    margin: 0;

    > div {
      gap: 8px;
      padding: 8px 0;
      border-top: 1px solid var(--button-rest-bg);
    }

    dd {
      margin: 0;
    }
  }

  code,
  pre {
    overflow-wrap: anywhere;
    user-select: text;
  }

  pre {
    margin: 0;
    padding: 12px;
    max-height: 240px;
    overflow: auto;
    border-radius: 8px;
    background: var(--button-rest-bg);
    font-size: 0.75rem;
    white-space: pre-wrap;
  }
}
</style>
