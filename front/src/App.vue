<template>
  <q-layout v-if="isWeb" :view="compact ? 'hHh lpR fFf' : 'hHh lpR fff'" :class="{ 'compact-workspace': compact }">
    <q-header v-if="!standalone">
      <WebConnectionNotice :workspace="workspace" />
    </q-header>
    <q-page-container class="web-viewport" :class="{ 'q-ml-sm': workspace && !compact && drawer.sharedState.showDrawer }">
      <router-view />
    </q-page-container>
  </q-layout>
  <div v-else-if="testPopup" class="test-popup">
    <DesktopTestNotice />
    <router-view />
  </div>
  <router-view v-else />
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useRoute } from 'vue-router';
import { compactWorkspace, useDrawer } from 'src/composables/use-drawer';
import DesktopTestNotice from 'src/components/DesktopTestNotice.vue';
import { isDesktopTest, isWeb } from 'src/platform/runtime';
import WebConnectionNotice from 'src/components/WebConnectionNotice.vue';

export default defineComponent({
  name: 'App',
  components: { DesktopTestNotice, WebConnectionNotice },
  setup() {
    const route = useRoute();
    const workspace = computed(() => route.matched.some(record => record.name === 'user'));
    const standalone = computed(() => route.name === 'mcp_connect' || route.name === 'mcp_file');
    const compact = computed(() => workspace.value && compactWorkspace.value);
    const testPopup = computed(() => isDesktopTest && (route.name === 'popup' || route.name === 'mini_graph_popup'));
    return { testPopup, isWeb, standalone, workspace, compact, drawer: useDrawer() };
  },
});
</script>

<style>
/* Quasar includes the measured header and footer in the container padding. */
.web-viewport {
  height: 100vh;
  height: 100dvh;
}
.web-viewport .popup-view-root,
.web-viewport .mini-graph-popup {
  height: 100%;
}
.test-popup {
  display: flex;
  flex-direction: column;
  height: 100vh;
}
.test-popup > .popup-view-root,
.test-popup > .mini-graph-popup {
  flex: 1;
  min-height: 0;
  height: auto;
}
</style>
