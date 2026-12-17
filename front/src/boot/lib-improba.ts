import { boot } from 'quasar/wrappers';
import { boot as bootGlobalComponent } from 'src/../lib-improba/boot/global-components';
import { boot as bootI18n } from 'src/../lib-improba/boot/i18n';
import { boot as bootAxios } from 'src/../lib-improba/boot/axios';
import { useImprobaInit } from 'src/../lib-improba/composables/use-improba-init';
import { initAppResume } from 'src/composables/use-app-resume';
import type { Composer } from 'vue-i18n';
import { setI18nComposerForServices } from 'src/i18n/service-translate';

import type {} from 'src/platform/desktop-api';

export default boot(async ({ app, router }) => {
  bootI18n({ app });
  const i18nRoot = (app.config.globalProperties as { $i18n_?: { global?: Composer } })
    .$i18n_;
  setI18nComposerForServices(i18nRoot?.global);
  bootAxios({ app });
  bootGlobalComponent({ app });

  const quasar = app.config.globalProperties.$q;

  // Init improba composables that need to be initialized at the start of the app
  await useImprobaInit(quasar, router);
  initAppResume();
});
