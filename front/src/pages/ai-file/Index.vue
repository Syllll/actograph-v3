<template>
  <DPage>
    <div class="ai-file column items-center q-pa-md">
      <DCard class="ai-file__card" card-class="bg-secondary">
        <div class="column ai-file__content" aria-live="polite" :data-testid="`ai-file-${state.phase}`">
          <div class="text-weight-bold">ActoGraph</div>
          <h1>{{ $t(state.phase === 'gone' ? 'mcp.file.goneTitle' : 'mcp.file.title') }}</h1>

          <div v-if="state.phase === 'loading'" role="status" class="row items-center q-gutter-sm">
            <q-spinner size="24px" /> <span>{{ $t('mcp.file.loading') }}</span>
          </div>

          <template v-else-if="state.phase === 'ready' && file">
            <div class="row no-wrap items-center ai-file__file">
              <q-icon name="description" size="32px" aria-hidden="true" />
              <div>
                <strong data-testid="ai-file-name">{{ file.name }}</strong>
                <div data-testid="ai-file-size">{{ size }}</div>
              </div>
            </div>
            <p>{{ $t('mcp.file.saving') }}</p>
            <q-btn
              unelevated
              no-caps
              icon="download"
              class="bg-accent-strong text-white ai-file__main"
              :label="$t('mcp.file.save')"
              data-testid="ai-file-save"
              @click="methods.save"
            />
          </template>

          <template v-else-if="state.phase === 'gone'">
            <p>{{ $t('mcp.file.gone') }}</p>
            <section v-if="account">
              <div>{{ $t('mcp.connect.account') }}</div>
              <strong data-testid="ai-file-account">{{ account }}</strong>
              <div>
                <q-btn
                  flat
                  dense
                  no-caps
                  class="ai-file__switch"
                  :label="$t('mcp.connect.switchAccount')"
                  :disable="state.signingOut"
                  data-testid="ai-file-switch"
                  @click="methods.switchAccount"
                />
              </div>
            </section>
          </template>

          <template v-else>
            <p role="alert">{{ $t('mcp.file.failed') }}</p>
            <q-btn
              outline
              no-caps
              class="self-start"
              :label="$t('mcp.retry')"
              data-testid="ai-file-retry"
              @click="methods.load"
            />
          </template>

          <q-btn
            v-if="state.phase !== 'loading'"
            outline
            no-caps
            class="self-start"
            :label="$t('mcp.connect.openApp')"
            data-testid="ai-file-open-app"
            @click="methods.openApp"
          />
        </div>
      </DCard>
    </div>
  </DPage>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, reactive, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useAuth } from '@lib-improba/composables/use-auth';
import { mcpService } from '@services/mcp/index.service';
import { aiFileId, rememberAiFile } from 'src/platform/web-ai-file';
import { saveMcpFile, type McpFile } from 'src/utils/mcp-file';

/** Téléchargement d'un fichier préparé par l'assistant IA. Web seulement. */
export default defineComponent({
  name: 'McpFile',
  setup() {
    const { t, locale } = useI18n();
    const route = useRoute();
    const router = useRouter();
    const auth = useAuth(router);

    const state = reactive({
      phase: 'loading' as 'loading' | 'ready' | 'gone' | 'failed',
      signingOut: false,
    });
    /** Jamais affiché : le contenu vient d'un outil d'IA. */
    const file = shallowRef<McpFile | null>(null);
    const account = computed(() => auth.sharedState.user?.fullname);
    const size = computed(() => {
      const kilobytes = (file.value?.blob.size ?? 0) / 1000;
      const [value, unit] = kilobytes < 1000 ? [kilobytes, 'kilobytes'] : [kilobytes / 1000, 'megabytes'];
      return t(`mcp.file.${unit}`, {
        size: new Intl.NumberFormat(locale.value, { maximumFractionDigits: value < 10 ? 1 : 0 })
          .format(Math.max(value, 0.1)),
      });
    });

    let generation = 0;
    const methods = {
      async load() {
        const current = ++generation;
        const id = aiFileId(route.path);
        state.phase = 'loading';
        file.value = null;
        if (!id) {
          state.phase = 'gone';
          return;
        }
        // Session expirée : la connexion ramènera ici.
        rememberAiFile(route.path);
        try {
          const received = await mcpService.file(id);
          if (current !== generation) return;
          rememberAiFile(null);
          file.value = received;
          state.phase = 'ready';
          methods.save();
        } catch (error: any) {
          if (current !== generation) return;
          const status = error?.response?.status;
          // Rien à reprendre, sauf après une session terminée (401).
          if (status !== 401) rememberAiFile(null);
          state.phase = status === 404 ? 'gone' : 'failed';
        }
      },
      save() {
        if (file.value) saveMcpFile(file.value);
      },
      switchAccount() {
        state.signingOut = true;
        rememberAiFile(route.path);
        void auth.methods.logout();
      },
      openApp: () => router.push({ name: 'user_home' }),
    };

    onMounted(methods.load);
    // Autre lien ouvert dans le même onglet.
    watch(() => route.path, (path) => { if (aiFileId(path)) void methods.load(); });
    onBeforeUnmount(() => {
      generation += 1;
      if (!state.signingOut) rememberAiFile(null);
    });

    return { state, file, size, account, methods };
  },
});
</script>

<style lang="scss" scoped>
.ai-file {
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

  &__file {
    gap: 12px;
  }

  &__main {
    min-height: 48px;
  }

  &__switch {
    margin-inline-start: -4px;
    color: var(--text-link);
  }
}
</style>
