/* eslint-env node */

/*
 * This file runs in a Node context (it's NOT transpiled by Babel), so use only
 * the ES6 features that are supported by your Node version. https://node.green/
 */

// Configuration for your app
// https://v2.quasar.dev/quasar-cli-vite/quasar-config-js

const { configure } = require('quasar/wrappers');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs-extra');

const packageJson = fs.readFileSync('./package.json');
const appname = JSON.parse(packageJson).name;
const desktopChannel = process.env.ACTOGRAPH_DESKTOP_CHANNEL ?? 'prod';
const testDesktop = {
  appId: 'com.symalgo.actograph-v3.test',
  packageName: 'actograph-test',
  productName: 'ActoGraph Test',
  artifactName: 'ActoGraph-Test-${arch}.${ext}',
};

// Required to parse .env file
require('dotenv').config();

/**
 * Historique des versions embarqué : les fichiers ../changelog/X.Y.Z.json, en
 * une chaîne JSON. Il passe par une variable d'environnement comme les autres
 * constantes de build : pas de dépendance à `import.meta`, donc testable sous
 * Jest. Un dossier absent ou un fichier illisible arrête le build, plutôt que
 * de livrer un historique vide sans le dire.
 */
function readChangelog() {
  const directory = path.resolve(__dirname, '../changelog');
  if (!fs.existsSync(directory)) {
    throw new Error(`Changelog directory not found: ${directory}`);
  }
  const entries = fs
    .readdirSync(directory)
    .filter((name) => /^\d+\.\d+\.\d+\.json$/.test(name))
    .map((name) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
      } catch (error) {
        throw new Error(`Invalid changelog file changelog/${name}: ${error.message}`);
      }
    });
  return JSON.stringify(entries);
}

const MAC_CERT_AVAILABLE = Boolean(
  process.env.CSC_IDENTITY?.trim() ||
    process.env.CSC_KEYCHAIN?.trim() ||
    process.env.CSC_LINK?.trim()
);
const MAC_NOTARIZE_PASSWORD_READY =
  Boolean(process.env.APPLE_ID?.trim()) &&
  Boolean(process.env.APPLE_APP_SPECIFIC_PASSWORD?.trim()) &&
  Boolean(process.env.APPLE_TEAM_ID?.trim());
// electron-builder 24 selects Apple ID first when either legacy field is set.
const MAC_NOTARIZE_API_READY =
  !process.env.APPLE_ID &&
  !process.env.APPLE_APP_SPECIFIC_PASSWORD &&
  Boolean(process.env.APPLE_API_KEY?.trim()) &&
  Boolean(process.env.APPLE_API_KEY_ID?.trim()) &&
  Boolean(process.env.APPLE_API_ISSUER?.trim());
const MAC_NOTARIZE_READY =
  MAC_CERT_AVAILABLE && (MAC_NOTARIZE_PASSWORD_READY || MAC_NOTARIZE_API_READY);

// Vite 2 uses Sass.render and Quasar 2.15 injects two imports in each style
// block. Keep application diagnostics visible until those tools are upgraded.
const sassOptions = {
  silenceDeprecations: ['legacy-js-api'],
  verbose: true, // Quasar would otherwise exhaust Sass's warning limit.
  logger: {
    warn(message, { deprecationType, span, stack }) {
      const id = deprecationType?.id;
      if (
        id === 'import' &&
        (span?.text === "'src/css/quasar.variables.scss'" ||
          span?.text === "'quasar/src/css/variables.sass'")
      ) {
        return;
      }
      if (
        id === 'global-builtin' &&
        span?.url?.pathname.includes('/node_modules/quasar/')
      ) {
        return;
      }

      const label = id ? `DEPRECATION WARNING [${id}]` : 'WARNING';
      console.warn(`${label}: ${message}\n${stack || span?.url || ''}`);
    },
  },
};

module.exports = configure(function (ctx) {
  // La CI réécrit package.json pour les builds bureau, pas pour le build web :
  // lui seul reçoit son numéro par ACTOGRAPH_APP_VERSION. Le bureau l'ignore,
  // pour toujours afficher le même numéro que `app.getVersion()`.
  const webVersion = ctx.mode.spa ? process.env.ACTOGRAPH_APP_VERSION ?? '' : '';
  const version = /^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(webVersion)
    ? webVersion
    : JSON.parse(packageJson).version || 0;

  if (desktopChannel !== 'prod' && desktopChannel !== 'test') {
    throw new Error('ACTOGRAPH_DESKTOP_CHANNEL must be prod or test');
  }
  const isDesktopTest = ctx.mode.electron && desktopChannel === 'test';
  if (isDesktopTest && !ctx.prod) {
    throw new Error('ActoGraph Test requires a packaged Electron build');
  }
  const testUpdates = isDesktopTest && process.env.ACTOGRAPH_TEST_UPDATES === '1';
  if (testUpdates) {
    const targets = fs.readJsonSync('./src-electron/test-targets.json');
    const arch = process.env.ELECTRON_BUILDER_ARCH || process.arch;
    if (arch !== process.arch || !targets[process.platform + '-' + arch])
      throw new Error('Build Test updates on a supported native runner');
  }
  const buildSha = isDesktopTest
    ? process.env.ACTOGRAPH_BUILD_SHA || process.env.GITHUB_SHA ||
      execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    : '';
  if (isDesktopTest && !/^[0-9a-f]{40}$/i.test(buildSha)) {
    throw new Error('ACTOGRAPH_BUILD_SHA must be a full Git commit SHA');
  }

  // Les fenêtres détachées utilisent des URL #/popup/... même si le .env
  // local a conservé l'ancien réglage history.
  const routerMode = ctx.mode.spa ? 'hash' : process.env.VUE_ROUTER_MODE ?? 'hash';
  return {
    // https://v2.quasar.dev/quasar-cli-vite/prefetch-feature
    // preFetch: true,

    // app boot file (/src/boot)
    // --> boot files are part of "main.js"
    // https://v2.quasar.dev/quasar-cli-vite/boot-files
    boot: [
      ...(ctx.mode.spa ? ['platform'] : []),
      'amcharts',
      'lib-improba',
      ...(ctx.mode.spa ? ['web-session'] : []),
      'preferences',
      'error-handler',
    ],

    // https://v2.quasar.dev/quasar-cli-vite/quasar-config-js#css
    css: ['app.scss'],

    // https://github.com/quasarframework/quasar/tree/dev/extras
    extras: [
      // 'ionicons-v4',
      'mdi-v7',
      // 'fontawesome-v6',
      // 'eva-icons',
      // 'themify',
      // 'line-awesome',
      // 'roboto-font-latin-ext', // this or either 'roboto-font', NEVER both!

      //'roboto-font', // optional, you are not bound to it
      'material-icons', // optional, you are not bound to it
    ],

    // Full list of options: https://v2.quasar.dev/quasar-cli-vite/quasar-config-js#build
    build: {
      target: {
        browser: ['es2019', 'edge88', 'firefox78', 'chrome87', 'safari13.1'],
        node: 'node20',
      },

      vueRouterMode: routerMode, // available values: 'hash', 'history'
      // vueRouterBase,
      // vueDevtools,
      // vueOptionsAPI: false,

      // rebuildCache: true, // rebuilds Vite/linter/etc cache on startup

      // publicPath: '/',
      // analyze: true,
      // env: {},
      // rawDefine: {}
      // ignorePublicFolder: true,
      // minify: false,
      // polyfillModulePreload: true,
      // distDir

      extendViteConf(viteConf) {
        viteConf.css ??= {};
        const options = (viteConf.css.preprocessorOptions ??= {});
        for (const syntax of ['scss', 'sass']) {
          options[syntax] = { ...options[syntax], ...sassOptions };
        }

        Object.assign(viteConf.resolve.alias, {
          '~': path.resolve(__dirname, './src'),
          '@boot': path.resolve(__dirname, './src/boot'),
          '@assets': path.resolve(__dirname, './src/assets'),
          '@css': path.resolve(__dirname, './src/css'),
          '@i18n': path.resolve(__dirname, './src/i18n'),
          '@layouts': path.resolve(__dirname, './src/layouts'),
          '@pages': path.resolve(__dirname, './src/pages'),
          '@router': path.resolve(__dirname, './src/router'),
          '@services': path.resolve(__dirname, './src/services'),
          '@components': path.resolve(__dirname, './src/components'),
          '@utils': path.resolve(__dirname, './src/utils'),
          '@lib-improba': path.resolve(__dirname, './lib-improba'),
          // Packages partagés : importer depuis src/ (pas dist/) pour le développement
          // Avantages : hot-reload, erreurs TS immédiates, pas de rebuild nécessaire
          // En production, le bundler utilise automatiquement dist/ via package.json (main/types)
          '@actograph/core': path.resolve(__dirname, '../packages/core/src'),
          '@actograph/graph': path.resolve(__dirname, '../packages/graph/src'),
        });
      },

      // viteVuePluginOptions: {},

      vitePlugins: [
        [
          '@intlify/vite-plugin-vue-i18n',
          {
            // if you want to use Vue I18n Legacy API, you need to set `compositionOnly: false`
            // compositionOnly: false,

            // Locale messages live in .ts files (src/i18n/**), which this plugin
            // does not pre-compile (only .json/.yaml/.json5 are). Without the
            // message compiler bundled, named tokens like 'Statistiques : {name}'
            // are shown literally in production builds. Keep the full compiler.
            runtimeOnly: false,

            // you need to set i18n resource including paths !
            include: path.resolve(__dirname, './src/i18n/**'),
          },
        ],
        [
          'vite-plugin-checker',
          {
            // Disable the plugin in production because of errors
            // @TODO: fix the errors
            vueTsc:
              process.env.NODE_ENV === 'production'
                ? undefined
                : {
                    tsconfigPath: 'tsconfig.vue-tsc.json',
                  },
            eslint: {
              lintCommand:
                'eslint "./**/*.{js,ts,mjs,cjs,vue}" --ignore-pattern "src-electron/extra-resources/*"',
            },
          },
          { server: false },
        ],
      ],
      env: {
        // dev
        API_URL: isDesktopTest ? '' : process.env.API_URL,
        APP_VERSION: version,
        CHANGELOG: readChangelog(),
        APP_NAME: isDesktopTest ? testDesktop.packageName : appname,
        ACTOGRAPH_TEST_UPDATES: testUpdates ? '1' : '0',
        ACTOGRAPH_TEST_PUBLIC_KEY: testUpdates
          ? fs.readFileSync('./desktop-test-public.pem', 'utf8').replace(/\r\n/g, '\n') : '',
        ACTOGRAPH_DESKTOP_CHANNEL: isDesktopTest ? 'test' : 'prod',
        ...(isDesktopTest && {
          ACTOGRAPH_DESKTOP_APP_ID: testDesktop.appId,
          ACTOGRAPH_DESKTOP_PRODUCT_NAME: testDesktop.productName,
          ACTOGRAPH_BUILD_SHA: buildSha,
        }),
        VUE_ROUTER_MODE: routerMode,
        ...(ctx.mode.spa && {
          SITE_URL: process.env.SITE_URL || '',
          SITE_API_URL: process.env.SITE_API_URL || '',
          WEB_PRIVACY_NOTICE_FR: process.env.WEB_PRIVACY_NOTICE_FR || '',
          WEB_PRIVACY_NOTICE_EN: process.env.WEB_PRIVACY_NOTICE_EN || '',
          WEB_PRIVACY_CONTACT: process.env.WEB_PRIVACY_CONTACT || '',
          WEB_LOCAL_DEMO: process.env.WEB_LOCAL_DEMO || '',
        }),
        DEFAULT_COLOR_MODE: process.env.DEFAULT_COLOR_MODE || 'light',
        AMCHART5_LICENCE_KEY: isDesktopTest ? '' : process.env.AMCHART5_LICENCE_KEY,
      },
      beforeBuild: ({ quasarConf }) => {
        if (!quasarConf.ctx.mode.electron) {
          return;
        }

        console.log('Building API with esbuild bundling...');
        const promise = new Promise((resolve, reject) => {
          const buildApi = async () => {
            try {
              // Change directory to api and install dev+prod dependencies to allow building (nest, etc.)
              process.chdir('../api');
              await new Promise((resolve, reject) => {
                // Force dev dependencies to be installed for the build phase
                // (explicit flag overrides environment like NODE_ENV=production)
                spawn('yarn', ['install', '--production=false'], {
                  stdio: 'inherit',
                  shell: true,
                }).on('close', (code) =>
                  code === 0 ? resolve() : reject(code)
                );
              });

              // Clean and build using local binaries (avoid npx on CI)
              // Note: On Windows, .bin contains .cmd files which are resolved by shell automatically
              const binPath = path.join(process.cwd(), 'node_modules', '.bin');
              
              // Helper to get the correct binary path
              // On Windows with shell: true, cmd.exe will resolve .cmd automatically
              const getBinPath = (name) => path.join(binPath, name);

              await new Promise((resolve, reject) => {
                spawn(getBinPath('rimraf'), ['dist'], {
                  stdio: 'inherit',
                  shell: true,
                }).on('close', (code) =>
                  code === 0 ? resolve() : reject(code)
                );
              });

              // Step 1: Generate entity and migration indexes (auto-discovery)
              console.log('Step 1/4: Generating entity and migration indexes...');
              await new Promise((resolve, reject) => {
                spawn('node', ['scripts/generate-indexes.js'], {
                  stdio: 'inherit',
                  shell: true,
                }).on('close', (code) =>
                  code === 0 ? resolve() : reject(code)
                );
              });

              // Step 2: Build with NestJS (TypeScript → JavaScript)
              console.log('Step 2/4: Building with NestJS...');
              await new Promise((resolve, reject) => {
                spawn(getBinPath('nest'), ['build'], {
                  stdio: 'inherit',
                  shell: true,
                }).on('close', (code) =>
                  code === 0 ? resolve() : reject(code)
                );
              });

              // Step 3: Bundle with esbuild (many JS files → single bundle)
              console.log('Step 3/4: Bundling with esbuild...');
              await new Promise((resolve, reject) => {
                spawn('node', ['esbuild.config.js'], {
                  stdio: 'inherit',
                  shell: true,
                }).on('close', (code) =>
                  code === 0 ? resolve() : reject(code)
                );
              });

              // Change back to front directory
              process.chdir('../front');

              // Clean destination directory where the API will be embedded in the Electron app
              await fs.remove('./src-electron/extra-resources/api');

              // Create destination directory
              await fs.ensureDir('./src-electron/extra-resources/api');

              // Step 4: Copy only the bundle and native modules
              console.log('Step 4/4: Copying bundle and native modules...');
              
              // Copy the bundled API (single file!)
              await fs.copy(
                '../api/dist/api.bundle.js',
                './src-electron/extra-resources/api/api.bundle.js'
              );

              // Graph rendering (worker, wasm, fonts) and the MCP stdio bridge
              await fs.copy(
                '../api/dist/mcp-render',
                './src-electron/extra-resources/api/mcp-render'
              );
              await fs.copy(
                '../api/src/mcp/desktop/bridge/actograph-mcp-bridge.cjs',
                './src-electron/extra-resources/api/actograph-mcp-bridge.cjs'
              );

              // NSIS closes every instance of the main executable. The client
              // needs its own runtime, outside the installation being replaced.
              if (process.platform === 'win32') {
                const node = process.env.ACTOGRAPH_MCP_NODE || process.execPath;
                const resources = './src-electron/extra-resources/api';
                const binary = await fs.readFile(node);
                const digest = require('crypto').createHash('sha256').update(binary).digest('hex');
                await fs.writeFile(path.join(resources, 'node.exe.gz'), require('zlib').gzipSync(binary));
                await fs.writeFile(path.join(resources, 'node.exe.sha256'), digest);
                await fs.copy(path.join(path.dirname(node), 'LICENSE'), path.join(resources, 'node-LICENSE.txt'));
              }

              // Copy only the native modules (better-sqlite3) with their prebuilds
              // These cannot be bundled and must be provided separately
              const nativeModules = ['better-sqlite3'];
              const os = require('os');
              const prodInstallDir = path.join(
                os.tmpdir(),
                'actograph-api-native-deps'
              );

              // Prepare a minimal package.json with only native dependencies
              await fs.remove(prodInstallDir);
              await fs.ensureDir(prodInstallDir);
              
              const nativePackageJson = {
                name: 'actograph-native-deps',
                version: '1.0.0',
                dependencies: {}
              };
              
              // Read the original package.json to get exact versions
              const apiPackageJson = require('../api/package.json');
              for (const mod of nativeModules) {
                if (apiPackageJson.dependencies[mod]) {
                  nativePackageJson.dependencies[mod] = apiPackageJson.dependencies[mod];
                }
              }
              
              await fs.writeJson(path.join(prodInstallDir, 'package.json'), nativePackageJson);

              // Install only native dependencies
              await new Promise((resolve, reject) => {
                spawn('yarn', ['install', '--production=true'], {
                  stdio: 'inherit',
                  shell: true,
                  cwd: prodInstallDir,
                }).on('close', (code) =>
                  code === 0 ? resolve() : reject(code)
                );
              });

              // Rebuild native modules for Electron BEFORE copying
              // This is crucial: better-sqlite3 must be compiled for Electron's Node.js version
              console.log('Rebuilding native modules for Electron...');
              const electronVersion = require('./package.json').devDependencies.electron.replace(/[\^~]/g, '');
              const electronRebuildBin = path.join(process.cwd(), 'node_modules', '.bin', 'electron-rebuild');
              
              // Use --module-dir to specify where native modules are located
              // Keep cwd in front/ so electron-rebuild can find its own dependencies
              await new Promise((resolve, reject) => {
                spawn(
                  electronRebuildBin,
                  [
                    '-f',                        // Force rebuild
                    '-w', 'better-sqlite3',      // Only rebuild better-sqlite3
                    '-v', electronVersion,       // Target Electron version
                    '--module-dir', prodInstallDir  // Where to find native modules
                  ],
                  {
                    stdio: 'inherit',
                    shell: true,
                    cwd: process.cwd(),  // Stay in front/ for electron-rebuild dependencies
                  }
                ).on('close', (code) =>
                  code === 0 ? resolve() : reject(new Error(`electron-rebuild failed with code ${code}`))
                );
              });
              console.log('Native modules rebuilt for Electron successfully!');

              // Copy native node_modules (now rebuilt for Electron)
              await fs.copy(
                path.join(prodInstallDir, 'node_modules'),
                './src-electron/extra-resources/api/node_modules'
              );

              if (isDesktopTest) {
                await fs.writeFile(
                  './src-electron/extra-resources/api/.env',
                  'ACTOGRAPH_DESKTOP_CHANNEL=test\nDB_TYPE=better-sqlite3\nDB_NAME=actograph.sqlite\n'
                );
              } else if (await fs.pathExists('../api/.env')) {
                await fs.copy(
                  '../api/.env',
                  './src-electron/extra-resources/api/.env'
                );
              }

              // Cleanup temporary install directory
              await fs.remove(prodInstallDir);

              // Log the result
              const bundleStats = require('fs').statSync('./src-electron/extra-resources/api/api.bundle.js');
              console.log('\n✅ API build complete!');
              console.log(`   Bundle size: ${(bundleStats.size / 1024 / 1024).toFixed(2)} MB`);
              console.log(`   Native modules: ${nativeModules.join(', ')}`);

              resolve();
            } catch (error) {
              console.error('Build failed:', error);
              reject(error);
            }
          };

          buildApi();
        });
        return promise;
      },
      afterBuild: ({ quasarConf }) => {},
      beforeDev: ({ quasarConf }) => {},
      afterDev: ({ quasarConf }) => {},
    },

    // Full list of options: https://v2.quasar.dev/quasar-cli-vite/quasar-config-js#devServer
    devServer: {
      // https: true
      //open: true, // opens browser window automatically
      client: {
        webSocketURL: `ws://0.0.0.0:${process.env.FRONT_DOCKER_PORT_EXPOSED}/ws`,
      },
      port:
        process.env.FRONT_DOCKER_PORT_EXPOSED &&
        process.env.FRONT_DOCKER_PORT_EXPOSED !== ''
          ? parseInt(process.env.FRONT_DOCKER_PORT_EXPOSED)
          : 8080,
      strictPort: true, // throws error if port is already in use
    },

    // https://v2.quasar.dev/quasar-cli-vite/quasar-config-js#framework
    framework: {
      config: {},

      // iconSet: 'material-icons', // Quasar icon set
      // lang: 'en-US', // Quasar language pack

      // For special cases outside of where the auto-import strategy can have an impact
      // (like functional components as one of the examples),
      // you can manually specify Quasar components/directives to be available everywhere:
      //
      // components: [],
      // directives: [],

      // Quasar plugins
      // Notify: Print notification
      // Dialog: Dialog box
      // Screen: Screen information
      // Meta: Meta information for SEO
      plugins: ['Notify', 'Dialog', 'Screen', 'Meta'],
    },

    // animations: 'all', // --- includes all animations
    // https://v2.quasar.dev/options/animations
    animations: [],

    // https://v2.quasar.dev/quasar-cli-vite/quasar-config-js#sourcefiles
    // sourceFiles: {
    //   rootComponent: 'src/App.vue',
    //   router: 'src/router/index',
    //   store: 'src/store/index',
    //   registerServiceWorker: 'src-pwa/register-service-worker',
    //   serviceWorker: 'src-pwa/custom-service-worker',
    //   pwaManifestFile: 'src-pwa/manifest.json',
    //   electronMain: 'src-electron/electron-main',
    //   electronPreload: 'src-electron/electron-preload'
    // },

    // https://v2.quasar.dev/quasar-cli-vite/developing-ssr/configuring-ssr
    ssr: {
      // ssrPwaHtmlFilename: 'offline.html', // do NOT use index.html as name!
      // will mess up SSR

      // extendSSRWebserverConf (esbuildConf) {},
      // extendPackageJson (json) {},

      pwa: false,
      prefetch: true,

      // manualStoreHydration: true,
      // manualPostHydrationTrigger: true,

      prodPort: 3000, // The default port that the production server should use
      // (gets superseded if process.env.PORT is specified at runtime)

      middlewares: [
        'render', // keep this as last one
      ],
    },

    // https://v2.quasar.dev/quasar-cli-vite/developing-pwa/configuring-pwa
    pwa: {
      workboxMode: 'generateSW', // or 'injectManifest'
      injectPwaMetaTags: true,
      swFilename: 'sw.js',
      manifestFilename: 'manifest.json',
      useCredentialsForManifestTag: false,
      // useFilenameHashes: true,
      // extendGenerateSWOptions (cfg) {}
      // extendInjectManifestOptions (cfg) {},
      // extendManifestJson (json) {}
      // extendPWACustomSWConf (esbuildConf) {}
    },

    // Full list of options: https://v2.quasar.dev/quasar-cli-vite/developing-cordova-apps/configuring-cordova
    cordova: {
      // noIosLegacyBuildFlag: true, // uncomment only if you know what you are doing
    },

    // Full list of options: https://v2.quasar.dev/quasar-cli-vite/developing-capacitor-apps/configuring-capacitor
    capacitor: {
      hideSplashscreen: true,
    },

    // Full list of options: https://v2.quasar.dev/quasar-cli-vite/developing-electron-apps/configuring-electron
    electron: {
      ...(isDesktopTest && {
        extendPackageJson(pkg) {
          pkg.name = testDesktop.packageName;
          pkg.productName = testDesktop.productName;
        },
      }),
      extendElectronMainConf(esbuildConf) {
        // Only the native Test process needs the per-build download link.
        esbuildConf.define ??= {};
        esbuildConf.define['process.env.ACTOGRAPH_TEST_FEED'] = JSON.stringify(
          testUpdates ? 'feed-' + require('crypto').randomBytes(32).toString('hex') : ''
        );
        // Ajouter les arguments pour désactiver le sandbox sur Linux
        if (process.platform === 'linux') {
          // Ces arguments seront passés au processus Electron
          process.env.ELECTRON_DISABLE_SANDBOX = '1';
        }
      },
      // extendElectronMainConf (esbuildConf)
      // extendElectronPreloadConf (esbuildConf)

      inspectPort: 5858,

      bundler: 'builder', // 'packager' or 'builder'

      packager: {
        // https://github.com/electron-userland/electron-packager/blob/master/docs/api.md#options
        // OS X / Mac App Store
        // appBundleId: '',
        // appCategoryType: '',
        // osxSign: '',
        // protocol: 'myapp://path',
        // Windows only
        // win32metadata: { ... }
      },

      builder: {
        // https://www.electron.build/configuration/configuration

        appId: 'com.symalgo.actograph-v3',
        extraResources: ['./src-electron/extra-resources/**'],
        // We do not use the version in the artifact name, because we want to be able to
        // use the same artifact name for different versions.
        artifactName: 'ActoGraph-v3-${arch}.${ext}', // 'ActoGraph-v3-${version}.${ext}',
        productName: 'ActoGraph-v3',
        copyright: '©2025 SymAlgo Technologies',
        mac: {
          category: 'public.app-category.utilities',
          target: [
            // We build for both arch but not here, directly in the workflow github
            // Using 'zip' instead of 'dmg' to avoid hdiutil "Resource busy" errors on CI
            // Users can still create DMG locally if needed
            { target: 'zip' },
          ],
          // Use store compression for faster builds (like Windows)
          // Trade-off: slightly larger file size but much faster build
          compression: 'store',
          gatekeeperAssess: false,
          minimumSystemVersion: '11.0',
          // Developer ID when CSC_LINK is set (CI secrets); ad-hoc otherwise.
          ...(MAC_CERT_AVAILABLE
            ? {
                hardenedRuntime: true,
                entitlements: 'build/entitlements.mac.plist',
                entitlementsInherit: 'build/entitlements.mac.inherit.plist',
                ...(MAC_NOTARIZE_READY
                  ? { notarize: MAC_NOTARIZE_API_READY ? true : { teamId: process.env.APPLE_TEAM_ID } }
                  : {}),
              }
            : {
                identity: '-',
              }),
        },
        win: {
          target: 'nsis',
          // Valid compression values are: "maximum", "normal", "store"
          // store: fastest but biggest size
          // normal: default
          // maximum: slow and smallest size
          compression: 'store',
          // Certum SimplySign cloud signing: the "Authenticate SimplySign (TOTP)"
          // CI step mounts the cloud cert in Cert:\CurrentUser\My and exports its
          // SHA-1 thumbprint to WIN_CERT_SHA1. electron-builder drives signtool
          // with /sha1 <thumbprint> and the Certum RFC 3161 timestamp server.
          ...(process.env.WIN_CERT_SHA1
            ? {
                certificateSha1: process.env.WIN_CERT_SHA1,
                signAndEditExecutable: true,
                // Must match the cert CN exactly ("Symalgo Technologies") so the
                // edited exe manifest publisher lines up with the signer subject.
                publisherName: 'Symalgo Technologies',
                rfc3161TimeStampServer: 'http://time.certum.pl',
                signingHashAlgorithms: ['sha256'],
              }
            : {}),
        },
        nsis: {
          // Note: With the bundled API approach, no extraction is needed at all.
          // The API is bundled into a single file (api.bundle.js) with only
          // native modules (better-sqlite3) as separate node_modules.
          // This results in instant startup without any first-launch extraction.

          // Ferme vraiment ActoGraph avant de remplacer ses fichiers.
          include: path.resolve(__dirname, 'build/installer.nsh'),
        },
        linux: {
          target: ['AppImage'],
          category: 'Utility',
          ...(isDesktopTest && { executableName: testDesktop.packageName }),
        },
        publish: [
          {
            provider: 'github',
            owner: 'Syllll',
            repo: 'actograph-v3',
          },
        ],
        ...(isDesktopTest && {
          appId: testDesktop.appId,
          artifactName: testDesktop.artifactName,
          productName: testDesktop.productName,
          extraResources: [
            {
              from: 'src-electron/extra-resources/api',
              to: 'src-electron/extra-resources/api',
            },
          ],
          publish: null,
        }),
      },
    },

    // Full list of options: https://v2.quasar.dev/quasar-cli-vite/developing-browser-extensions/configuring-bex
    bex: {
      contentScripts: ['my-content-script'],

      // extendBexScriptsConf (esbuildConf) {}
      // extendBexManifestJson (json) {}
    },
  };
});
