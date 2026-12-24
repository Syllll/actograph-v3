const originalEnv = process.env;
const packageVersion = require('../../package.json').version;

/** Numéro affiché par l'application, tel que `quasar.config.js` le fixe au build. */
function appVersion(mode: 'spa' | 'electron', version?: string): string {
  process.env = { ...originalEnv, ACTOGRAPH_DESKTOP_CHANNEL: 'prod' };
  delete process.env.ACTOGRAPH_APP_VERSION;
  if (version !== undefined) process.env.ACTOGRAPH_APP_VERSION = version;
  let config: any;
  jest.isolateModules(() => { config = require('../../quasar.config.js'); });
  return config({ prod: true, dev: false, mode: { [mode]: true } }).build.env.APP_VERSION;
}
afterEach(() => {
  process.env = originalEnv;
});

it('le web prend le numéro du tag déployé', () => {
  expect(appVersion('spa', '3.1.16')).toBe('3.1.16');
});

it.each([undefined, '', 'local', 'v3.1.16', '3.1', '3.01.16', '3.1.16-rc.1'])(
  'web, %j : retombe sur package.json', (version) => {
    expect(appVersion('spa', version)).toBe(packageVersion);
  });

it('le bureau garde package.json, comme `app.getVersion()`', () => {
  expect(appVersion('electron', '9.9.9')).toBe(packageVersion);
});
