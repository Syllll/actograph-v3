const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');
const { login } = require('./helpers.cjs');
test.afterEach(require('./helpers.cjs').removeFixtureProfile);

async function chooseFile(page, trigger, file) {
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), trigger.click()]);
  await picker.setFiles(file);
}

async function exportChronicle(page, testInfo, name) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.getByText('Exporter la chronique', { exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.jchronic$/);
  const file = testInfo.outputPath(name);
  await download.saveAs(file);
  return { file, content: JSON.parse(await fs.readFile(file, 'utf8')) };
}

async function expectLocalVideo(page) {
  const video = page.locator('video');
  await expect(video).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => video.evaluate((element) => element.duration), { timeout: 20000 }).toBe(12);
  expect(await video.evaluate(element => element.error?.code || 0)).toBe(0);
  return video;
}

async function expectSeekCompleted(video) {
  await expect.poll(() => video.evaluate(element =>
    element.error || element.seeking || element.readyState < 2 ? null : element.currentTime
  ), { timeout: 20000 }).toBeCloseTo(1, 1);
}

test('réimporte les chroniques, les protocoles CSV et les classeurs Excel téléchargés', async ({ page }, testInfo) => {
  await login(page, 521);
  const legacyFile = path.resolve(__dirname, '../../packages/core/src/__tests__/import/fixtures/sample-v3.chronic');
  const importButton = page.getByText('Importer depuis un fichier', { exact: true });
  await chooseFile(page, importButton, legacyFile);
  await expect(page.getByText('Chronique importée avec succès', { exact: true })).toBeVisible();
  const exported = await exportChronicle(page, testInfo, 'export.jchronic');
  expect(exported.content.observation).toMatchObject({ mode: 'calendar' });
  expect(exported.content.observation.name).toMatch(/Test/);
  expect(exported.content.protocol.items).toHaveLength(4);

  const importedAgain = page.waitForResponse((response) => response.url().endsWith('/observations/import') && response.request().method() === 'POST');
  await chooseFile(page, importButton, exported.file);
  expect((await importedAgain).status()).toBe(201);
  const roundTrip = await exportChronicle(page, testInfo, 'round-trip.jchronic');
  expect(roundTrip.content.observation).toMatchObject({ mode: 'calendar' });
  expect(roundTrip.content.protocol).toEqual(exported.content.protocol);
  expect(roundTrip.content.readings).toEqual(exported.content.readings);

  await page.locator('.q-drawer').getByText('Protocole', { exact: true }).click();
  const exchange = page.locator('.exchange-actions');
  for (const [label, extension] of [['CSV (.csv)', 'csv'], ['Excel (.xlsx)', 'xlsx']]) {
    await exchange.getByRole('button', { name: 'Exporter', exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10_000 }),
      page.getByText(label, { exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`protocol.${extension}`);
    const file = testInfo.outputPath(download.suggestedFilename());
    await download.saveAs(file);
    const previewResponse = page.waitForResponse((response) =>
      response.url().endsWith('/exchange/preview') && response.request().method() === 'POST',
      { timeout: 10_000 },
    );
    await chooseFile(page, exchange.getByRole('button', { name: 'Importer', exact: true }), file);
    const preview = await previewResponse;
    expect(preview.ok()).toBe(true);
    expect((await preview.json()).counts.incoming).toBeGreaterThan(0);
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Aperçu de l’import', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  }
});

async function createVideoObservation(page, videoPath) {
  const chronicle = `Vidéo locale ${Date.now()}`;
  await page.locator('.q-drawer').getByText('Nouvelle chronique', { exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Observer en direct', { exact: true }).click();
  await page.getByText('Observer sur une vidéo', { exact: true }).click();
  await chooseFile(page, dialog.getByRole('button', { name: 'Sélectionner une vidéo' }), videoPath);
  await expect(dialog.getByText(path.basename(videoPath), { exact: true })).toBeVisible();
  await dialog.getByRole('textbox').first().fill(chronicle);
  await dialog.getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/observation/);
}

test('réessaie une seule fois une ouverture vidéo en échec avant de proposer une nouvelle sélection', async ({ page }) => {
  await login(page, 524);
  const localFile = path.join(__dirname, 'fixtures', 'local-video.mp4');
  await page.evaluate(() => {
    // Two failed opens, then one transient failure on the next selection.
    const createUrl = URL.createObjectURL.bind(URL);
    window.videoAttempts = 0;
    URL.createObjectURL = (file) => {
      if (file instanceof File && file.name === 'local-video.mp4' && ++window.videoAttempts <= 3) {
        return createUrl(new Blob(['invalid'], { type: 'video/mp4' }));
      }
      return createUrl(file);
    };
  });
  await createVideoObservation(page, localFile);
  const overlay = page.locator('.video-error-overlay');
  await expect(overlay).toContainText('Votre navigateur ne peut pas lire');
  expect(await page.evaluate(() => window.videoAttempts)).toBe(2);

  await chooseFile(page, overlay.getByRole('button', { name: 'Sélectionner la vidéo' }), localFile);
  await expectLocalVideo(page);
  await expect(overlay).toHaveCount(0);
  expect(await page.evaluate(() => window.videoAttempts)).toBe(4);
});

test('lit, détache et resélectionne une vidéo locale de plus de 1 Go', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  const videoPath = testInfo.outputPath('observation-locale.mp4');
  await fs.mkdir(path.dirname(videoPath), { recursive: true });
  // Recreate fixtures/local-video.mp4 with
  // ffmpeg -f lavfi -i testsrc2=size=128x72:rate=24:duration=12 -c:v libx264 -preset veryfast -crf 30
  //   -threads 1 -g 12 -bf 0 -profile:v baseline -pix_fmt yuv420p -movflags +faststart -an fixtures/local-video.mp4
  // This generated MP4 has one track and a single chunk. Put the sparse
  // free box BEFORE the media data, keeping the last sample at EOF.
  const source = await fs.readFile(path.join(__dirname, 'fixtures', 'local-video.mp4'));
  const padding = 1_100_000_000 - source.length;
  const mdat = source.indexOf('mdat') - 4;
  const stco = source.indexOf('stco');
  expect(source.readUInt32BE(stco + 8)).toBe(1);
  expect(source.readUInt32BE(stco + 12)).toBe(mdat + 8);
  source.writeUInt32BE(mdat + 8 + padding, stco + 12);
  const free = Buffer.alloc(8);
  free.writeUInt32BE(padding, 0);
  free.write('free', 4);
  await fs.writeFile(videoPath, Buffer.concat([source.subarray(0, mdat), free]));
  await fs.truncate(videoPath, mdat + padding);
  await fs.appendFile(videoPath, source.subarray(mdat));
  try {
    await login(page, 522);
    const unexpectedRequests = [];
    page.context().on('request', (request) => {
      const headers = request.headers();
      if (/^(video\/|multipart\/form-data)/i.test(headers['content-type'] ?? '')
        || Number(headers['content-length'] ?? 0) > 65_536) {
        unexpectedRequests.push(request.url());
      }
    });
    await createVideoObservation(page, videoPath);
    const video = await expectLocalVideo(page);
    expect(await video.evaluate(async element => {
      element.muted = true;
      await element.play();
      const playing = !element.paused;
      element.pause();
      return playing && element.paused;
    })).toBe(true);
    await video.evaluate((element) => {
      element.currentTime = 1;
    });
    await expectSeekCompleted(video);

    const [panel] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByTitle('Détacher la vidéo', { exact: true }).click(),
    ]);
    await expect(panel.locator('.web-mode')).toContainText('Mode web');
    await expectLocalVideo(panel);
    await panel.close();

    const reattached = await expectLocalVideo(page);
    await reattached.evaluate(element => { element.currentTime = 1; });
    await expectSeekCompleted(reattached);
    await page.reload();
    await expect(page).toHaveURL(/#\/userspace\/observation/);
    await expect(page.locator('.video-error-overlay')).toContainText('Sélectionnez à nouveau la vidéo « observation-locale.mp4 »');
    await expect(page.locator('video')).toHaveCount(0);
    const selectAgain = page.locator('.video-error-overlay').getByRole('button', { name: 'Sélectionner la vidéo' });
    await expect(selectAgain).toBeVisible();
    await chooseFile(page, selectAgain, videoPath);
    const resumed = await expectLocalVideo(page);
    await expectSeekCompleted(resumed);
    expect(unexpectedRequests).toEqual([]);
    // Release the browser's reference before removing the sparse file.
    await page.locator('.q-drawer').getByText('Mes chroniques', { exact: true }).click();
    await expect(page.locator('video')).toHaveCount(0);
  } finally {
    await fs.rm(videoPath, { force: true });
  }
});

test('télécharge une image du graphe et un rapport d’erreur dans le navigateur', async ({ page }) => {
  await login(page, 523);
  await page.getByRole('button', { name: /Découvrir avec l'exemple intégré/ }).click();
  await page.locator('.q-drawer').getByText('Graphe', { exact: true }).click();
  await expect(page.locator('canvas:visible').first()).toBeVisible();
  await page.locator('.graph-header').getByRole('button', { name: 'Exporter', exact: true }).click();
  const menu = page.locator('.q-menu:visible');
  await menu.getByRole('button', { name: 'PNG', exact: true }).click();
  const [image] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    menu.getByRole('button', { name: 'Exporter', exact: true }).click(),
  ]);
  expect(image.suggestedFilename()).toMatch(/\.png$/);
  const png = await fs.readFile(await image.path());
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');

  const message = 'Erreur simulée par la recette des téléchargements';
  await page.evaluate((message) => {
    window.dispatchEvent(new ErrorEvent('error', { message, error: new Error(message) }));
  }, message);
  const [report] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.getByRole('dialog').getByRole('button', { name: 'Enregistrer le rapport', exact: true }).click(),
  ]);
  expect(report.suggestedFilename()).toMatch(/^actograph-error-\d{4}-\d{2}-\d{2}\.txt$/);
  expect(await fs.readFile(await report.path(), 'utf8')).toContain(message);
});
