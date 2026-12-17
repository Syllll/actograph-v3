const { defineConfig } = require('@playwright/test');
const { origin } = require('./helpers.cjs');

module.exports = defineConfig({
  testMatch: '**/*.spec.cjs',
  workers: 1,
  forbidOnly: true,
  timeout: 60000,
  expect: { timeout: 10000 },
  use: {
    baseURL: origin, viewport: { width: 1440, height: 900 }, locale: 'fr-FR',
    acceptDownloads: true, screenshot: 'only-on-failure',
  },
  projects: ['chromium', 'firefox', 'webkit'].map(browserName => ({
    name: browserName, use: { browserName },
  })),
});
