<template>
  <q-layout :view="bottomNavigation ? 'hHh lpR fFf' : 'hHh lpR fff'">
    <q-header v-if="$q.platform.is.electron">
      <ElectronBar />
    </q-header>

    <slot name="drawer"></slot>

    <q-page-container>
      <slot><router-view /></slot>
    </q-page-container>
  </q-layout>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import ElectronBar from './../electron-bar/Index.vue';

export default defineComponent({
  props: { bottomNavigation: Boolean },
  components: {
    ElectronBar,
  },
});
</script>
