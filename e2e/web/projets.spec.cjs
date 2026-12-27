const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const { chooseChronicleType, convertChronicleType, login, origin, removeFixtureProfile } = require('./helpers.cjs');

test.afterEach(removeFixtureProfile);

async function auth(page) {
  return { Authorization: 'Bearer ' + await page.evaluate(() => localStorage.getItem('token')) };
}

let day = 0;
/** Each chronicle has its own day, unless `on` places it on a given one. */
async function seed(page, name, first, change, duration, on = ++day) {
  const instant = seconds => new Date(Date.UTC(2026, 0, on, 9, 0, seconds)).toISOString();
  const data = {
    version: '1.0.0', exportedAt: instant(duration),
    observation: { name, mode: 'calendar', createdAt: instant(0), updatedAt: instant(duration) },
    protocol: { name: 'Poste', items: [{
      type: 'category', action: 'continuous', name: 'Activité', order: 0,
      children: [first, 'Classer'].map((name, order) => ({ type: 'observable', name, order })),
    }] },
    readings: [[0, 'start', ''], [0, 'data', first], [change, 'data', 'Classer'], [duration, 'stop', '']]
      .map(([s, type, name]) => ({ dateTime: instant(s), type, name })),
  };
  const response = await page.request.post(origin + '/api/observations/import', {
    headers: await auth(page),
    multipart: { file: { name: 'poste.jchronic', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) } },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()).id;
}

test('projet étudiant, rapprochement, statistiques, fichiers et séparation des comptes', async ({ page, browser }, testInfo) => {
  page.setDefaultTimeout(7500);
  await login(page, 961);
  const id = await seed(page, 'Matin', 'Lire', 15, 60);
  await seed(page, 'Midi', 'Lire', 90, 120);
  await seed(page, 'Soir', 'Déchiffrer', 12, 60);
  const text = name => page.getByText(name, { exact: true });
  const button = name => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const menu = name => page.locator('.q-menu').getByText(name, { exact: true });
  const nav = name => page.locator('.project-nav-steps').getByText(name, { exact: true });
  const row = name => page.locator('.chronicles-table tbody tr').filter({ hasText: name });
  const response = (method, suffix) => page.waitForResponse(r => r.request().method() === method && r.url().endsWith('/api/projects' + suffix));

  await page.locator('.q-drawer').getByText('Nouveau projet', { exact: true }).click();
  await dialog.getByLabel('Nom du projet').fill('Lecture');
  for (const name of ['Matin', 'Midi', 'Soir']) await dialog.getByRole('checkbox', { name }).click();
  const created = response('POST', '');
  await dialog.getByRole('button', { name: 'Créer', exact: true }).click();
  const project = await (await created).json();
  const patch = async trigger => {
    const saved = response('PATCH', '/' + project.id);
    await trigger.click();
    expect((await saved).status()).toBe(200);
  };
  await button('Ajouter un critère').click();
  await button('Moment').click();
  for (const [i, name] of ['Avant', 'Après'].entries()) {
    await dialog.getByLabel('Valeur ' + (i + 1)).fill(name);
  }
  await patch(button('Enregistrer'));
  for (const name of ['Matin', 'Midi', 'Soir']) {
    await row(name).locator('.project-value').click();
    await patch(menu(name === 'Soir' ? 'Après' : 'Avant'));
  }
  // The first criterion is already the one the project compares by.
  await expect(page.locator('.compare-by')).toContainText('Moment');
  await nav('Protocole').click();
  await page.locator('.protocol-ask').filter({ hasText: 'Déchiffrer' }).getByText('Oui, sous le nom…').click();
  await patch(menu('Lire'));
  await expect(page.locator('.protocol-ask')).toHaveCount(0);

  const download = async (label, ext) => {
    const pending = page.waitForEvent('download');
    if (ext === 'jproject') await nav(label).click();
    else {
      await button('Exporter').click();
      await menu(label).click();
    }
    const file = await pending;
    expect(file.suggestedFilename()).toMatch(new RegExp('\\.' + ext + '$'));
    const path = testInfo.outputPath('lecture.' + ext);
    await file.saveAs(path);
    return fs.readFile(path);
  };
  await nav('Graphe').click();
  await expect(page.locator('.project-svg rect[role=button]')).toHaveCount(3);
  await expect(page.locator('.student-watermark')).toBeVisible();
  await expect(page.getByTestId('project-axis')).toBeVisible();
  expect((await download('SVG', 'svg')).toString()).toContain('Accès étudiant');
  expect((await download('PNG', 'png')).toString('hex', 0, 8)).toBe('89504e470d0a1a0a');

  const reading = page.locator('.group-bars__row').filter({ hasText: 'Lire' });
  async function checkStats() {
    await nav('Statistiques').click();
    await expect(page.locator('.student-stats-notice')).toBeVisible();
    // (15/60 + 90/120)/2 = 50 %, pas 105/180. Après rapprochement, 12/60 = 20 %.
    await expect(reading.locator('.group-bars__value')).toHaveText(['50,0 %', '20,0 %']);
    await expect(reading.locator('.group-bars__dot')).toHaveCount(3);
  }
  await checkStats();
  const csv = (await download('CSV', 'csv')).toString();
  const numbers = csv.replaceAll('"', '').split(/\r?\n/).find(line => line.includes(';Matin;Activité;Lire;'))
    .split(';').slice(4).map(Number);
  expect(numbers).toEqual([60000, 15000, 1, 25, 60]);
  expect((await download('Excel', 'xlsx')).toString('ascii', 0, 2)).toBe('PK');
  await reading.getByRole('button', { name: /Matin.*25/ }).click();
  await button('Ouvrir').click();
  await expect(page.locator('.project-return')).toBeVisible();
  await expect(page.getByRole('row', { name: /Activité 2 1min 0s/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Par catégorie' }).click();
  await expect(page.locator('.statistics-cards')).toContainText('Activité');
  await button('Exporter').click();
  await button('CSV').click();
  const single = page.waitForEvent('download');
  await page.locator('.q-menu').getByRole('button', { name: 'Exporter' }).click();
  const individual = await fs.readFile(await (await single).path(), 'utf8');
  const singleNumbers = individual.split(/\r?\n/).find(line => line.startsWith('Lire,')).split(',').slice(-3).map(Number);
  expect(singleNumbers).toEqual([numbers[2], numbers[1] / 1000, numbers[3]]);
  await button('Revenir au projet Lecture').click();
  const buffer = await download('Exporter le projet', 'jproject');
  expect(JSON.parse(buffer).chronicles).toHaveLength(3);

  const other = await browser.newPage({ locale: 'fr-FR' });
  try {
    await login(other, 962);
    const headers = await auth(other);
    const url = origin + '/api/projects';
    expect(await (await other.request.get(url, { headers })).json()).toEqual([]);
    expect((await other.request.get(url + '/' + project.id + '/export', { headers })).status()).toBe(404);
    expect((await other.request.post(url, { headers, data: { name: 'Essai', add: [id] } })).status()).toBe(404);
  } finally {
    await removeFixtureProfile({ context: other.context() });
    await other.close();
  }
  const chooser = page.waitForEvent('filechooser');
  await text('Importer depuis un fichier').click();
  const imported = response('POST', '/import');
  await (await chooser).setFiles({ name: 'lecture.jproject', mimeType: 'application/json', buffer });
  const copy = await (await imported).json();
  expect(copy.id).not.toBe(project.id);
  expect(copy.members.map(m => m.observationId)).not.toContain(id);
  await expect(row('Matin (2)')).toBeVisible();
  await checkStats();
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = page.locator('.mobile-nav');
  await mobile.getByRole('button', { name: 'Graphe' }).click();
  await expect(page.locator('.project-svg')).toBeInViewport();
  await mobile.getByRole('button', { name: 'Chroniques', exact: true }).click();
  await button('Actions de la chronique « Matin (2) »').click();
  await menu('Supprimer la chronique…').click();
  await expect(dialog).toContainText(copy.name);
  await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page.locator('.chronicles-table tbody tr')).toHaveCount(2);
});

async function openPair(page, student) {
  await login(page, student);
  const a = await seed(page, 'Matin', 'Lire', 15, 60);
  const b = await seed(page, 'Soir', 'Déchiffrer', 12, 60);
  const response = await page.request.post(origin + '/api/projects', {
    headers: await auth(page), data: { name: 'Horaires', add: [a, b] },
  });
  expect(response.status(), await response.text()).toBe(201);
  await page.reload();
  await page.locator('.observation-item').getByText('Horaires', { exact: true }).click();
  await page.locator('.project-nav-steps').getByText('Chroniques', { exact: true }).click();
  await expect(page.locator('.chronicle-link')).toHaveCount(2);
}

test('changer de chronique dans un projet remplace aussi le protocole en cours d’édition', async ({ page }) => {
  await openPair(page, 963);
  await page.getByRole('button', { name: 'Matin', exact: true }).click();
  const nav = page.locator('.chronicle-nav-block');
  await nav.getByText('Protocole', { exact: true }).click();
  const tree = page.locator('.q-tree');
  await expect(tree).toContainText('Lire');
  await page.getByRole('button', { name: 'Chronique suivante' }).click();
  await expect(page.getByTestId('chronicle-header')).toContainText('Soir');
  await expect(tree).toContainText('Déchiffrer');
  await expect(tree).not.toContainText('Lire');
  await page.getByRole('button', { name: 'Chronique précédente' }).click();
  await expect(tree).toContainText('Lire');
  await expect(page).toHaveURL(/userspace\/protocol$/);
});

test('la réglette du graphe de projet suit la place disponible sans erreur de redimensionnement', async ({ page }) => {
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  await openPair(page, 968);
  await page.locator('.project-nav-steps').getByText('Graphe', { exact: true }).click();
  const slider = page.locator('.time-range-slider');
  await expect(slider).toBeVisible();
  const trackAboveFields = () => slider.evaluate(el => {
    const track = el.querySelector('.time-range-track-wrapper').getBoundingClientRect();
    const field = el.querySelector('.time-range-field-wrapper').getBoundingClientRect();
    return track.bottom <= field.top;
  });
  await expect.poll(trackAboveFields).toBe(true);
  await page.setViewportSize({ width: 1920, height: 900 });
  await expect.poll(trackAboveFields).toBe(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(trackAboveFields).toBe(true);
  expect(unexpected).toEqual([]);
});

test('depuis le projet, un nouveau Parcours arrive à l’Atelier et la liste suit sa conversion', async ({ page }) => {
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  await openPair(page, 964);
  const drawer = page.locator('.q-drawer');
  const dialog = page.getByRole('dialog');
  await drawer.locator('.project-nav-steps').getByText('Graphe', { exact: true }).click();
  await expect(page.getByTestId('project-axis')).toBeVisible();
  await drawer.getByText('Nouvelle chronique', { exact: true }).click();
  await chooseChronicleType(page, 'Parcours');
  await dialog.locator('input[type=text]').first().fill('Mon parcours');
  await dialog.getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page).toHaveURL(/userspace\/atelier$/);
  await expect(drawer.locator('.project-nav-block')).toHaveCount(0);
  await expect(drawer.locator('.chronicle-subitems')).toContainText('Atelier');
  await drawer.getByText('Mes chroniques', { exact: true }).click();
  const row = page.locator('.observation-item').filter({ hasText: 'Mon parcours' });
  await expect(row).toContainText('Parcours');
  await convertChronicleType(page, 'manual', { chip: drawer.locator('.chronicle-type-chip') });
  await expect(row).toContainText('Saisie manuelle');
  await expect(drawer.locator('.chronicle-subitems')).not.toContainText('Atelier');
  await expect(drawer.locator('.chronicle-subitems')).toContainText('Protocole');
  expect(unexpected).toEqual([]);
});

test('réessayer après la fermeture d’un autre onglet ouvre bien la chronique du projet', async ({ page, context }) => {
  await openPair(page, 965);
  const other = await context.newPage();
  await other.goto(origin + '/#/userspace/home');
  await other.locator('.observation-item').getByText('Horaires', { exact: true }).click();
  await other.locator('.project-nav-steps').getByText('Chroniques', { exact: true }).click();
  await other.getByRole('button', { name: 'Matin', exact: true }).click();
  await expect(other.locator('.project-return')).toBeVisible();
  await page.bringToFront();
  await page.getByRole('button', { name: 'Matin', exact: true }).click();
  const retry = page.getByRole('dialog').getByRole('button', { name: 'Réessayer' });
  await expect(retry).toBeVisible();
  await other.close();
  await retry.click();
  await expect(page.getByTestId('chronicle-header')).toContainText('Matin');
  await expect(page.locator('.project-return')).toBeVisible();
  await expect(page).toHaveURL(/userspace\/analyse$/);
});

test('une même séance se déclare à la main, change de référence et se compte de nouveau à part', async ({ page }) => {
  await openPair(page, 966);
  const act = async (name, label) => {
    await page.getByRole('button', { name: `Actions de la chronique « ${name} »` }).click();
    await page.locator('.q-menu').getByText(label, { exact: true }).click();
    await expect(page.locator('.q-menu')).toHaveCount(0);
  };
  const seconds = page.locator('.chronicles-table tr.is-second');
  await act('Soir', 'Même observation qu’une autre chronique…');
  await page.getByRole('dialog').getByRole('radio', { name: /^Matin/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  await expect(seconds).toHaveCount(1);
  await expect(seconds).toContainText('Même observation que « Matin »');
  await act('Soir', 'Compter celle-ci plutôt que « Matin »');
  await expect(seconds).toContainText('Même observation que « Soir »');
  await act('Matin', 'Ce n’est pas la même observation : la compter aussi');
  await expect(seconds).toHaveCount(0);
  await expect(page.locator('.chronicle-link')).toHaveCount(2);
});

test('les flèches du projet passent du graphe à l’Atelier pour un membre converti en Parcours', async ({ page }) => {
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  await openPair(page, 967);
  await page.getByRole('button', { name: 'Soir', exact: true }).click();
  await convertChronicleType(page, 'parcours');
  await expect(page).toHaveURL(/userspace\/atelier$/);
  await page.getByRole('button', { name: 'Revenir au projet Horaires' }).click();
  await expect(page.locator('.chronicles-table')).toContainText('C’est un Parcours, en dates et en années : pas compté dans les statistiques');
  await page.getByRole('button', { name: 'Matin', exact: true }).click();
  await expect(page).toHaveURL(/userspace\/analyse$/);
  const nav = page.locator('.chronicle-subitems');
  await expect(nav).toContainText('Protocole');
  await page.getByRole('button', { name: 'Chronique suivante' }).click();
  await expect(page).toHaveURL(/userspace\/atelier$/);
  await expect(nav).toContainText('Atelier');
  await expect(nav).not.toContainText('Protocole');
  await page.getByRole('button', { name: 'Chronique précédente' }).click();
  await expect(page).toHaveURL(/userspace\/analyse$/);
  await expect(nav).toContainText('Protocole');
  await expect(nav).not.toContainText('Atelier');
  expect(unexpected).toEqual([]);
});

test('sans critère, « Comparer par » propose d’en créer un, et le choix reste réversible', async ({ page }) => {
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  await openPair(page, 969);
  const nav = name => page.locator('.project-nav-steps').getByText(name, { exact: true }).click();
  const option = name => page.getByRole('option', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const create = 'Créer un critère pour comparer…';
  const cards = page.locator('.compare-by');

  await nav('Statistiques');
  await cards.click();
  await option('Toutes ensemble, sans les comparer').click();
  await cards.click();
  await option(create).click();
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(cards).toContainText('Toutes ensemble, sans les comparer');

  await nav('Graphe');
  await page.getByRole('button', { name: 'Affichage', exact: true }).click();
  await cards.click();
  await option(create).click();
  await dialog.locator('input').first().fill('Moment');
  for (const [i, name] of ['Avant', 'Après'].entries()) await dialog.getByLabel('Valeur ' + (i + 1)).fill(name);
  await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page).toHaveURL(/userspace\/project\/chronicles$/);
  await expect(page.getByText('Donnez maintenant une valeur à chaque chronique')).toBeVisible();
  await expect(cards).toContainText('Moment');
  for (const name of ['Toutes ensemble, sans les comparer', 'Moment']) {
    await cards.click();
    await option(name).click();
    await expect(cards).toContainText(name);
  }
  expect(unexpected).toEqual([]);
});

async function openCopies(page, student) {
  await login(page, student);
  const ids = [];
  for (const name of ['Matin', 'Copie de Matin']) ids.push(await seed(page, name, 'Lire', 15, 60, 20));
  ids.push(await seed(page, 'Soir', 'Déchiffrer', 12, 60));
  const response = await page.request.post(origin + '/api/projects', {
    headers: await auth(page), data: { name: 'Copies', add: ids },
  });
  expect(response.status(), await response.text()).toBe(201);
  await page.reload();
  await page.locator('.observation-item').getByText('Copies', { exact: true }).click();
  await page.locator('.project-nav-steps').getByText('Chroniques', { exact: true }).click();
  const alert = page.locator('.dup');
  await expect(alert).toContainText('« Matin » et « Copie de Matin »');
  await alert.getByRole('button', { name: 'Indiquer ce qu’elles montrent' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('li')).toHaveCount(2);
  await expect(dialog).not.toContainText('Soir');
  return { ids, alert, dialog };
}

test('même période : une copie en trop quitte le projet sans être supprimée', async ({ page }) => {
  const { ids, alert, dialog } = await openCopies(page, 970);
  await dialog.getByRole('radio', { name: 'L’une est une copie, ajoutée au projet par erreur' }).click();
  await dialog.getByRole('button', { name: /^Retirer.*Copie de Matin/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(alert).toHaveCount(0);
  await expect(page.locator('.chronicle-link')).toHaveText(['Matin', 'Soir']);
  const kept = await page.request.get(origin + '/api/observations/' + ids[1], { headers: await auth(page) });
  expect(kept.status()).toBe(200);
});

test('même période : deux observateurs, une seule référence comptée et l’accord mesuré', async ({ page }) => {
  const { alert, dialog } = await openCopies(page, 971);
  await dialog.getByRole('radio', { name: 'Plusieurs observateurs ont suivi la même personne ou le même poste' }).click();
  await dialog.getByRole('radio', { name: 'Copie de Matin', exact: true }).click();
  await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(alert).toHaveCount(0);
  await expect(page.locator('.chronicles-table tr.is-second')).toContainText('Même observation que « Copie de Matin »');
  const nav = name => page.locator('.project-nav-steps').getByText(name, { exact: true }).click();
  await nav('Graphe');
  await expect(page.locator('.project-graph svg text').filter({ hasText: 'pas comptée' })).toHaveCount(1);
  await nav('Statistiques');
  await page.getByRole('button', { name: 'Voir si les observateurs ont relevé la même chose' }).click();
  await expect(page.getByTestId('agreement-facts')).toBeVisible();
  await expect(page.locator('.big').first()).toContainText('100');
  await page.reload();
  await expect(alert).toHaveCount(0);
});
