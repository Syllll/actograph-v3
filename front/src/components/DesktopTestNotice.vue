<template>
  <div class="desktop-test-notice">
    <q-icon name="science" size="19px" aria-hidden="true" />
    <strong>{{ $t('desktopTestNotice') }}</strong>
    <span>ActoGraph v{{ version }}</span>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';

export default defineComponent({
  name: 'DesktopTestNotice',
  setup: () => ({ version: process.env.APP_VERSION }),
});
</script>

<style scoped>
.desktop-test-notice {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 32px;
  padding: 4px 8px;
  background: #ffb329;
  color: #281600;
  font-size: 13px;
  line-height: 1.25;
  text-align: center;
}
.desktop-test-notice strong {
  text-transform: uppercase;
  letter-spacing: .07em;
  font-weight: 800;
}
.desktop-test-notice span {
  border-left: 1px solid currentColor;
  padding-left: 10px;
}
@media (max-width: 380px) {
  .desktop-test-notice span { display: none; }
}
</style>
