<template>
  <DPage>
    <div class="connect column items-center q-pa-md">
      <DCard class="connect__card" card-class="bg-secondary">
        <div class="column connect__content" aria-live="polite">
          <div class="text-weight-bold">ActoGraph</div>

          <div v-if="state.phase === 'loading'" role="status" class="row items-center q-gutter-sm">
            <q-spinner size="24px" /> <span>{{ $t('mcp.connect.loading') }}</span>
          </div>

          <template v-else-if="state.phase === 'failed'">
            <p role="alert">{{ $t('mcp.connect.loadFailed') }}</p>
            <q-btn outline no-caps class="self-start" :label="$t('mcp.retry')" @click="methods.load" />
          </template>

          <template v-else-if="state.phase === 'invalid'">
            <h1 data-testid="connect-invalid">{{ $t('mcp.connect.invalidTitle') }}</h1>
            <p>{{ $t('mcp.connect.invalid') }}</p>
          </template>

          <template v-else-if="state.phase === 'approved' || state.phase === 'denied'">
            <h1 data-testid="connect-done">{{ $t(`mcp.connect.${state.phase}`) }}</h1>
            <p>{{ $t('mcp.connect.goBack') }}</p>
          </template>

          <template v-else>
            <h1>{{ $t('mcp.connect.title') }}</h1>

            <section v-if="application">
              <div>{{ $t('mcp.connect.destination') }}</div>
              <div class="connect__destination" data-testid="connect-destination">
                <template v-if="application.local">{{ $t('mcp.connect.local') }}</template>
                <McpRedirectHost v-else :host="application.redirectHost" />
              </div>
              <details>
                <summary>{{ $t('mcp.connect.details') }}</summary>
                <code data-testid="connect-uri">{{ application.redirectUri }}</code>
                <template v-if="application.metadataUrl">
                  <div>{{ $t('mcp.connect.metadata') }}</div>
                  <code>{{ application.metadataUrl }}</code>
                </template>
              </details>
            </section>

            <section v-if="application" data-testid="connect-identity">
              <div v-if="recognized" class="row items-center connect__recognized">
                <strong>{{ application.name }}</strong>
                <span>
                  <q-icon name="verified" color="positive" size="20px" aria-hidden="true" />
                  {{ $t('mcp.connect.recognized') }}
                </span>
              </div>
              <template v-else>
                <p v-if="application.name" class="connect__claims">
                  {{ $t('mcp.connect.claims', { name: application.name }) }}
                </p>
                <div class="connect__warning" data-testid="connect-unrecognized">
                  <q-icon name="warning" size="24px" aria-hidden="true" />
                  <span>{{ $t('mcp.connect.unrecognized') }}</span>
                </div>
              </template>
            </section>

            <section v-if="state.view">
              <div>{{ $t('mcp.connect.account') }}</div>
              <strong data-testid="connect-account">{{ state.view.account.username }}</strong>
              <div>
                <q-btn
                  flat
                  dense
                  no-caps
                  class="connect__switch"
                  :label="$t('mcp.connect.switchAccount')"
                  :disable="busy"
                  data-testid="connect-switch"
                  @click="methods.signInAgain"
                />
              </div>
            </section>

            <section v-if="state.blocker" class="connect__blocker" data-testid="connect-blocker">
              <template v-if="state.blocker === 'login-too-old'">
                <strong>{{ $t('mcp.signInAgain.title') }}</strong>
                <p>{{ $t('mcp.connect.loginTooOld') }}</p>
                <q-btn
                  unelevated
                  no-caps
                  class="bg-accent-strong text-white"
                  :label="$t('mcp.signInAgain.action')"
                  :loading="busy"
                  data-testid="connect-sign-in-again"
                  @click="methods.signInAgain"
                />
              </template>
              <p v-else>
                {{ $t(state.blocker === 'disabled' ? 'mcp.connect.disabled' : 'mcp.notEntitled') }}
              </p>
            </section>

            <template v-else>
              <!-- Seul avertissement sur le web, où la fonction est allumée d'avance. -->
              <section>
                <div class="text-weight-medium">{{ $t('mcp.connect.meaning.title') }}</div>
                <ul>
                  <li>{{ $t('mcp.connect.meaning.access') }}</li>
                  <li>{{ $t('mcp.connect.meaning.sharing') }}</li>
                  <li>{{ $t('mcp.connect.meaning.confirmations') }}</li>
                  <li>{{ $t('mcp.connect.meaning.undo') }}</li>
                  <li v-if="state.view?.access === 'student'" data-testid="connect-student">
                    {{ $t('mcp.studentNotice') }}
                  </li>
                  <li>{{ $t('mcp.connect.meaning.cut') }}</li>
                </ul>
              </section>

              <section>
                <strong>{{ $t('mcp.connect.onlyIf') }}</strong>
                <!-- Pas d'annonce vocale à chaque minute. -->
                <div class="text-caption" aria-live="off" data-testid="connect-validity">{{ validity }}</div>
              </section>

              <p v-if="state.decisionFailed" role="alert" class="text-negative">
                {{ $t('mcp.connect.decisionFailed') }}
              </p>
              <div class="connect__actions">
                <q-btn
                  no-caps
                  :outline="recognized"
                  :unelevated="!recognized"
                  :class="recognized ? '' : 'bg-accent-strong text-white'"
                  :label="$t('mcp.connect.deny')"
                  :loading="state.deciding === 'deny'"
                  :disable="busy"
                  data-testid="connect-deny"
                  @click="methods.decide('deny')"
                />
                <q-btn
                  outline
                  no-caps
                  :label="$t('mcp.connect.approve')"
                  :loading="state.deciding === 'approve'"
                  :disable="busy"
                  data-testid="connect-approve"
                  @click="methods.decide('approve')"
                />
              </div>
            </template>
          </template>

          <q-btn
            v-if="canOpenApp"
            outline
            no-caps
            class="self-start"
            :label="$t('mcp.connect.openApp')"
            data-testid="connect-open-app"
            @click="methods.openApp"
          />
        </div>
      </DCard>
    </div>
  </DPage>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, reactive, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useAuth } from '@lib-improba/composables/use-auth';
import {
  mcpService,
  type McpWebRequest,
  type McpWebRequestBlocker,
} from '@services/mcp/index.service';
import McpRedirectHost from 'src/pages/userspace/_components/mcp/McpRedirectHost.vue';
import { isRecognized } from 'src/utils/redirect-host';
import { connectRequest, setConnectRequest } from 'src/platform/web-connect';

const BLOCKERS: Record<string, McpWebRequestBlocker> = {
  MCP_DISABLED: 'disabled',
  MCP_NOT_ENTITLED: 'not-entitled',
  MCP_LOGIN_TOO_OLD: 'login-too-old',
};
const MINUTE_MS = 60_000;

/** Une adresse `javascript:` ou `data:` s'exécuterait avec les droits d'ActoGraph. */
const isWebAddress = (address: unknown): address is string =>
  typeof address === 'string' && /^https?:\/\//i.test(address);

/** Écran d'accord : une application d'IA demande l'accès au compte. Web seulement. */
export default defineComponent({
  name: 'McpConnect',
  components: { McpRedirectHost },
  setup() {
    const { t } = useI18n();
    const router = useRouter();
    const auth = useAuth(router);

    const state = reactive({
      phase: 'loading' as 'loading' | 'failed' | 'invalid' | 'ready' | 'approved' | 'denied',
      view: null as McpWebRequest | null,
      blocker: null as McpWebRequestBlocker | null,
      remainingMs: 0,
      deciding: null as 'approve' | 'deny' | null,
      decisionFailed: false,
      signingOut: false,
    });
    const application = computed(() => state.view?.application);
    const recognized = computed(() => isRecognized(application.value));
    const busy = computed(() => state.deciding !== null || state.signingOut);
    const canOpenApp = computed(() => state.phase === 'invalid'
      || (state.phase === 'ready' && ['disabled', 'not-entitled'].includes(state.blocker ?? '')));
    const validity = computed(() => {
      const count = Math.floor(state.remainingMs / MINUTE_MS);
      return count ? t('mcp.connect.validMinutes', { count }) : t('mcp.connect.validSoon');
    });

    /** Demande affichée : la seule à laquelle les boutons peuvent répondre. */
    let shown: string | null = null;
    let deadline = 0;
    let timer: ReturnType<typeof setInterval> | undefined;

    const forget = () => {
      if (connectRequest.value === shown) setConnectRequest(null);
      shown = null;
      clearInterval(timer);
    };
    const invalidate = () => {
      forget();
      state.view = null;
      state.phase = 'invalid';
    };
    const tick = () => {
      state.remainingMs = deadline - Date.now();
      // Une réponse déjà partie dira elle-même si elle est arrivée trop tard.
      if (state.remainingMs <= 0 && !busy.value) invalidate();
    };
    /** Vrai si le refus du serveur a son propre affichage. */
    const showRefusal = (error: any): boolean => {
      const code = error?.response?.data?.code;
      if (code === 'MCP_REQUEST_INVALID') {
        invalidate();
        return true;
      }
      if (!Object.keys(BLOCKERS).includes(code)) return false;
      state.blocker = BLOCKERS[code];
      state.phase = 'ready';
      return true;
    };

    const methods = {
      async load() {
        const request = connectRequest.value;
        clearInterval(timer);
        shown = request;
        Object.assign(state, {
          phase: 'loading', view: null, blocker: null, deciding: null, decisionFailed: false,
        });
        if (!request) {
          invalidate();
          return;
        }
        try {
          const { remainingMs, ...view } = await mcpService.describeRequest(request);
          if (shown !== request) return;
          deadline = Date.now() + remainingMs;
          state.view = view;
          state.blocker = view.blocker;
          state.phase = 'ready';
          timer = setInterval(tick, 1000);
          tick();
        } catch (error) {
          if (shown === request && !showRefusal(error)) state.phase = 'failed';
        }
      },
      async decide(decision: 'approve' | 'deny') {
        const request = shown;
        if (!request || busy.value) return;
        state.deciding = decision;
        state.decisionFailed = false;
        try {
          const { redirectTo } = await mcpService.decideRequest(decision, request);
          if (shown !== request) return;
          if (!isWebAddress(redirectTo)) {
            invalidate();
            return;
          }
          forget();
          // Une adresse locale laisse souvent cet onglet ouvert.
          state.phase = decision === 'approve' ? 'approved' : 'denied';
          window.location.assign(redirectTo);
        } catch (error) {
          if (shown === request && !showRefusal(error)) state.decisionFailed = true;
        } finally {
          if (shown === request || shown === null) state.deciding = null;
        }
      },
      /** La demande reste dans l'onglet : la connexion suivante ramène ici. */
      signInAgain() {
        if (busy.value) return;
        state.signingOut = true;
        void auth.methods.logout();
      },
      openApp: () => router.push({ name: 'user_home' }),
    };

    onMounted(methods.load);
    // Autre lien ouvert dans le même onglet.
    watch(connectRequest, (request) => {
      if (request && request !== shown) void methods.load();
    });
    onBeforeUnmount(forget);

    return { state, application, recognized, busy, canOpenApp, validity, methods };
  },
});
</script>

<style lang="scss" scoped>
.connect {
  min-height: 100%;
  background: linear-gradient(160deg, var(--secondary), var(--primary-lowest));

  &__card {
    width: 100%;
    max-width: 34rem;
  }

  &__content {
    gap: 20px;
    flex-wrap: nowrap;
    overflow-wrap: anywhere;
  }

  h1 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 600;
    line-height: 1.35;
  }

  p {
    margin: 0;
  }

  ul {
    margin: 4px 0 0;
    padding-inline-start: 20px;
  }

  li + li {
    margin-top: 4px;
  }

  &__destination {
    margin: 2px 0 6px;
    font-size: 1.75rem;
    font-weight: 700;
    line-height: 1.2;
  }

  details {
    font-size: 0.8125rem;
  }

  summary {
    width: fit-content;
    padding: 4px 0;
    cursor: pointer;
    text-decoration: underline;
  }

  code {
    user-select: text;
  }

  p.connect__claims {
    margin-bottom: 8px;
  }

  &__recognized {
    gap: 4px 12px;
  }

  &__warning {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px;
    border-radius: 8px;
    background: var(--notice-bg);
    color: var(--notice-text);
    font-weight: 600;

    .q-icon {
      flex: none;
    }
  }

  &__switch {
    margin-inline-start: -4px;
    color: var(--text-link);
  }

  &__blocker {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--accent-strong);
    border-radius: 8px;
  }

  &__actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;

    .q-btn {
      min-height: 48px;
    }
  }
}
</style>
