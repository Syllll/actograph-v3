const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const { login, origin } = require('./helpers.cjs');

test.afterEach(require('./helpers.cjs').removeFixtureProfile);

/** Chronique « En direct » inventée : une catégorie d'états, une d'événements. */
const T0 = Date.parse('2026-01-15T09:00:00.000Z');
const at = seconds => new Date(T0 + seconds * 1000).toISOString();
const observable = (name, order) => ({ type: 'observable', name, order });
const chronicle = name => ({
  version: '1.0.0',
  exportedAt: at(0),
  observation: { name, mode: 'calendar', meta: { chronicleType: 'direct' }, createdAt: at(0), updatedAt: at(0) },
  protocol: {
    name,
    items: [
      { type: 'category', name: 'Lieu', action: 'continuous', order: 0,
        children: ['Salon', 'Cuisine', 'Jardin'].map(observable) },
      { type: 'category', name: 'Signes', action: 'discrete', order: 1, children: ['Appel', 'Rire'].map(observable) },
    ],
  },
  readings: [
    ['start', '', 0], ['data', 'Salon', 0], ['data', 'Cuisine', 120], ['data', 'Appel', 210],
    ['data', 'Jardin', 300], ['stop', '', 480],
  ].map(([type, label, seconds], sortOrder) => ({ type, name: label, dateTime: at(seconds), sortOrder })),
});

async function importFile(page, file) {
  const imported = page.waitForResponse(response =>
    response.url().endsWith('/observations/import') && response.request().method() === 'POST');
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText('Importer depuis un fichier', { exact: true }).click(),
  ]);
  await picker.setFiles(file);
  const response = await imported;
  expect(response.status()).toBe(201);
  await expect(page.getByText('Chronique importée avec succès', { exact: true })).toBeVisible();
}

/** Chronique d'essai importée, ouverte sur la page Graphe, dessin terminé. */
async function openChronicle(page, id) {
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  await page.addInitScript(() => { window.__ACTOGRAPH_E2E__ = true; });
  await login(page, id);
  const name = 'Séance ' + Date.now();
  const buffer = Buffer.from(JSON.stringify(chronicle(name)));
  await importFile(page, { name: 'seance.jchronic', mimeType: 'application/json', buffer });
  await openGraph(page);
  return { name, unexpected };
}

async function openGraph(page) {
  await page.locator('.q-drawer').getByText('Graphe', { exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/analyse/);
  await expect(page.getByTestId('graph-tools-bar')).toBeVisible();
}

async function api(page, path, params) {
  const token = await page.evaluate(() => localStorage.getItem('token'));
  const response = await page.request.get(origin + '/api' + path, {
    headers: { Authorization: 'Bearer ' + token }, params,
  });
  expect(response.ok()).toBe(true);
  return response.json();
}

const observationNamed = async (page, name) =>
  (await api(page, '/observations')).find(observation => observation.name === name);

/** Secondes, depuis le début, des relevés de la chronique enregistrée : `{ Salon: 0, … }`. */
async function savedReadings(page, name) {
  const { id } = await observationNamed(page, name);
  const { results } = await api(page, '/observations/readings/paginate', { observationId: id, limit: 100 });
  return Object.fromEntries(results.filter(reading => reading.type === 'data')
    .map(reading => [reading.name, (Date.parse(reading.dateTime) - T0) / 1000]));
}
const ORIGINAL = { Salon: 0, Cuisine: 120, Appel: 210, Jardin: 300 };

/** Choisit Ajuster et accepte l'avertissement de la première fois. */
async function chooseAdjust(page) {
  await page.getByTestId('graph-tool-adjust').click();
  await expect(page.getByTestId('adjust-consent-dialog')).toBeVisible();
  await page.getByTestId('adjust-consent-accept').click();
  await expect(page.getByTestId('adjust-hint')).toBeVisible();
}

/** Repère d'un observable sur le canevas, en coordonnées de la fenêtre (crochet d'essai). */
async function markOf(page, observableName) {
  let found;
  await expect.poll(async () => {
    const previous = found;
    found = await page.evaluate(wanted => (window.__ACTOGRAPH_ADJUST_TARGETS__?.() ?? [])
      .find(target => target.kind === 'mark' && target.observableName === wanted && target.offered), observableName);
    // Deux lectures identiques : le dessin ne bouge plus.
    return !!found && found.x === previous?.x && found.y === previous?.y;
  }).toBe(true);
  return found;
}

async function drag(page, from, dx) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y, { steps: 5 });
  await page.mouse.move(from.x + dx, from.y, { steps: 5 });
  await page.mouse.up();
}

/** Déplace « Cuisine » vers la droite et rend son nouvel instant enregistré. */
async function moveKitchen(page, name) {
  await drag(page, await markOf(page, 'Cuisine'), 60);
  await expect(page.getByTestId('graph-adjust-feedback')).toContainText('Cuisine');
  await expect.poll(async () => (await savedReadings(page, name)).Cuisine).toBeGreaterThan(120);
  const { Cuisine: moved, ...others } = await savedReadings(page, name);
  const { Cuisine, ...untouched } = ORIGINAL;
  expect(moved).toBeLessThan(ORIGINAL.Jardin);
  expect(others).toEqual(untouched);
  return moved;
}

test('Ajuster : déplace un changement après l’avertissement, annule, rétablit ; un clic n’écrit rien', async ({ page }) => {
  const { name, unexpected } = await openChronicle(page, 741);
  await expect(page.getByTestId('adjust-hint')).toHaveCount(0);
  await expect(page.getByTestId('graph-undo')).toBeDisabled();

  // Refuser l'avertissement laisse l'outil Consulter.
  await page.getByTestId('graph-tool-adjust').click();
  await page.getByTestId('adjust-consent-cancel').click();
  await expect(page.getByTestId('adjust-consent-dialog')).toHaveCount(0);
  await expect(page.getByTestId('adjust-hint')).toHaveCount(0);
  await chooseAdjust(page);

  // Un clic ouvre le menu ; le fermer ne change rien.
  const mark = await markOf(page, 'Cuisine');
  await page.mouse.click(mark.x, mark.y);
  await expect(page.getByTestId('adjust-menu-title')).toHaveText('Cuisine');
  await page.getByTestId('adjust-menu-close').click();
  await expect(page.getByTestId('adjust-menu')).toHaveCount(0);
  expect(await savedReadings(page, name)).toEqual(ORIGINAL);
  await expect(page.getByTestId('graph-undo')).toBeDisabled();

  const moved = await moveKitchen(page, name);
  await page.getByTestId('graph-undo').click();
  await expect.poll(() => savedReadings(page, name)).toEqual(ORIGINAL);
  await expect(page.getByTestId('graph-undo')).toBeDisabled();
  await page.getByTestId('graph-redo').click();
  await expect.poll(() => savedReadings(page, name)).toEqual({ ...ORIGINAL, Cuisine: moved });

  // Le menu écrit une action à part, annulable seule.
  const garden = await markOf(page, 'Jardin');
  await page.mouse.click(garden.x, garden.y);
  await page.getByTestId('adjust-menu-replace-Salon').click();
  await expect.poll(async () => Object.keys(await savedReadings(page, name))).not.toContain('Jardin');
  await page.getByTestId('graph-undo').click();
  await expect.poll(() => savedReadings(page, name)).toEqual({ ...ORIGINAL, Cuisine: moved });
  expect(unexpected).toEqual([]);
});

test('Ajuster : rétablit les relevés d’origine après confirmation', async ({ page }) => {
  const { name, unexpected } = await openChronicle(page, 742);
  await chooseAdjust(page);
  const moved = await moveKitchen(page, name);

  const dialog = page.getByTestId('restore-original-dialog');
  await page.getByTestId('graph-original-menu').click();
  await page.getByTestId('graph-original-restore').click();
  await expect(page.getByTestId('restore-original-message')).toBeVisible();
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await savedReadings(page, name)).Cuisine).toBe(moved);

  await page.getByTestId('graph-original-menu').click();
  await page.getByTestId('graph-original-restore').click();
  await page.getByTestId('restore-original-confirm').click();
  await expect.poll(() => savedReadings(page, name)).toEqual(ORIGINAL);
  expect(unexpected).toEqual([]);
});

/** Pose une bulle au milieu du tracé et y écrit un texte. */
async function writeNote(page, name, text) {
  await page.getByTestId('graph-tool-annotate').click();
  await page.getByTestId('graph-annotation-note').click();
  const canvas = await page.locator('.canvas-container canvas').first().boundingBox();
  await page.mouse.click(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  const editor = page.getByTestId('annotation-editor');
  await expect(editor).toBeVisible();
  await editor.locator('textarea').fill(text);
  await page.getByTestId('annotation-close').click();
  await expect(editor).toHaveCount(0);
  await expect.poll(async () => JSON.stringify((await observationNamed(page, name)).meta)).toContain(text);
}

/** Le canevas ne se lit pas : ce que l'interrupteur change se voit sur l'image. */
const picture = page => page.locator('.canvas-container').screenshot();

test('Annoter : une bulle est retrouvée après rechargement, et l’interrupteur la masque', async ({ page }) => {
  const { name, unexpected } = await openChronicle(page, 743);
  await writeNote(page, name, 'Reprise du calme');
  expect(await savedReadings(page, name)).toEqual(ORIGINAL);

  await page.reload();
  await expect(page.getByTestId('graph-tools-bar')).toBeVisible();
  expect(JSON.stringify((await observationNamed(page, name)).meta)).toContain('Reprise du calme');
  const toggle = page.getByTestId('graph-annotations-toggle');
  await expect(toggle).toBeVisible();
  await page.mouse.move(0, 0);
  // Deux images identiques de suite : le dessin est terminé.
  let shown;
  await expect.poll(async () => {
    const previous = shown;
    shown = await picture(page);
    return !!previous && shown.equals(previous);
  }).toBe(true);
  await toggle.click();
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await picture(page)).equals(shown)).toBe(false);
  await toggle.click();
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await picture(page)).equals(shown)).toBe(true);
  expect(unexpected).toEqual([]);
});

test('Export puis réimport : les annotations sont conservées', async ({ page }, testInfo) => {
  const { name, unexpected } = await openChronicle(page, 744);
  await writeNote(page, name, 'À revoir ensemble');

  const exportChronicle = async (file) => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByText('Exporter la chronique', { exact: true }).click(),
    ]);
    await download.saveAs(testInfo.outputPath(file));
    return JSON.parse(await fs.readFile(testInfo.outputPath(file), 'utf8'));
  };
  const first = await exportChronicle('export.jchronic');
  const annotations = first.observation.meta.annotations;
  expect(JSON.stringify(annotations)).toContain('À revoir ensemble');

  await importFile(page, testInfo.outputPath('export.jchronic'));
  const second = await exportChronicle('retour.jchronic');
  // Les identifiants du protocole changent à l'import ; tout le reste est conservé.
  const withoutIds = value => JSON.parse(JSON.stringify(value,
    (key, entry) => (['categoryId', 'observableId'].includes(key) ? undefined : entry)));
  expect(withoutIds(second.observation.meta.annotations)).toEqual(withoutIds(annotations));
  expect(second.readings).toEqual(first.readings);
  expect(unexpected).toEqual([]);
});
