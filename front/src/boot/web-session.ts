import { boot } from 'quasar/wrappers';
import { watchEffect } from 'vue';
import { isWeb } from 'src/platform/runtime';
import { serviceT } from 'src/i18n/service-translate';

export default boot(() => {
  if (!isWeb) return;
  watchEffect(() => { document.title = serviceT('web.title'); });
});
