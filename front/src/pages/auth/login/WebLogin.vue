<template>
  <DPage>
    <div class="web-login column items-center justify-center q-pa-md">
      <DCard class="full-width" style="max-width: 28rem" card-class="bg-secondary">
        <div class="q-pa-sm">
          <div class="row items-center justify-between q-mb-lg">
            <img src="actograph_logo_med.jpeg" alt="ActoGraph" width="104" />
            <q-btn-toggle
              v-model="locale" :options="languages" :aria-label="$t('preferences.language')"
              flat dense toggle-color="accent-strong" @update:model-value="changeLocale"
            />
          </div>
          <h1 class="text-h5 text-weight-bold q-my-sm">{{ $t('web.title') }}</h1>
          <div class="web-warning q-pa-md q-mb-md rounded-borders">
            <strong><q-icon name="wifi" size="sm" class="q-mr-xs" />{{ $t('web.connectionRequired') }}</strong>
            <p class="q-my-sm">{{ $t('web.storage') }}</p>
            <p class="q-mb-none">{{ $t('web.fieldwork') }}</p>
          </div>
          <section v-if="session.restoreFailed" class="q-mt-md">
            <p role="alert">{{ $t('web.restoreFailed') }}</p>
            <div class="row items-center q-gutter-sm">
              <q-btn unelevated no-caps class="bg-accent-strong text-white" :label="$t('miniGraph.retry')" @click="retry" />
              <q-btn outline no-caps :label="$t('web.signOut')" @click="signOut" />
            </div>
          </section>
          <template v-else>
            <section v-if="demo" class="demo q-pa-md q-mb-md rounded-borders">
              <h2 class="text-subtitle2 text-weight-bold q-ma-none">
                <q-icon name="science" size="sm" class="q-mr-xs" />
                {{ $t('web.demoTitle') }}
              </h2>
              <p class="q-my-sm">{{ $t('web.demoNotice') }}</p>
              <div class="text-weight-medium">{{ demo.email }}</div>
              <div class="text-weight-medium">{{ demo.password }}</div>
              <q-btn
                dense no-caps outline class="q-mt-sm q-px-sm" :disable="busy"
                :label="$t('web.demoFill')" @click="fillDemo"
              />
            </section>
            <p v-else>{{ $t('web.signInHint') }}</p>
            <p v-if="connecting" data-testid="connect-sign-in">{{ $t('mcp.connect.signInNotice') }}</p>
            <p v-else-if="fetching" data-testid="ai-file-sign-in">{{ $t('mcp.file.signInNotice') }}</p>
            <q-form class="column q-gutter-y-md" @submit.prevent="submit">
              <q-banner v-if="errorKey" role="alert" rounded class="bg-red-10 text-white">
                {{ $t(errorKey) }}
              </q-banner>
              <q-input
                v-model.trim="email" name="username" type="email" :autocomplete="demo ? 'off' : 'username'"
                outlined required :label="$t('web.email')" :disable="busy"
              />
              <q-input
                v-model="password" name="password" :type="reveal ? 'text' : 'password'"
                :autocomplete="demo ? 'off' : 'current-password'" outlined required :label="$t('web.password')" :disable="busy"
              >
                <template #append>
                  <q-btn
                    flat round dense :icon="reveal ? 'visibility_off' : 'visibility'"
                    :aria-label="$t(reveal ? 'web.hide' : 'web.reveal')" @click="reveal = !reveal"
                  />
                </template>
              </q-input>
              <a v-if="forgotUrl" :href="forgotUrl" target="_blank" rel="noopener noreferrer">
                {{ $t('web.forgot') }}
              </a>
              <q-btn
                type="submit" unelevated no-caps class="bg-accent-strong text-white q-py-sm"
                :label="$t('web.signIn')" :loading="busy" :disable="!configured"
              />
            </q-form>
            <div v-if="registerUrl" class="text-center q-mt-md">
              <a :href="registerUrl" target="_blank" rel="noopener noreferrer">{{ $t('web.register') }}</a>
            </div>
          </template>
          <q-separator class="q-my-lg" />
          <div class="row items-center no-wrap text-caption">
            <q-icon name="lock_outline" size="sm" class="q-mr-sm" />
            {{ $t('web.sharedComputer') }}
          </div>
          <router-link :to="{ name: 'web_privacy' }" class="block q-mt-sm">{{ $t('web.privacy') }}</router-link>
        </div>
      </DCard>
    </div>
  </DPage>
</template>

<script lang="ts">
import { computed, defineComponent, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useAuth } from '@lib-improba/composables/use-auth';
import { webDestination } from 'src/platform/web-session';
import { aiFileId } from 'src/platform/web-ai-file';
import { CONNECT_PATH } from 'src/platform/web-connect';
import { siteUrl } from 'src/platform/site';
import { loadPreferences, savePreferences } from 'src/utils/preferences.utils';

export default defineComponent({
  name: 'WebLogin',
  setup() {
    const { locale } = useI18n();
    const router = useRouter();
    const route = useRoute();
    const auth = useAuth(router);
    const email = ref('');
    const password = ref('');
    const busy = ref(false);
    const reveal = ref(false);
    const configured = Boolean(process.env.SITE_API_URL);
    const demo = process.env.WEB_LOCAL_DEMO === 'true'
      ? { email: 'student1@example.test', password: 'Test-Local-2026' } : null;
    const errorKey = ref(configured ? '' : 'web.unavailable');

    async function submit() {
      if (!configured || busy.value) return;
      if (demo && !/^student[1-9][0-9]{0,7}@example\.test$/.test(email.value)) {
        errorKey.value = 'web.demoInvalid';
        password.value = '';
        return;
      }
      errorKey.value = '';
      busy.value = true;
      try {
        await auth.methods.login(email.value, password.value, { redirect: false });
        await router.replace(webDestination(route.query.r));
      } catch (error: any) {
        const status = error?.response?.status;
        errorKey.value = status === 429 ? 'web.tooMany'
          : [400, 401, 403].includes(status) ? (demo ? 'web.demoInvalid' : 'web.invalid') : 'web.unavailable';
      } finally {
        password.value = '';
        busy.value = false;
      }
    }

    return {
      email, password, busy, reveal, configured, errorKey, submit, locale, demo,
      connecting: computed(() => webDestination(route.query.r) === CONNECT_PATH),
      fetching: computed(() => aiFileId(webDestination(route.query.r)) !== null),
      session: auth.sharedState,
      signOut: () => auth.methods.logout(),
      retry: () => window.location.reload(),
      fillDemo() {
        if (!demo) return;
        email.value = demo.email;
        password.value = demo.password;
        errorKey.value = '';
      },
      languages: [{ label: 'FR', value: 'fr' }, { label: 'EN', value: 'en-US' }],
      changeLocale: (value: string) => savePreferences({ ...loadPreferences(), locale: value }),
      forgotUrl: computed(() => siteUrl('auth/login', locale.value)),
      registerUrl: computed(() => siteUrl('get', locale.value)),
    };
  },
});
</script>

<style scoped>
.web-login {
  min-height: 100%;
  background: linear-gradient(160deg, var(--secondary), var(--primary-lowest));
}
.web-warning { background: #fff3e7; color: #752c0b; }
.demo {
  border-inline-start: 4px solid var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--secondary));
  color: var(--text);
  overflow-wrap: anywhere;
}
a { color: var(--text-link); }
</style>
