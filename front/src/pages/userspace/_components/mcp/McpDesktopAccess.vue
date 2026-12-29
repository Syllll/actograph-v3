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
      <p v-else-if="issue === 'translocated'" role="alert" class="q-mb-none" data-testid="mcp-move-first">
        {{ $t('mcp.desktop.issues.translocated') }}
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
        <p v-if="issue" role="alert" class="q-mb-none" data-testid="mcp-launch-issue">
          {{ $t(`mcp.desktop.issues.${issue}`) }}
        </p>
        <p v-if="state.launch?.platform === 'darwin'" class="q-mb-none" data-testid="mcp-moved">
          {{ $t('mcp.desktop.moved') }}
        </p>
        <div v-if="state.launch?.standalone && !state.key && block.language === 'json'">
          <p class="q-mb-xs">{{ $t('mcp.desktop.windowsUpdate') }}</p>
          <code>{{ jsonCommand }}</code>
          <q-btn
            flat
            dense
            no-caps
            icon="content_copy"
            :label="$t('mcp.desktop.copyCommand')"
            data-testid="mcp-copy-command"
            @click="methods.copy(jsonCommand)"
          />
        </div>
        <!-- Sans la clé, un bloc copié ne marcherait pas : rien à copier d'ici là. -->
        <template v-if="!state.key">
          <p role="alert" class="q-mb-none" data-testid="mcp-incomplete">
            <q-icon name="warning" color="warning" /> {{ $t('mcp.desktop.configWithoutKey') }}
          </p>
          <q-btn
            outline
            no-caps
            class="self-start"
            :label="$t('mcp.desktop.newKeyForConfig')"
            :loading="state.creating"
            data-testid="mcp-new-key-for-config"
            @click="methods.askKey"
          />
        </template>
        <dl v-if="block.language === 'fields'" class="mcp-access__fields" data-testid="mcp-fields">
          <div v-for="field in block.fields" :key="field.name" class="row no-wrap items-center">
            <div class="col">
              <dt class="text-caption">{{ fieldLabel(field.name) }}</dt>
              <dd><code>{{ field.value }}</code></dd>
            </div>
            <q-btn
              v-if="state.key || field.name !== keyVariable"
              flat
              round
              dense
              icon="content_copy"
              :aria-label="`${$t('mcp.copy')} : ${fieldLabel(field.name)}`"
              @click="methods.copy(field.value)"
            />
          </div>
        </dl>
        <template v-for="item in texts" v-else :key="item.text">
          <div v-if="item.shell" class="text-weight-medium">
            {{ $t(`mcp.desktop.shells.${item.shell}`) }}
          </div>
          <pre data-testid="mcp-config" tabindex="0">{{ item.text }}</pre>
          <q-btn
            v-if="state.key"
            outline
            no-caps
            class="self-start"
            icon="content_copy"
            :label="$t('mcp.copy')"
            :aria-label="item.shell && `${$t('mcp.copy')} : ${$t(`mcp.desktop.shells.${item.shell}`)}`"
            data-testid="mcp-copy-config"
            @click="methods.copy(item.text)"
          />
        </template>
      </template>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, PropType, reactive, watch } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { mcpService, type McpDesktopAccess, type McpLaunch } from '@services/mcp/index.service';
import {
  buildMcpClientBlocks,
  MCP_KEY_VARIABLE,
  MCP_SERVER_NAME,
  type McpClientId,
  type McpShell,
} from 'src/utils/mcp-client-config';

/** `issue` : la commande ne durera pas, ou marchera mal (`src-electron/mcp-launch.ts`). */
type Launch = McpLaunch & { issue?: 'translocated' | 'extracted' };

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
      launch: null as Launch | null,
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
    const issue = computed(() => state.launch?.issue);
    /** Textes à copier ; le terminal n'est nommé que s'il faut choisir. */
    const texts = computed((): { text: string; shell?: McpShell }[] => {
      if (!block.value || block.value.language === 'fields') return [];
      if (block.value.language === 'json') return [{ text: block.value.text }];
      const { commands } = block.value;
      return commands.length > 1 ? commands : [{ text: commands[0].text }];
    });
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

    // A user who only opens Preferences does not need a local copy of Node.
    watch(() => !!(props.access.key || state.key), (hasKey) => {
      if (hasKey) void methods.loadLaunch();
    }, { immediate: true });

    return {
      state,
      block,
      issue,
      texts,
      clientOptions,
      jsonCommand: computed(() => JSON.stringify(state.launch?.command ?? '')),
      fieldLabel,
      methods,
      formatDate,
      serverName: MCP_SERVER_NAME,
      keyVariable: MCP_KEY_VARIABLE,
    };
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
      border-top: 1px solid var(--line);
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
