import { boot } from 'quasar/wrappers';
import { watchEffect } from 'vue';
import { useLicense } from 'src/composables/use-license';
import { isWeb } from 'src/platform/runtime';
import { serviceT } from 'src/i18n/service-translate';

export default boot(() => {
  if (!isWeb) return;
  useLicense().methods.setStudentAccess();
  watchEffect(() => { document.title = serviceT('web.title'); });
});
