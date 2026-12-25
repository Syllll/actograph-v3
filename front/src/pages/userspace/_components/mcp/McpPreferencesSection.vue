<template>
  <div v-if="state.settings || state.failed" ref="root" data-testid="mcp-section">
    <q-separator class="q-mb-sm" />
    <q-expansion-item
      dense
      :default-opened="initiallyOpen"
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
            <p class="q-mb-none">{{ $t('mcp.intro') }}</p>
            <ul class="mcp-section__examples">
              <li v-for="(icon, example) in examples" :key="example">
                <q-icon :name="icon" size="20px" aria-hidden="true" />
                <span>{{ $t(`mcp.examples.${example}`) }}</span>
              </li>
            </ul>
            <p class="q-mb-none">{{ $t('mcp.control') }}</p>
            <q-toggle
              :model-value="state.settings.enabled"
              :label="$t('mcp.enable')"
              color="accent"
              class="self-start"
              :disable="state.saving"
              data-testid="mcp-switch"
              @update:model-value="methods.onSwitch"
            />
            <p
              v-if="state.settings.enabled && state.settings.access === 'student'"
              class="q-mb-none text-caption"
              data-testid="mcp-student"
            >
              {{ $t('mcp.studentNotice') }}
            </p>
            <McpDesktopAccess
              v-if="state.settings.enabled && state.settings.desktop"
              :access="state.settings.desktop"
              @refresh="methods.load"
            />
            <McpConnections
              v-if="state.opened && state.settings.enabled && state.settings.door === 'web'"
            />
          </template>

          <!-- Une licence perdue laisse annuler ce que l'IA a fait. -->
          <McpHistory
            v-if="state.opened && (state.settings.entitled || state.settings.enabledAt !== null)"
          />
        </template>
      </div>
    </q-expansion-item>
  </div>
</template>

<script lang="ts">
import { defineComponent, nextTick, onMounted, reactive, ref } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { mcpService, type McpSettings } from '@services/mcp/index.service';
import { useMcpActivity } from 'src/composables/use-mcp-activity';
import { rememberMcpPreferences } from 'src/platform/mcp-preferences-return';
import { useMcpSignInAgain } from 'src/composables/use-mcp-sign-in-again';
import McpConnections from './McpConnections.vue';
import McpDesktopAccess from './McpDesktopAccess.vue';
import McpHistory from './McpHistory.vue';
import McpWarningDialog from './McpWarningDialog.vue';

/** Ce que l'on peut demander, avec son icône. */
const examples = {
  tidy: 'mdi-auto-fix',
  protocol: 'mdi-flask-outline',
  results: 'mdi-chart-timeline-variant',
};

/** Null si ce serveur n'offre pas la fonction. */
const present = (settings: McpSettings | null) =>
  (settings && settings.available !== false ? settings : null);

export default defineComponent({
  name: 'McpPreferencesSection',
  components: { McpConnections, McpDesktopAccess, McpHistory },
  props: {
    initiallyOpen: { type: Boolean, default: false },
  },
  setup(props) {
    const $q = useQuasar();
    const { t } = useI18n();
    const activity = useMcpActivity();
    const signInAgain = useMcpSignInAgain();
    const root = ref<HTMLElement | null>(null);

    const state = reactive({
      settings: null as McpSettings | null,
      failed: false,
      opened: false,
      saving: false,
    });

    const askSignIn = () => {
      $q.dialog({
        title: t('mcp.signInAgain.title'),
        message: t('mcp.signInAgain.message'),
        cancel: { label: t('dialogs.cancel'), flat: true, noCaps: true },
        ok: { label: t('mcp.signInAgain.action'), color: 'accent-strong', noCaps: true },
      }).onOk(() => { void signInAgain(rememberMcpPreferences); });
    };

    const save = async (change: () => Promise<McpSettings>) => {
      state.saving = true;
      try {
        state.settings = await change();
        activity.setEnabled(state.settings.enabled);
      } catch (error: any) {
        if (error?.response?.data?.code === 'MCP_LOGIN_TOO_OLD') {
          askSignIn();
          return;
        }
        $q.notify({ type: 'negative', message: t('mcp.saveFailed') });
        await methods.load();
      } finally {
        state.saving = false;
      }
    };

    const methods = {
      async load() {
        try {
          state.settings = present(await mcpService.settings());
          state.failed = false;
        } catch (error: any) {
          // 404 : fonction absente de ce serveur. 403 : pas pour ce compte.
          const absent = [403, 404].includes(error?.response?.status);
          if (absent) state.settings = null;
          // Ne rien montrer de cassé à qui ne s'en est jamais servi.
          state.failed = !absent && activity.state.enabled;
        }
      },
      async onOpen() {
        state.opened = true;
        if (state.settings?.door !== 'web') return;
        try {
          // Le droit d'activer dépend du statut constaté pour cette session.
          state.settings = present(await mcpService.visit());
        } catch {
          // Le dernier statut connu reste affiché.
        }
      },
      onSwitch(enabled: boolean) {
        if (!enabled) {
          methods.disable();
          return;
        }
        $q.dialog({
          component: McpWarningDialog,
          componentProps: { student: state.settings?.access === 'student' },
        }).onOk(() => {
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

    onMounted(async () => {
      await methods.load();
      if (!props.initiallyOpen || !state.settings) return;
      await methods.onOpen();
      await nextTick();
      root.value?.scrollIntoView?.({ block: 'start' });
    });

    return { root, state, examples, methods };
  },
});
</script>

<style lang="scss" scoped>
.mcp-section {
  gap: 16px;
  overflow-wrap: anywhere;

  &__examples {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;

    li {
      display: flex;
      align-items: flex-start;
      gap: 10px;
    }

    .q-icon {
      flex: none;
      color: var(--accent-text);
    }
  }
}
</style>
