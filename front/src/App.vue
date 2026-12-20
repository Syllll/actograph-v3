<template>
  <q-layout v-if="isWeb" :view="compact ? 'hHh lpR fFf' : 'hHh lpR fff'" :class="{ 'compact-workspace': compact }">
    <q-header>
      <WebConnectionNotice :workspace="workspace" />
    </q-header>
    <q-page-container class="web-viewport" :class="{ 'q-ml-sm': workspace && !compact && drawer.sharedState.showDrawer }">
      <router-view />
    </q-page-container>
  </q-layout>
  <router-view v-else />
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useRoute } from 'vue-router';
import { compactWorkspace, useDrawer } from 'src/composables/use-drawer';
import { isWeb } from 'src/platform/runtime';
import WebConnectionNotice from 'src/components/WebConnectionNotice.vue';

export default defineComponent({
  name: 'App',
  components: { WebConnectionNotice },
  setup() {
    const route = useRoute();
    const workspace = computed(() => route.matched.some(record => record.name === 'user'));
    const compact = computed(() => workspace.value && compactWorkspace.value);
    return { isWeb, workspace, compact, drawer: useDrawer() };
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
</style>
