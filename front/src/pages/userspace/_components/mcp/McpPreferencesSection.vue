<template>
  <div v-if="state.settings || state.failed" data-testid="mcp-section">
    <q-separator class="q-mb-sm" />
    <q-expansion-item
      dense
      header-class="q-pl-sm q-pr-none text-weight-medium"
      :label="$t('mcp.title')"
      @before-show="methods.onOpen"
    >
      <div class="column q-pt-sm q-pl-sm mcp-section">
        <div v-if="!state.settings" role="alert">
          <p>{{ $t('mcp.loadFailed') }}</p>
          <q-btn outline no-caps :label="$t('mcp.retry')" @click="methods.load" />
        </div>
        <template v-else>
          <p class="q-mb-none">{{ $t('mcp.intro') }}</p>

          <template v-if="!state.settings.entitled">
            <p class="q-mb-none" data-testid="mcp-not-entitled">
              {{ $t(state.settings.entitlementReason === 'unknown' ? 'mcp.statusUnknown' : 'mcp.notEntitled') }}
            </p>
            <q-btn
              v-if="state.settings.enabled"
              outline
              no-caps
              color="negative"
              class="self-start"
              :label="$t('mcp.turnOff')"
              :loading="state.saving"
              data-testid="mcp-turn-off"
              @click="methods.disable"
            />
          </template>
          <template v-else>
            <q-toggle
              :model-value="state.settings.enabled"
              :label="$t('mcp.enable')"
              color="accent"
              class="self-start"
              :disable="state.saving"
              data-testid="mcp-switch"
              @update:model-value="methods.onSwitch"
            />
            <McpDesktopAccess
              v-if="state.settings.enabled && state.settings.desktop"
              :access="state.settings.desktop"
              @refresh="methods.load"
            />
            <!-- Web : les applications connectées prendront place ici. -->
          </template>

          <McpHistory v-if="state.opened" />
        </template>
      </div>
    </q-expansion-item>
  </div>
</template>

<script lang="ts">
import { defineComponent, onMounted, reactive } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { mcpService, type McpSettings } from '@services/mcp/index.service';
import { useMcpActivity } from 'src/composables/use-mcp-activity';
import McpDesktopAccess from './McpDesktopAccess.vue';
import McpHistory from './McpHistory.vue';
import McpWarningDialog from './McpWarningDialog.vue';

export default defineComponent({
  name: 'McpPreferencesSection',
  components: { McpDesktopAccess, McpHistory },
  setup() {
    const $q = useQuasar();
    const { t } = useI18n();
    const activity = useMcpActivity();

    const state = reactive({
      settings: null as McpSettings | null,
      failed: false,
      opened: false,
      saving: false,
    });

    const save = async (change: () => Promise<McpSettings>) => {
      state.saving = true;
      try {
        state.settings = await change();
        activity.setEnabled(state.settings.enabled);
      } catch {
        $q.notify({ type: 'negative', message: t('mcp.saveFailed') });
        await methods.load();
      } finally {
        state.saving = false;
      }
    };

    const methods = {
      async load() {
        try {
          state.settings = await mcpService.settings();
          state.failed = false;
        } catch (error: any) {
          // 404 : fonction absente de ce serveur. 403 : pas pour ce compte.
          const absent = [403, 404].includes(error?.response?.status);
          if (absent) state.settings = null;
          state.failed = !absent;
        }
      },
      async onOpen() {
        state.opened = true;
        if (state.settings?.door !== 'web') return;
        try {
          // Le droit d'activer dépend du statut constaté pour cette session.
          state.settings = await mcpService.visit();
        } catch {
          // Le dernier statut connu reste affiché.
        }
      },
      onSwitch(enabled: boolean) {
        if (!enabled) {
          methods.disable();
          return;
        }
        $q.dialog({ component: McpWarningDialog }).onOk(() => {
          void save(() => mcpService.enable());
        });
      },
      disable() {
        const door = state.settings?.door === 'web' ? 'Web' : 'Desktop';
        $q.dialog({
          title: t('mcp.disable.title'),
          message: t(`mcp.disable.message${door}`),
          cancel: { label: t('mcp.disable.cancel'), flat: true, noCaps: true },
          ok: { label: t('mcp.disable.confirm'), color: 'negative', noCaps: true },
        }).onOk(() => {
          void save(() => mcpService.disable());
        });
      },
    };

    onMounted(methods.load);

    return { state, methods };
  },
});
</script>

<style lang="scss" scoped>
.mcp-section {
  gap: 16px;
  overflow-wrap: anywhere;
}
</style>
