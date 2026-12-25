<template>
  <div class="web-connection-notice" :class="{ 'is-offline': offline }">
    <strong class="web-mode">
      <q-icon :name="offline ? 'wifi_off' : 'language'" size="17px" aria-hidden="true" />
      {{ $t('web.mode') }}
    </strong>
    <div class="web-summary" role="status" aria-atomic="true">
      <strong>{{ $t(offline ? 'web.offlineWarning' : 'web.connectionRequired') }}</strong>
      <span>{{ $t('web.serverStorage') }}</span>
    </div>
    <q-btn
      flat dense round icon="info_outline" :aria-label="$t('web.noticeDetails')"
      aria-haspopup="dialog" @click="open = true"
    />
  </div>
  <q-dialog v-model="open" :persistent="firstVisit" aria-labelledby="web-notice-title">
    <q-card class="web-notice-card column no-wrap bg-secondary text-text">
      <q-card-section class="col-auto q-pb-sm">
        <h2 id="web-notice-title" class="text-h6 text-weight-bold q-ma-none">{{ $t('web.noticeTitle') }}</h2>
      </q-card-section>
      <q-card-section class="col scroll q-pt-sm">
        <p v-if="license.webLicenseUnavailable" class="web-warning q-pa-sm rounded-borders" role="alert">
          {{ $t('web.licenseUnavailable') }}
        </p>
        <div class="notice-row">
          <q-icon name="wifi" size="24px" />
          <div>
            <strong>{{ $t('web.connectionRequired') }}</strong>
            <p>{{ $t('web.connectionDetail') }}</p>
          </div>
        </div>
        <div class="notice-row">
          <q-icon name="storage" size="24px" />
          <div>
            <strong>{{ $t('web.storage') }}</strong>
            <p>{{ $t('web.video') }}</p>
          </div>
        </div>
        <div class="web-warning rounded-borders q-pa-md">
          <strong>{{ $t('web.fieldwork') }}</strong>
          <p class="q-mt-xs q-mb-none">{{ $t('web.transfer') }}</p>
          <a v-if="downloadUrl" :href="downloadUrl" target="_blank" rel="noopener noreferrer">
            {{ $t('web.download') }}
            <q-icon name="open_in_new" />
          </a>
        </div>
      </q-card-section>
      <q-card-actions align="right" class="col-auto q-pa-md q-pt-none">
        <q-btn
          no-caps unelevated class="bg-accent-strong text-white q-py-sm"
          :label="$t(firstVisit && !offline ? 'web.continueOnline' : 'web.mobile.close')"
          @click="close"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLicense } from 'src/composables/use-license';
import { siteUrl } from 'src/platform/site';
import { getWebSessionId, webNoticeOpen, WEB_NOTICE_KEY } from 'src/platform/web-session';

export default defineComponent({
  name: 'WebConnectionNotice',
  props: { workspace: Boolean },
  setup(props) {
    const { locale } = useI18n();
    const downloadUrl = computed(() => siteUrl('download', locale.value));
    const open = ref(false);
    const firstVisit = ref(false);
    // Only the main workspace asks for confirmation. Detached panels and
    // reloads keep the reminder without interrupting an observation.
    watch(() => props.workspace, (workspace) => {
      const session = workspace && getWebSessionId();
      firstVisit.value = !!session && localStorage.getItem(WEB_NOTICE_KEY) !== session;
      open.value = firstVisit.value;
    }, { immediate: true });
    watch(open, (value) => { webNoticeOpen.value = value; }, { immediate: true, flush: 'sync' });

    function close() {
      const session = getWebSessionId();
      if (firstVisit.value && session) localStorage.setItem(WEB_NOTICE_KEY, session);
      firstVisit.value = open.value = false;
    }

    // Returning online does not guarantee that the server saved the last changes.
    const offline = ref(navigator.onLine === false);
    const update = () => { offline.value = navigator.onLine === false; };
    onMounted(() => {
      window.addEventListener('offline', update);
      window.addEventListener('online', update);
      update();
    });
    onUnmounted(() => {
      webNoticeOpen.value = false;
      window.removeEventListener('offline', update);
      window.removeEventListener('online', update);
    });
    return { offline, open, firstVisit, close, downloadUrl, license: useLicense().sharedState };
  },
});
</script>

<style scoped>
.web-connection-notice, .web-warning {
  background: var(--notice-bg);
  color: var(--notice-text);
}
.web-connection-notice {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: calc(3px + env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) 3px max(8px, env(safe-area-inset-left));
  font-size: 13px;
  line-height: 1.3;
  border-bottom: 1px solid var(--notice-line);
}
.web-mode {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 5px;
  background: #a23810;
  color: white;
  font-size: 12px;
  letter-spacing: .04em;
  text-transform: uppercase;
}
.web-summary {
  display: flex;
  flex-wrap: wrap;
  column-gap: 12px;
}
.is-offline { background: #99251a; border-color: #99251a; color: white; }
.is-offline .web-mode { background: white; color: #99251a; }
.web-notice-card { width: 510px; max-height: 90dvh; }
.notice-row { display: flex; align-items: flex-start; gap: 12px; }
.notice-row .q-icon { color: var(--text-link); }
.notice-row p { margin-top: 4px; }
.web-warning a { display: inline-block; margin-top: 10px; color: inherit; font-weight: 600; }
@media (max-width: 700px) {
  .web-connection-notice { gap: 6px; font-size: 12px; }
  .web-mode { padding-inline: 5px; }
  /* Une seule ligne : le stockage reste expliqué derrière le bouton d'information. */
  .web-summary span { display: none; }
}
@media (max-width: 380px) {
  .web-mode { flex-direction: column; gap: 1px; font-size: 11px; }
}
</style>
