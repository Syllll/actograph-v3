<template>
  <DPage>
    <div class="row justify-center q-pa-lg">
      <DCard class="full-width" style="max-width: 42rem" card-class="bg-secondary">
        <div class="q-pa-md">
          <div class="text-subtitle2">{{ $t('web.title') }}</div>
          <h1 class="text-h5 text-weight-bold q-mt-xs">{{ $t('web.privacy') }}</h1>
          <p>{{ $t('web.storage') }}</p>
          <p>{{ $t('web.video') }}</p>
          <p>{{ $t('web.anonymous') }}</p>
          <p>{{ $t('web.export') }}</p>
          <p>{{ $t('web.removal') }}</p>
          <p v-if="notice" style="white-space: pre-line">{{ notice }}</p>
          <p v-if="contact"><a :href="contact" class="text-text-link">{{ $t('web.contact') }}</a></p>
          <q-btn no-caps outline :label="$t('web.back')" :to="{ name: 'user' }" />
        </div>
      </DCard>
    </div>
  </DPage>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { siteUrl } from 'src/platform/site';

export default defineComponent({
  name: 'WebPrivacy',
  setup() {
    const { locale } = useI18n();
    return {
      notice: computed(() => locale.value === 'fr'
        ? process.env.WEB_PRIVACY_NOTICE_FR : process.env.WEB_PRIVACY_NOTICE_EN),
      contact: computed(() => process.env.WEB_PRIVACY_CONTACT
        ? 'mailto:' + process.env.WEB_PRIVACY_CONTACT : siteUrl('contact', locale.value)),
    };
  },
});
</script>
