<template>
  <div class="web-connection-notice" :class="{ 'is-offline': offline }" role="status" aria-atomic="true">
    <strong class="web-mode">
      <q-icon :name="offline ? 'wifi_off' : 'language'" size="16px" aria-hidden="true" />
      {{ $t('web.mode') }}
    </strong>
    <span>{{ $t(offline ? 'web.offlineWarning' : 'web.connectionRequired') }}</span>
  </div>
</template>

<script lang="ts">
import { defineComponent, onMounted, onUnmounted, ref } from 'vue';

export default defineComponent({
  name: 'WebConnectionNotice',
  setup() {
    // The browser can report a lost connection. An online event alone
    // does not guarantee that the server saved the last changes.
    const offline = ref(navigator.onLine === false);
    const update = () => { offline.value = navigator.onLine === false; };
    onMounted(() => {
      window.addEventListener('offline', update);
      window.addEventListener('online', update);
      update();
    });
    onUnmounted(() => {
      window.removeEventListener('offline', update);
      window.removeEventListener('online', update);
    });
    return { offline };
  },
});
</script>

<style scoped>
.web-connection-notice {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: calc(4px + env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) 4px max(8px, env(safe-area-inset-left));
  font-size: 13px;
  line-height: 1.3;
  background: #fff3e7;
  color: #752c0b;
  border-bottom: 1px solid #f4cfb3;
}
.web-mode {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 5px;
  background: #a23810;
  color: white;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: .04em;
  text-transform: uppercase;
}
.is-offline {
  background: #99251a;
  border-color: #99251a;
  color: white;
  font-weight: 600;
}
.is-offline .web-mode {
  background: white;
  color: #99251a;
}
@media (max-width: 360px) {
  .web-connection-notice { gap: 6px; font-size: 12px; }
  .web-mode { padding-inline: 5px; }
}
</style>
