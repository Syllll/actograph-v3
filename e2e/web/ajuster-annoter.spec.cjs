const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const { login, origin, collectPageErrors } = require('./helpers.cjs');

test.afterEach(require('./helpers.cjs').removeFixtureProfile);

const T0 = Date.parse('2026-01-15T12:00:00.000Z');
const SECOND = 1000;
const DAY = 86400 * SECOND;
const observable = (name, order) => ({ type: 'observable', name, order });
/** Relevés inventés, `[type, nom, rang dans le temps]` ; le rang est en secondes ou en jours. */
const READINGS = [
  ['start', '', 0], ['data', 'Salon', 0], ['data', 'Cuisine', 120], ['data', 'Appel', 210],
  ['data', 'Jardin', 300], ['stop', '', 480],
];

/** Chronique d'essai : une catégorie d'états, une d'événements. */
function chronicle(name, { meta, unit }) {
  const at = rank => new Date(T0 + rank * unit).toISOString();
  return {
    version: '1.0.0',
    exportedAt: at(0),
    observation: { name, mode: 'calendar', meta, createdAt: at(0), updatedAt: at(0) },
    protocol: {
      name,
      items: [
        { type: 'category', name: 'Lieu', action: 'continuous', order: 0,
          children: ['Salon', 'Cuisine', 'Jardin'].map(observable) },
        { type: 'category', name: 'Signes', action: 'discrete', order: 1, children: ['Appel', 'Rire'].map(observable) },
      ],
    },
    readings: READINGS.map(([type, label, rank], sortOrder) => ({ type, name: label, dateTime: at(rank), sortOrder })),
  };
}
const DIRECT = { meta: { chronicleType: 'direct' }, unit: SECOND };
const PARCOURS = {
  meta: { chronicleType: 'parcours', entryMode: 'manual', interface: 'atelier', timeZone: 'UTC', timeDisplayFormat: 'dateOnly' },
  unit: DAY,
};

async function importFile(page, file) {
  const imported = page.waitForResponse(response =>
    new URL(response.url()).pathname.endsWith('/observations/import') && response.request().method() === 'POST');
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText('Importer depuis un fichier', { exact: true })
      .or(page.getByRole('button', { name: 'Importer depuis un fichier', exact: true })).first().click(),
  ]);
  await picker.setFiles(file);
  const response = await imported;
  expect(response.status()).toBe(201);
  await expect(page.getByText('Chronique importée avec succès', { exact: true })).toBeVisible();
}

/** Chronique d'essai importée, ouverte sur son graphe. */
async function openChronicle(page, id, kind = DIRECT) {
  const unexpected = collectPageErrors(page);
  await page.addInitScript(() => { window.__ACTOGRAPH_E2E__ = true; });
  await login(page, id);
  const name = 'Séance ' + Date.now();
  const buffer = Buffer.from(JSON.stringify(chronicle(name, kind)));
  await importFile(page, { name: 'seance.jchronic', mimeType: 'application/json', buffer });
  await openGraph(page, kind === PARCOURS ? 'atelier' : 'analyse');
  return { name, unexpected };
}

async function openGraph(page, screen) {
  // Barre basse sur téléphone, menu latéral ailleurs.
  const label = screen === 'atelier' ? 'Atelier' : 'Graphe';
  await page.locator('.q-drawer').getByText(label, { exact: true })
    .or(page.locator('.mobile-nav').getByRole('button', { name: label, exact: true })).click();
  await expect(page).toHaveURL(new RegExp('#/userspace/' + screen));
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

/** Tous les relevés enregistrés, dans l'ordre : `['0 start ', '0 data Salon', …]`. */
async function savedReadings(page, name, unit = SECOND) {
  const { id } = await observationNamed(page, name);
  const { results } = await api(page, '/observations/readings/paginate', { observationId: id, limit: 100 });
  return results
    .map(reading => ({ ...reading, rank: (Date.parse(reading.dateTime) - T0) / unit }))
    .sort((a, b) => a.rank - b.rank || a.sortOrder - b.sortOrder)
    .map(({ rank, type, name: label }) => `${rank} ${type} ${label ?? ''}`);
}
const listOf = rows => rows.map(([type, label, rank]) => `${rank} ${type} ${label}`);
const ORIGINAL = listOf(READINGS);
/** Les relevés d'origine, « Cuisine » posée à un autre instant ; elle reste avant « Jardin ». */
const withKitchenAt = rank => listOf(READINGS
  .map(([type, label, initial]) => [type, label, label === 'Cuisine' ? rank : initial])
  .sort((a, b) => a[2] - b[2]));
const kitchenIn = list => Number(list.find(entry => entry.endsWith(' data Cuisine')).split(' ')[0]);

/** Choisit Ajuster et accepte l'avertissement de la première fois. */
async function chooseAdjust(page) {
  await page.getByTestId('graph-tool-adjust').click();
  await expect(page.getByTestId('adjust-consent-dialog')).toBeVisible();
  // L'accord enregistré redessine le graphe : un geste commencé avant serait perdu.
  const saved = page.waitForResponse(response =>
    response.request().method() === 'PATCH' && response.url().includes('/observations/') && response.ok());
  await page.getByTestId('adjust-consent-accept').click();
  await saved;
  await expect(page.getByTestId('adjust-consent-dialog')).toHaveCount(0);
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

/** Le déplacement de « Cuisine » vers la droite est annoncé et enregistré, lui seul ; rend son nouvel instant. */
async function expectKitchenMoved(page, name, unit) {
  // Dans le bandeau de l'outil : la barre du graphe reste accessible.
  await expect(page.locator('.graph-tool-strip').getByTestId('graph-adjust-feedback')).toContainText('Cuisine');
  await expect.poll(async () => kitchenIn(await savedReadings(page, name, unit))).toBeGreaterThan(120);
  const saved = await savedReadings(page, name, unit);
  const moved = kitchenIn(saved);
  expect(moved).toBeLessThan(300);
  expect(saved).toEqual(withKitchenAt(moved));
  return moved;
}

async function moveKitchen(page, name, unit) {
  await drag(page, await markOf(page, 'Cuisine'), 60);
  return expectKitchenMoved(page, name, unit);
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
  await expect.poll(() => savedReadings(page, name)).toEqual(withKitchenAt(moved));

  // Le menu écrit une action à part, annulable seule.
  const garden = await markOf(page, 'Jardin');
  await page.mouse.click(garden.x, garden.y);
  await page.getByTestId('adjust-menu-replace-Salon').click();
  await expect.poll(() => savedReadings(page, name))
    .toEqual(withKitchenAt(moved).map(entry => entry.replace('Jardin', 'Salon')));
  await page.getByTestId('graph-undo').click();
  await expect.poll(() => savedReadings(page, name)).toEqual(withKitchenAt(moved));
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
  expect(await savedReadings(page, name)).toEqual(withKitchenAt(moved));

  await page.getByTestId('graph-original-menu').click();
  await page.getByTestId('graph-original-restore').click();
  await page.getByTestId('restore-original-confirm').click();
  await expect.poll(() => savedReadings(page, name)).toEqual(ORIGINAL);
  expect(unexpected).toEqual([]);
});

test('Ajuster dans l’Atelier : déplace un bord de plage à la souris, puis annule', async ({ page }) => {
  const { name, unexpected } = await openChronicle(page, 745, PARCOURS);
  // Parcours : l'outil Ajuster est déjà choisi, sans avertissement.
  await expect(page.getByTestId('graph-tool-adjust')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('adjust-hint')).toBeVisible();
  const moved = await moveKitchen(page, name, DAY);
  // Dates seules : le bord est posé à midi d'un jour civil.
  expect(Number.isInteger(moved)).toBe(true);
  await page.getByTestId('graph-undo').click();
  await expect.poll(() => savedReadings(page, name, DAY)).toEqual(ORIGINAL);
  await expect(page.getByTestId('graph-undo')).toBeDisabled();
  expect(unexpected).toEqual([]);
});

test.describe('au doigt, sur téléphone', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });
  test.skip(({ browserName }) => browserName !== 'chromium',
    'Playwright ne sait poser et déplacer un doigt que par le protocole de Chromium.');

  test('Ajuster : balayer n’écrit rien, toucher ouvre le menu, appuyer une seconde puis glisser déplace', async ({ page }) => {
    const { name, unexpected } = await openChronicle(page, 746);
    await chooseAdjust(page);
    const session = await page.context().newCDPSession(page);
    const touch = (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    /** Pose le doigt, attend, le déplace de `dx`, le relève. */
    const finger = async ({ x, y }, { holdMs = 0, dx = 0 }) => {
      await touch('touchStart', [{ x, y }]);
      if (holdMs) await page.waitForTimeout(holdMs);
      for (let step = 1; dx && step <= 10; step += 1) await touch('touchMove', [{ x: x + dx * step / 10, y }]);
      await touch('touchEnd', []);
    };

    await finger(await markOf(page, 'Cuisine'), { dx: 60 });
    await expect(page.getByTestId('adjust-menu')).toHaveCount(0);
    await finger(await markOf(page, 'Cuisine'), {});
    await expect(page.getByTestId('adjust-menu-title')).toHaveText('Cuisine');
    await page.getByTestId('adjust-menu-close').tap();
    await expect(page.getByTestId('adjust-menu')).toHaveCount(0);
    await expect(page.getByTestId('graph-undo')).toBeDisabled();
    expect(await savedReadings(page, name)).toEqual(ORIGINAL);

    await finger(await markOf(page, 'Cuisine'), { holdMs: 1300, dx: 40 });
    await expectKitchenMoved(page, name);
    // Une seule action : le balayage et le toucher n'en ont pas fait.
    await page.getByTestId('graph-undo').tap();
    await expect.poll(() => savedReadings(page, name)).toEqual(ORIGINAL);
    await expect(page.getByTestId('graph-undo')).toBeDisabled();
    expect(unexpected).toEqual([]);
  });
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
  await page.getByTestId('annotation-validate').click();
  await expect(editor).toHaveCount(0);
  await expect.poll(async () => JSON.stringify((await observationNamed(page, name)).meta)).toContain(text);
}

/** Textes des annotations montrées par le graphe (crochet d'essai). */
const shownAnnotations = page => page.evaluate(() => window.__ACTOGRAPH_ANNOTATIONS__?.() ?? null);

test('Annoter : une bulle est retrouvée après rechargement, et l’interrupteur la masque', async ({ page }) => {
  const { name, unexpected } = await openChronicle(page, 743);
  await writeNote(page, name, 'Reprise du calme');
  expect(await savedReadings(page, name)).toEqual(ORIGINAL);

  await page.reload();
  await expect(page.getByTestId('graph-tools-bar')).toBeVisible();
  expect(JSON.stringify((await observationNamed(page, name)).meta)).toContain('Reprise du calme');
  await page.getByTestId('graph-display-menu').click();
  const toggle = page.getByTestId('graph-annotations-toggle');
  await expect(toggle).toBeVisible();
  await expect.poll(() => shownAnnotations(page)).toEqual(['Reprise du calme']);
  await toggle.click();
  await expect.poll(() => shownAnnotations(page)).toEqual([]);
  await toggle.click();
  await expect.poll(() => shownAnnotations(page)).toEqual(['Reprise du calme']);
  expect(unexpected).toEqual([]);
});

test('Annoter : une flèche couvre deux catégories ; « Tout afficher » ramène un temps étiré à la vue', async ({ page }) => {
  const { name, unexpected } = await openChronicle(page, 745);
  const zone = async () => (await observationNamed(page, name)).meta.annotations?.items[0];
  const rows = async () => (await zone())?.rows?.map(row => [row.category, row.observable].filter(Boolean).join(' '));
  await page.getByTestId('graph-tool-adjust').click();
  await page.getByTestId('adjust-consent-accept').click();
  const top = await markOf(page, 'Cuisine');
  const bottom = await markOf(page, 'Appel');

  await page.getByTestId('graph-tool-annotate').click();
  await page.getByTestId('graph-annotation-zone').click();
  await page.getByTestId('graph-annotation-style').click();
  await page.getByTestId('annotation-shape-arrow').click();
  await page.keyboard.press('Escape');
  await page.mouse.move(top.x, top.y);
  await page.mouse.down();
  await page.mouse.move((top.x + bottom.x) / 2, bottom.y, { steps: 4 });
  await page.mouse.move(bottom.x, bottom.y, { steps: 4 });
  await page.mouse.up();
  await page.getByTestId('annotation-editor').locator('textarea').fill('Service');
  await page.getByTestId('annotation-validate').click();
  await expect.poll(rows).toEqual(['Lieu', 'Signes']);

  // Un temps très étiré sort de la vue ; « Tout afficher » le ramène à sa largeur.
  const showAll = page.locator('[data-test=time-range-show-all]');
  await expect(showAll).toBeDisabled();
  await page.getByTestId('graph-display-menu').click();
  const stretch = await page.locator('.graph-display-menu .q-slider[aria-label="Étirer l\'axe du temps"]').boundingBox();
  await page.mouse.click(stretch.x + stretch.width - 2, stretch.y + stretch.height / 2);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await observationNamed(page, name)).meta.graphXStretch).toBe(3);
  await showAll.click();
  await expect.poll(async () => (await observationNamed(page, name)).meta.graphXStretch).toBeLessThan(1.5);
  await expect(showAll).toBeDisabled();
  expect((await zone()).rows).toHaveLength(2);
  expect(unexpected).toEqual([]);
});

test('Annoter : forme et couleur choisies, annotation masquée puis retrouvée dans la liste, synthèse gardée', async ({ page }) => {
  const { name, unexpected } = await openChronicle(page, 740);
  const saved = async () => (await observationNamed(page, name)).meta.annotations;
  await writeNote(page, name, 'Reprise du calme');

  await page.getByTestId('graph-annotations-list').click();
  const panel = page.getByTestId('annotations-panel');
  await panel.getByTestId('annotations-item-style').click();
  await page.getByTestId('annotation-shape-cloud').click();
  await page.getByTestId('annotation-color-blue').click();
  await expect.poll(async () => (await saved()).items[0]).toMatchObject({ shape: 'cloud', color: 'blue' });
  await page.keyboard.press('Escape');

  await panel.getByTestId('annotations-by-color').click();
  await panel.getByTestId('annotations-group-name').fill('Moments calmes');
  await panel.getByTestId('annotations-summary').fill('Une séance plutôt calme.');
  await panel.getByTestId('annotations-item-more').click();
  await page.getByTestId('annotations-item-toggle').click();
  await expect.poll(() => shownAnnotations(page)).toEqual([]);
  await expect.poll(saved).toMatchObject({
    summary: 'Une séance plutôt calme.', legend: { colors: { blue: 'Moments calmes' } }, items: [{ hidden: true }],
  });

  await page.reload();
  await expect(page.getByTestId('graph-tools-bar')).toBeVisible();
  await page.getByTestId('graph-tool-annotate').click();
  await page.getByTestId('graph-annotations-list').click();
  await expect(panel.getByTestId('annotations-summary')).toHaveValue('Une séance plutôt calme.');
  await panel.getByTestId('annotations-item-more').click();
  await page.getByTestId('annotations-item-toggle').click();
  await expect.poll(() => shownAnnotations(page)).toEqual(['Reprise du calme']);
  expect(await savedReadings(page, name)).toEqual(ORIGINAL);
  expect(unexpected).toEqual([]);
});

for (const { screen, kind, menus } of [
  { screen: 'Graphe', kind: DIRECT, menus: ['[data-testid=graph-display-menu]', '[data-testid=graph-history]', '[data-testid=graph-export-menu]'] },
  { screen: 'Atelier', kind: PARCOURS, menus: ['[data-testid=graph-display-menu]', '[data-testid=graph-history]'] },
]) {
  test(`${screen} : un clic sur le graphe ferme le menu ouvert, sans rien ajouter ni déplacer`, async ({ page }) => {
    // Fenêtre large : le menu le plus grand laisse voir le début du tracé.
    await page.setViewportSize({ width: 1900, height: 900 });
    const { name, unexpected } = await openChronicle(page, kind === DIRECT ? 738 : 739, kind);
    await page.getByTestId('graph-tool-annotate').click();
    const canvas = await page.locator('.canvas-container canvas').first().boundingBox();
    // Sur le tracé, là où l'outil pose une bulle, et hors des menus ouverts. L'Atelier range ses lignes en haut.
    const press = () => (kind === PARCOURS
      ? page.mouse.click(canvas.x + 140, canvas.y + 65)
      : page.mouse.click(canvas.x + 200, canvas.y + canvas.height / 2));
    const menu = page.locator('.q-menu');
    for (const button of menus) {
      await page.locator(button).click();
      await expect(menu).toBeVisible();
      await press();
      await expect(menu).toHaveCount(0);
    }

    // Une liste ouverte depuis la fenêtre ne la ferme pas ; un clic sur le graphe ferme les deux.
    const panel = page.locator('.graph-display-menu');
    if (kind === DIRECT) {
      await page.getByTestId('graph-display-menu').click();
      await panel.locator('.q-select').first().click();
      await expect(menu).toHaveCount(2);
      await page.getByRole('option').first().click();
      await expect(menu).toHaveCount(1);
      await expect(panel).toBeVisible();
      await panel.locator('.q-select').first().click();
      await expect(menu).toHaveCount(2);
      await press();
      await expect(menu).toHaveCount(0);
    }

    // Glisser une poignée de la réglette de temps ferme aussi le menu, sans la déplacer.
    await page.getByTestId('graph-display-menu').click();
    await expect(panel).toBeVisible();
    const thumb = page.locator('[data-test=time-range-thumb-start]');
    const before = await thumb.getAttribute('aria-valuenow');
    const box = await thumb.boundingBox();
    await page.mouse.click(box.x + box.width / 2 + 200, box.y + box.height / 2);
    await expect(menu).toHaveCount(0);
    expect(await thumb.getAttribute('aria-valuenow')).toBe(before);

    // Rien n'a été écrit ; le clic suivant sert de nouveau à l'outil.
    await expect(page.getByTestId('annotation-editor')).toHaveCount(0);
    expect(JSON.stringify((await observationNamed(page, name)).meta)).not.toContain('"annotations"');
    await press();
    await expect(page.getByTestId('annotation-editor')).toBeVisible();
    expect(unexpected).toEqual([]);
  });
}

/** La barre tient sur une rangée dans la largeur de l'écran, export compris, et rien ne défile de côté. */
async function expectBarFits(page, exportButton) {
  const overflow = () => page.evaluate(selector => {
    const bar = document.querySelector('.graph-bar').getBoundingClientRect();
    const last = document.querySelector(selector).getBoundingClientRect();
    const canvas = document.querySelector('.canvas-container').getBoundingClientRect();
    const host = document.querySelector('.canvas-container').closest('.q-splitter__before, .q-page').getBoundingClientRect();
    return {
      export: Math.max(0, Math.round(last.right - bar.right)),
      canvas: Math.max(0, Math.round(canvas.right - host.right)),
      page: document.documentElement.scrollWidth - window.innerWidth,
      rows: Math.round(bar.height / 60),
    };
  }, exportButton);
  await expect.poll(overflow).toEqual({ export: 0, canvas: 0, page: 0, rows: 1 });
}

test('Barre du graphe : tout tient sur une rangée quand la fenêtre se rétrécit', async ({ page }) => {
  await openChronicle(page, 747);
  await chooseAdjust(page);
  for (const width of [1440, 1200, 1100, 1024, 700]) {
    await page.setViewportSize({ width, height: 900 });
    await expectBarFits(page, '[data-testid=graph-export-menu]');
  }
});

test('Barre de l’Atelier : tout tient sur une rangée quand la fenêtre se rétrécit', async ({ page }) => {
  await openChronicle(page, 748, PARCOURS);
  for (const width of [1440, 1100, 1024, 744, 640]) {
    await page.setViewportSize({ width, height: 900 });
    await expectBarFits(page, '[data-test=atelier-export]');
  }
});

test('Pied de la colonne de l’Atelier : tout reste entier à l’écran', async ({ page }) => {
  await openChronicle(page, 749, PARCOURS);
  // Écran large : la réglette tient sur une ligne, moins haute que le pied. Marge d'arrondi : une fraction de pixel.
  for (const [width, height] of [[1720, 900], [1366, 768], [1024, 700]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('[data-test=atelier-add-first-event]')).toBeInViewport({ ratio: 0.95 });
    await expect(page.locator('[data-test=atelier-add-group]')).toBeInViewport({ ratio: 0.95 });
  }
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
  const first = await exportChronicle('aller.jchronic');
  const annotations = first.observation.meta.annotations;
  expect(JSON.stringify(annotations)).toContain('À revoir ensemble');

  await importFile(page, testInfo.outputPath('aller.jchronic'));
  const second = await exportChronicle('retour.jchronic');
  // Les identifiants du protocole changent à l'import ; tout le reste est conservé.
  const withoutIds = value => JSON.parse(JSON.stringify(value,
    (key, entry) => (['categoryId', 'observableId'].includes(key) ? undefined : entry)));
  expect(withoutIds(second.observation.meta.annotations)).toEqual(withoutIds(annotations));
  expect(second.readings).toEqual(first.readings);
  expect(unexpected).toEqual([]);
});
