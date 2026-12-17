import { boot } from 'quasar/wrappers';
import { isWeb } from 'src/platform/runtime';

export default boot(async () => {
  if (isWeb) {
    const { installWebBridge } = await import('src/platform/web-bridge');
    installWebBridge();
  }
});
