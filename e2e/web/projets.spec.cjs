const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const { chooseChronicleType, convertChronicleType, login, origin, removeFixtureProfile, collectPageErrors } = require('./helpers.cjs');

test.afterEach(removeFixtureProfile);

async function auth(page) {
  return { Authorization: 'Bearer ' + await page.evaluate(() => localStorage.getItem('token')) };
}

let day = 0;
/** Each chronicle has its own day, unless `on` places it on a given one. */
async function seed(page, name, first, change, duration, on = ++day, colors = {}) {
  const instant = seconds => new Date(Date.UTC(2026, 0, on, 9, 0, seconds)).toISOString();
  const data = {
    version: '1.0.0', exportedAt: instant(duration),
    observation: { name, mode: 'calendar', createdAt: instant(0), updatedAt: instant(duration) },
    protocol: { name: 'Poste', items: [{
      type: 'category', action: 'continuous', name: 'Activité', order: 0,
      children: [first, 'Classer'].map((name, order) => ({
        type: 'observable', name, order, ...(colors[name] && { graphPreferences: { color: colors[name] } }),
      })),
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

const nav = (page, name) => page.locator('.project-nav-steps').getByText(name, { exact: true });
const menu = (page, name) => page.locator('.q-menu').getByText(name, { exact: true });
/** The newest dialog: the group picker and the help open over the project window. */
const top = page => page.getByRole('dialog').last();
const response = (page, method, suffix) =>
  page.waitForResponse(r => r.request().method() === method && r.url().endsWith('/api/projects' + suffix));
const noScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** Opens the creation window and chooses a situation: step 2 follows. */
async function startProject(page, situation) {
  await page.locator('.q-drawer').getByText('Nouveau projet', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: situation }).click();
}

/** Ticks chronicles in the picker which is open over the window, then adds them. */
async function pickChronicles(page, names) {
  const picker = top(page);
  await expect(picker.getByRole('status')).toHaveText('0 choisies (300 au plus)');
  await expect(picker.locator('[role=checkbox][aria-checked=true]')).toHaveCount(0);
  for (const name of names) await picker.getByRole('checkbox', { name, exact: true }).click();
  await picker.getByRole('button', { name: /^Ajouter \d+ chroniques?$/ }).click();
  // Only the project window stays.
  await expect(page.getByRole('dialog')).toHaveCount(1);
}

test('projet « avant et après » : création en deux étapes, observable choisi, statistiques, fichiers et séparation des comptes', async ({ page, browser }, testInfo) => {
  page.setDefaultTimeout(7500);
  await login(page, 961);
  const id = await seed(page, 'Matin', 'Lire', 15, 60);
  await seed(page, 'Midi', 'Lire', 90, 120);
  await seed(page, 'Soir', 'Déchiffrer', 12, 60);
  const text = name => page.getByText(name, { exact: true });
  const button = name => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const row = name => page.locator('.groups .item').filter({ hasText: name });

  // Step 1: six equal choices, none ticked, nothing said about the chronicles.
  await page.locator('.q-drawer').getByText('Nouveau projet', { exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Que voulez-vous faire ?' })).toBeVisible();
  await expect(dialog.locator('button.choice')).toHaveCount(6);
  await expect(dialog.locator('[aria-current], [aria-pressed=true], [role=checkbox], [role=radio]')).toHaveCount(0);
  await expect(dialog).not.toContainText(/de vos chroniques|ont avant/);
  await dialog.getByRole('button', { name: /Avant et après un changement/ }).click();

  // Step 2: empty groups. Nothing is placed, the project has no name, the button says why it waits.
  await expect(dialog.getByRole('heading', { name: 'Avant ou après le changement ?' })).toBeVisible();
  await expect.poll(() => dialog.locator('input.box__name').evaluateAll(l => l.map(input => input.value)))
    .toEqual(['Avant le changement', 'Après le changement']);
  await expect(dialog.locator('[data-chronicle]')).toHaveCount(0);
  await expect(dialog.locator('.loose')).toHaveCount(0);
  await expect(dialog.getByRole('textbox', { name: 'Nom du projet' })).toHaveValue('');
  const before = dialog.getByRole('region', { name: 'Avant le changement' });
  const after = dialog.getByRole('region', { name: 'Après le changement' });
  await expect(before).toContainText('aucune chronique');
  await expect(after).toContainText('aucune chronique');
  const go = dialog.getByRole('button', { name: 'Voir la comparaison', exact: true });
  const why = dialog.locator('#wizard-why');
  await expect(go).toBeDisabled();
  await expect(why).toHaveText('Il faut au moins deux groupes contenant chacun une chronique.');
  // The user places the chronicles, from each group.
  await before.getByRole('button', { name: 'Ajouter des chroniques : Avant le changement' }).click();
  await pickChronicles(page, ['Matin', 'Midi']);
  await expect(before).toContainText('2 chroniques');
  await expect(dialog.getByRole('button', { name: 'Ajouter des chroniques', exact: true })).toHaveCount(0);
  await after.getByRole('button', { name: 'Ajouter des chroniques : Après le changement' }).click();
  await pickChronicles(page, ['Soir']);
  await expect(after).toContainText('1 chronique');
  await expect(dialog.locator('.loose')).toHaveCount(0);
  await expect(go).toBeDisabled();
  await expect(why).toHaveText('Donnez un nom au projet.');
  await dialog.getByLabel('Nom du projet').fill('Lecture');
  await expect(why).toHaveText('');
  await expect(go).toBeEnabled();
  const created = response(page, 'POST', '');
  await go.click();
  const project = await (await created).json();
  const patch = async trigger => {
    const saved = response(page, 'PATCH', '/' + project.id);
    await trigger.click();
    expect((await saved).status()).toBe(200);
  };

  // The comparison page chooses nothing: no observable, no sentence, the protocol order.
  await expect(page.getByRole('heading', { name: 'Comparer « Avant le changement » et « Après le changement »' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Quel observable voulez-vous comparer ?' })).toBeVisible();
  const answer = page.locator('.answer');
  await expect(page.locator('.pick__code')).toHaveText(['Lire', 'Classer']);
  await expect(page.locator('.pick__code[aria-pressed=true]')).toHaveCount(0);
  await expect(answer).not.toContainText('occupe');
  await expect(answer).not.toContainText('Différences claires');
  // « Déchiffrer » is named in one chronicle only: the user says what it is, nothing is merged for them.
  await nav(page, 'Observables').click();
  await page.locator('.protocol-ask').filter({ hasText: 'Déchiffrer' }).getByText('Oui, sous le nom…').click();
  await patch(menu(page, 'Lire'));
  await expect(page.locator('.protocol-ask')).toHaveCount(0);

  await nav(page, 'Comparaison').click();
  await button('Lire').click();
  await expect(page.locator('.pick__code[aria-pressed=true]')).toHaveText('Lire');
  await expect(answer).toContainText('Après le changement, « Lire » occupe 20 % du temps, contre 25 à 75 % avant.');

  const download = async (label, ext) => {
    const pending = page.waitForEvent('download');
    if (ext === 'jproject') await nav(page, label).click();
    else if (ext === 'svg' || ext === 'png') {
      await button('Exporter').click();
      await menu(page, 'Image ' + label).click();
    } else {
      await button('Exporter').click();
      await menu(page, label).click();
    }
    const file = await pending;
    expect(file.suggestedFilename()).toMatch(new RegExp('\\.' + ext + '$'));
    const path = testInfo.outputPath('lecture.' + ext);
    await file.saveAs(path);
    return fs.readFile(path);
  };
  await expect(page.locator('.project-svg rect[role=button]')).toHaveCount(3);
  await expect(page.locator('.student-watermark').first()).toBeVisible();
  await expect(page.getByTestId('project-axis')).toBeVisible();
  expect((await download('SVG', 'svg')).toString()).toContain('Accès étudiant');
  expect((await download('PNG', 'png')).toString('hex', 0, 8)).toBe('89504e470d0a1a0a');

  const reading = page.locator('.group-bars__row').filter({ hasText: 'Lire' });
  async function checkStats() {
    await nav(page, 'Statistiques').click();
    await expect(page.locator('.student-stats-notice')).toBeVisible();
    // (15/60 + 90/120)/2 = 50 %, pas 105/180. Après rapprochement, 12/60 = 20 %.
    await expect(reading.locator('.group-bars__value')).toHaveText(['50,0 %', '20,0 %']);
    await expect(reading.locator('.group-bars__dot')).toHaveCount(3);
  }
  await checkStats();
  await expect(page.locator('.compare-by')).toContainText('Avant et après un changement');
  const csv = (await download('CSV', 'csv')).toString();
  const line = csv.replaceAll('"', '').split(/\r?\n/).find(l => l.includes(';Matin;Activité;Lire;'));
  expect(line).toMatch(/^Avant le changement;Matin;/);
  expect(line.split(';').slice(4).map(Number)).toEqual([60000, 15000, 1, 25, 60]);
  expect((await download('Excel', 'xlsx')).toString('ascii', 0, 2)).toBe('PK');
  await reading.getByRole('button', { name: /Matin.*25/ }).click();
  await button('Ouvrir').click();
  await expect(page.locator('.project-return')).toBeVisible();
  await expect(page.getByRole('row', { name: /Activité 2 1min 0s/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Par catégorie' }).click();
  // Les deux onglets se croisent le temps du glissement : viser le titre propre à celui-ci.
  await expect(page.getByText('Statistiques : Activité', { exact: true })).toBeVisible();
  await button('Exporter').click();
  await button('CSV').click();
  const single = page.waitForEvent('download');
  await page.locator('.q-menu').getByRole('button', { name: 'Exporter' }).click();
  const individual = await fs.readFile(await (await single).path(), 'utf8');
  const singleNumbers = individual.split(/\r?\n/).find(l => l.startsWith('Lire,')).split(',').slice(-3).map(Number);
  expect(singleNumbers).toEqual([1, 15, 25]);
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
  const imported = response(page, 'POST', '/import');
  await (await chooser).setFiles({ name: 'lecture.jproject', mimeType: 'application/json', buffer });
  const copy = await (await imported).json();
  expect(copy.id).not.toBe(project.id);
  expect(copy.members.map(m => m.observationId)).not.toContain(id);
  await nav(page, 'Groupes').click();
  await expect(row('Matin (2)')).toBeVisible();
  await checkStats();
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = page.locator('.mobile-nav');
  await mobile.getByRole('button', { name: 'Comparaison' }).click();
  await expect(page.locator('.project-svg').first()).toBeInViewport();
  // A chronicle of a project is deleted from the list of chronicles, which says where it is used.
  await mobile.getByRole('button', { name: 'Mes chroniques', exact: true }).click();
  await text('Voir toutes les chroniques').click();
  await button('Actions de la chronique « Matin (2) »').click();
  await menu(page, 'Supprimer la chronique…').click();
  const sure = dialog.filter({ hasText: 'Elle sera aussi retirée du projet' });
  await expect(sure).toContainText(copy.name);
  await sure.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(sure).toHaveCount(0);
  const rest = await (await page.request.get(origin + '/api/projects/' + copy.id, { headers: await auth(page) })).json();
  expect(rest.project.members).toHaveLength(2);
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
  await expect(page.getByRole('heading', { name: 'Vos chroniques, l’une sous l’autre' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Ouvrir /, exact: false })).toHaveCount(2);
}
/** A chronicle of the graphs, opened from the project. */
const openChronicle = (page, name) => page.getByRole('button', { name: 'Ouvrir ' + name, exact: true });

test('changer de chronique dans un projet remplace aussi le protocole en cours d’édition', async ({ page }) => {
  await openPair(page, 963);
  await openChronicle(page, 'Matin').click();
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
  const unexpected = collectPageErrors(page);
  await openPair(page, 968);
  // The track goes above the fields when its container is narrower than 1100 px.
  await page.setViewportSize({ width: 1200, height: 900 });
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
  await page.setViewportSize({ width: 1200, height: 900 });
  await expect.poll(trackAboveFields).toBe(true);
  expect(unexpected).toEqual([]);
});

test('depuis le projet, un nouveau Parcours arrive à l’Atelier et la liste suit sa conversion', async ({ page }) => {
  const unexpected = collectPageErrors(page);
  await openPair(page, 964);
  const drawer = page.locator('.q-drawer');
  const dialog = page.getByRole('dialog');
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
  await openChronicle(other, 'Matin').click();
  await expect(other.locator('.project-return')).toBeVisible();
  await page.bringToFront();
  await openChronicle(page, 'Matin').click();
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
  // Without groups, the menu lists the chronicles: it does not speak of groups.
  await expect(nav(page, 'Groupes')).toHaveCount(0);
  await nav(page, 'Chroniques').click();
  const act = async (name, label) => {
    await page.locator('.groups').getByRole('button', { name: new RegExp('^' + name + ' ') }).click();
    await menu(page, label).click();
    await expect(page.locator('.q-menu')).toHaveCount(0);
  };
  const seconds = page.locator('.groups .item--second');
  await act('Soir', 'Même séance qu’une autre chronique…');
  await page.getByRole('dialog').getByRole('radio', { name: /^Matin/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  await expect(seconds).toHaveCount(1);
  await expect(seconds).toContainText('Soir');
  await expect(seconds).toContainText('ne compte pas dans les statistiques');
  await act('Soir', 'Compter cette chronique à la place de « Matin » dans les statistiques');
  await expect(seconds).toContainText('Matin');
  await act('Matin', 'Ce n’est pas la même séance que « Soir »');
  await expect(seconds).toHaveCount(0);
  await expect(page.locator('.groups .item')).toHaveCount(2);
});

test('les flèches du projet passent du graphe à l’Atelier pour un membre converti en Parcours', async ({ page }) => {
  const unexpected = collectPageErrors(page);
  await openPair(page, 967);
  await openChronicle(page, 'Soir').click();
  await convertChronicleType(page, 'parcours');
  await expect(page).toHaveURL(/userspace\/atelier$/);
  await page.getByRole('button', { name: 'Revenir au projet Horaires' }).click();
  await expect(page.locator('.answer')).toContainText('est un Parcours, en dates et en années. Il n’est pas compté.');
  await nav(page, 'Chroniques').click();
  await expect(page.locator('.groups')).toContainText('C’est un Parcours, en dates et en années : pas compté dans les statistiques');
  await nav(page, 'Vue d’ensemble').click();
  await openChronicle(page, 'Matin').click();
  await expect(page).toHaveURL(/userspace\/analyse$/);
  const chronicleNav = page.locator('.chronicle-subitems');
  await expect(chronicleNav).toContainText('Protocole');
  await page.getByRole('button', { name: 'Chronique suivante' }).click();
  await expect(page).toHaveURL(/userspace\/atelier$/);
  await expect(chronicleNav).toContainText('Atelier');
  await expect(chronicleNav).not.toContainText('Protocole');
  await page.getByRole('button', { name: 'Chronique précédente' }).click();
  await expect(page).toHaveURL(/userspace\/analyse$/);
  await expect(chronicleNav).toContainText('Protocole');
  await expect(chronicleNav).not.toContainText('Atelier');
  expect(unexpected).toEqual([]);
});

test('un projet ancien garde ses groupes, et le choix de comparaison reste réversible', async ({ page }) => {
  const unexpected = collectPageErrors(page);
  await login(page, 969);
  const ids = [
    await seed(page, 'Matin', 'Lire', 15, 60),
    await seed(page, 'Midi', 'Lire', 30, 60),
    await seed(page, 'Soir', 'Lire', 12, 60),
  ];
  // A project made before the choice of situations: its own criterion, its own groups.
  const headers = await auth(page);
  const url = origin + '/api/projects';
  const made = await page.request.post(url, { headers, data: { name: 'Équipes', add: ids } });
  expect(made.status(), await made.text()).toBe(201);
  const old = await made.json();
  const criteria = [{ id: 'equipe', name: 'Équipe', values: [{ id: 'jour', name: 'Équipe du jour' }, { id: 'nuit', name: 'Équipe de nuit' }] }];
  const saved = await page.request.patch(url + '/' + old.id, { headers, data: { revision: old.revision, edit: {
    criteria, groupBy: 'equipe',
    assignments: ids.map((observationId, i) => ({ observationId, values: { equipe: i < 2 ? 'jour' : 'nuit' }, secondOf: null })),
  } } });
  expect(saved.status(), await saved.text()).toBe(200);
  await page.reload();
  const dialog = page.getByRole('dialog');
  const option = name => page.getByRole('option', { name, exact: true });
  const cards = page.locator('.compare-by');
  const change = 'Préparer une autre comparaison…';

  await page.locator('.observation-item').getByText('Équipes', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Comparer « Équipe du jour » et « Équipe de nuit »' })).toBeVisible();
  await nav(page, 'Groupes').click();
  const day = page.getByRole('region', { name: 'Équipe du jour' });
  await expect(day).toContainText('2 chroniques');
  await expect(day).toContainText('Matin');
  await expect(day).toContainText('Midi');
  await expect(page.getByRole('region', { name: 'Équipe de nuit' })).toContainText('Soir');
  await expect(page.locator('.groups [data-chronicle]')).toHaveCount(3);

  await nav(page, 'Statistiques').click();
  await expect(cards).toContainText('Équipe');
  await cards.click();
  await option('Toutes ensemble, sans groupes').click();
  await expect(cards).toContainText('Toutes ensemble, sans groupes');
  // Without groups, neither the menu nor the list speaks of a comparison to change.
  await expect(nav(page, 'Vue d’ensemble')).toBeVisible();
  await expect(nav(page, 'Chroniques')).toBeVisible();
  await expect(nav(page, 'Comparaison')).toHaveCount(0);
  await expect(nav(page, 'Groupes')).toHaveCount(0);
  await cards.click();
  await expect(option(change)).toHaveCount(0);
  // Looking at another situation changes nothing until the groups are made.
  await option('Comparer des groupes').click();
  await expect(dialog.getByRole('heading', { name: 'Que voulez-vous faire ?' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cards).toContainText('Toutes ensemble, sans groupes');
  await cards.click();
  await option('Équipe').click();
  await expect(cards).toContainText('Équipe');
  await expect(nav(page, 'Comparaison')).toBeVisible();
  await expect(nav(page, 'Groupes')).toBeVisible();

  // A new comparison: the groups of the old one stay among those already prepared.
  await cards.click();
  await option(change).click();
  await expect(dialog).toContainText('Vos comparaisons déjà préparées');
  await expect(dialog).toContainText('Équipe du jour, Équipe de nuit');
  await dialog.getByRole('button', { name: /Avant et après un changement/ }).click();
  await expect(dialog.locator('.loose')).toContainText('3 chroniques sans groupe');
  await expect(dialog.getByRole('button', { name: 'Voir la comparaison', exact: true })).toBeDisabled();
  for (const name of ['Matin', 'Midi']) {
    await dialog.locator('.item').filter({ hasText: name }).getByRole('button', { name: 'Mettre dans « Avant le changement »' }).click();
  }
  await dialog.locator('.item').filter({ hasText: 'Soir' }).getByRole('button', { name: 'Mettre dans « Après le changement »' }).click();
  await dialog.getByRole('button', { name: 'Voir la comparaison', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Comparer « Avant le changement » et « Après le changement »' })).toBeVisible();

  await nav(page, 'Statistiques').click();
  for (const name of ['Toutes ensemble, sans groupes', 'Équipe', 'Avant et après un changement']) {
    await cards.click();
    await option(name).click();
    await expect(cards).toContainText(name);
  }
  // Nothing was lost on the way.
  const after = await (await page.request.get(url + '/' + old.id, { headers })).json();
  expect(after.project.criteria.find(c => c.id === 'equipe')).toEqual(criteria[0]);
  expect(after.project.members.map(m => m.values.equipe).sort()).toEqual(['jour', 'jour', 'nuit']);
  expect(unexpected).toEqual([]);
});

async function openCopies(page, student) {
  await login(page, student);
  const ids = [];
  for (const name of ['Matin', 'Copie de Matin']) ids.push(await seed(page, name, 'Lire', 15, 60, 60));
  ids.push(await seed(page, 'Soir', 'Déchiffrer', 12, 60));
  const response = await page.request.post(origin + '/api/projects', {
    headers: await auth(page), data: { name: 'Copies', add: ids },
  });
  expect(response.status(), await response.text()).toBe(201);
  await page.reload();
  await page.locator('.observation-item').getByText('Copies', { exact: true }).click();
  // ActoGraph asks, it does not decide: both chronicles count until the user answers.
  const bar = page.locator('.questions__bar');
  await expect(bar).toBeVisible();
  await bar.click();
  const question = page.locator('.questions__one');
  await expect(question.getByRole('region', { name: '« Matin » et « Copie de Matin »' })).toBeVisible();
  await expect(question.locator('li')).toHaveCount(2);
  await expect(question).not.toContainText('Soir');
  await expect(question).toContainText('En attendant votre réponse, les deux comptent.');
  await expect(question.getByRole('radio')).toHaveCount(3);
  await expect(question.locator('[role=radio][aria-checked=true]')).toHaveCount(0);
  return { ids, bar, question };
}

test('même période : une copie en trop quitte le projet sans être supprimée', async ({ page }) => {
  const { ids, question } = await openCopies(page, 970);
  await question.getByRole('radio', { name: 'Une copie, ajoutée au projet par erreur' }).click();
  // Nothing is removed before the button, which says what it does.
  const remove = question.getByRole('button', { name: /^Retirer/ });
  await expect(remove).toBeDisabled();
  await question.getByRole('checkbox', { name: 'Copie de Matin', exact: true }).click();
  await expect(question).toContainText('« Copie de Matin » quitte le projet et reste dans « Mes chroniques ».');
  await expect(question).toContainText('« Matin » reste dans le projet.');
  await expect(remove).toHaveText('Retirer 1 chronique du projet');
  await remove.click();
  await expect(page.locator('.questions__one li')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Ouvrir /, exact: false })).toHaveText(['Matin', 'Soir']);
  const kept = await page.request.get(origin + '/api/observations/' + ids[1], { headers: await auth(page) });
  expect(kept.status()).toBe(200);
});

test('même période : deux observateurs, une seule référence comptée et l’accord mesuré', async ({ page }) => {
  const { question } = await openCopies(page, 971);
  await question.getByRole('radio', { name: 'La même séance, notée par plusieurs observateurs' }).click();
  // No reference is ticked for the user: the button waits for the choice and says why.
  const save = question.getByRole('button', { name: 'Enregistrer cette réponse', exact: true });
  await expect(question.getByRole('radiogroup', { name: 'Quelle chronique faut-il compter dans les statistiques ?' })).toBeVisible();
  await expect(question.locator('[role=radio][aria-checked=true]')).toHaveCount(1);
  await expect(save).toBeDisabled();
  await expect(question).toContainText('Dites quelle chronique compte dans les statistiques.');
  await question.getByRole('radio', { name: 'Copie de Matin', exact: true }).click();
  await save.click();
  await expect(page.locator('.questions__one li')).toHaveCount(0);
  await nav(page, 'Groupes').click();
  // Two observers in turn: each session is a group, one chronicle counts.
  const second = page.locator('.groups .item').filter({ hasText: 'Notée par le deuxième observateur, ne compte pas dans les statistiques' });
  await expect(second).toHaveCount(1);
  await expect(second).toContainText('Matin');
  await nav(page, 'Comparaison').click();
  await expect(page.locator('.name--second')).toContainText('pas comptée dans les statistiques');
  await nav(page, 'Statistiques').click();
  await page.getByRole('button', { name: 'Voir si les deux observateurs ont noté la même chose' }).click();
  await expect(page.getByTestId('agreement-facts')).toBeVisible();
  await expect(page.locator('.big').first()).toContainText('100');
  await page.reload();
  // The answer is kept: the list says which chronicle is not counted.
  await expect(page.locator('.observation-item').filter({ hasText: 'Copies' })).toContainText('dont 1 qui ne compte pas dans les statistiques');
});

test('même période : trois copies et une autre chronique se règlent pas à pas, et une réponse s’annule', async ({ page }) => {
  page.setDefaultTimeout(7500);
  await login(page, 976);
  const names = ['Tri', 'Copie de Tri', 'Copie (2) de Tri'];
  const ids = [];
  for (const name of names) ids.push(await seed(page, name, 'Lire', 15, 60, 70));
  ids.push(await seed(page, 'Quai', 'Lire', 40, 60, 70));
  const created = await page.request.post(origin + '/api/projects', {
    headers: await auth(page), data: { name: 'Pas à pas', add: ids, separate: [ids[0], ids[3]] },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { id } = await created.json();
  await page.reload();
  await page.locator('.observation-item').getByText('Pas à pas', { exact: true }).click();
  await page.locator('.questions__bar').click();
  const question = page.locator('.questions__one');
  await expect(question).toContainText('Ces 3 chroniques ont exactement les mêmes relevés.');
  await expect(question).toContainText('Réglons cela pas à pas');
  const answers = question.getByRole('radio');
  await expect(answers).toHaveCount(3);
  await expect(answers.first()).toHaveAccessibleName('Des copies, ajoutées au projet par erreur');
  await answers.first().click();
  for (const name of names) await question.getByRole('checkbox', { name, exact: true }).click();
  await expect(question).toContainText('ne se trouvent pas en entier dans les chroniques gardées.');
  await question.getByRole('checkbox', { name: 'Tri', exact: true }).click();
  await question.getByRole('checkbox', { name: 'Copie de Tri', exact: true }).click();
  await expect(question).not.toContainText('Attention');
  await expect(question).toContainText('Il restera ensuite à répondre pour');
  const saved = () => response(page, 'PATCH', '/' + id);
  let answer = saved();
  await question.getByRole('button', { name: 'Retirer 1 chronique du projet' }).click();
  expect((await answer).status()).toBe(200);
  const said = page.locator('.answer-done');
  await expect(said).toContainText('C’est noté : « Copie (2) de Tri » n’est plus dans le projet');
  await expect(said).toContainText('Il reste à répondre pour « Tri », « Copie de Tri » et « Quai ».');
  expect((await stored(page, id)).members.map(m => m.observationId)).toEqual([ids[0], ids[1], ids[3]]);
  // Taken back: same chronicles, same order, and what was declared before still holds.
  answer = saved();
  await said.getByRole('button', { name: 'Annuler' }).click();
  expect((await answer).status()).toBe(200);
  await expect(said).toHaveCount(0);
  const again = await stored(page, id);
  expect(again.members.map(m => m.observationId)).toEqual(ids);
  expect(again.separate).toEqual([[ids[0], ids[3]]]);
  // Different situations, then back: the question comes again.
  await answers.nth(1).click();
  for (const name of [...names, 'Quai']) await question.getByRole('checkbox', { name, exact: true }).click();
  await question.getByRole('button', { name: 'Enregistrer cette réponse' }).click();
  await expect(page.locator('.questions__bar')).toHaveCount(0);
  await expect(said).toContainText('comptent chacune dans les statistiques');
  await said.getByRole('button', { name: 'Annuler' }).click();
  await expect(question).toContainText('Réglons cela pas à pas');
  expect((await stored(page, id)).separate).toEqual([[ids[0], ids[3]]]);
  // The same question from the statistics: the window stays to say it is noted, and takes it back.
  await page.locator('.project-nav-steps').getByText('Statistiques', { exact: true }).click();
  await page.getByRole('button', { name: 'Dire de quoi il s’agit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Chroniques notées en même temps' });
  await dialog.getByRole('radio').nth(1).click();
  for (const name of [...names, 'Quai']) await dialog.getByRole('checkbox', { name, exact: true }).click();
  await dialog.getByRole('button', { name: 'Enregistrer cette réponse' }).click();
  await expect(said).toContainText('comptent chacune dans les statistiques');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(dialog.getByRole('radio')).toHaveCount(3);
});

test('couleurs communes : les différences sont listées, choisies une à une ou d’un coup, puis remises', async ({ page }) => {
  page.setDefaultTimeout(7500);
  await login(page, 977);
  const ids = [];
  for (const [name, lire, classer] of [
    ['Lundi', '#aa0000', '#0000aa'], ['Mardi', '#00aa00', '#0000aa'], ['Jeudi', '#00aa00', '#444444'],
  ]) ids.push(await seed(page, name, 'Lire', 15, 60, undefined, { Lire: lire, Classer: classer }));
  const created = await page.request.post(origin + '/api/projects', {
    headers: await auth(page), data: { name: 'Teintes', add: ids },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { id } = await created.json();
  const colors = async () => Object.values((await stored(page, id)).display.colors);
  await page.reload();
  await page.locator('.observation-item').getByText('Teintes', { exact: true }).click();
  await page.getByRole('button', { name: 'Choisir une couleur commune', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Couleurs communes' });
  const line = name => dialog.getByRole('group', { name, exact: true });
  const apply = dialog.getByRole('button', { name: 'Appliquer', exact: true });
  await expect(dialog.locator('fieldset')).toHaveCount(2);
  // Nothing is chosen for the user.
  await expect(line('Lire').getByRole('radio', { name: 'Laisser différentes' })).toBeChecked();
  await expect(apply).toBeDisabled();
  await line('Lire').getByText('1 chronique', { exact: true }).click();
  await expect(line('Lire').getByRole('radio', { name: 'Couleur de « Lundi »' })).toBeChecked();
  await expect(dialog).toContainText('Couleur commune pour 1 sur 2');
  await dialog.locator('.q-select').click();
  await page.getByRole('option', { name: 'La couleur la plus fréquente de chaque observable' }).click();
  await expect(line('Lire').getByRole('radio', { name: 'Couleur de « Mardi » et « Jeudi »' })).toBeChecked();
  expect(await colors()).toEqual([]);
  await apply.click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await colors()).sort()).toEqual(['#0000aa', '#00aa00']);
  await expect(page.locator('.graphs__colors')).toHaveCount(0);
  await expect(page.getByTestId('project-legend').locator('i')).toHaveCount(2);
  // The window stays available, to change the choice or go back.
  await openDisplay(page);
  await menu(page, 'Couleurs communes').click();
  await dialog.getByRole('button', { name: 'Remettre les couleurs de chaque chronique' }).click();
  await apply.click();
  await expect.poll(colors).toEqual([]);
  await expect(page.locator('.graphs__colors')).toBeVisible();
});

test('l’aide au rangement d’après le nom propose, se refuse sans rien changer, puis s’accepte ; six groupes tiennent sur un téléphone', async ({ page }) => {
  page.setDefaultTimeout(7500);
  await login(page, 972);
  const days = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  for (const name of days) {
    await seed(page, 'Accueil, ' + name, 'Lire', 15, 60);
    await seed(page, 'Accueil, ' + name + ', bis', 'Lire', 30, 60);
  }
  const dialog = page.getByRole('dialog');
  const names = () => dialog.locator('input.box__name').evaluateAll(inputs => inputs.map(input => input.value));
  await startProject(page, /Plusieurs moments/);
  await expect.poll(names).toEqual(['Moment 1', 'Moment 2']);
  const help = () => top(page);
  const ask = async () => {
    await dialog.first().getByRole('button', { name: 'Besoin d’aide pour ranger ?' }).click();
    await help().getByRole('button', { name: 'Ranger d’après le nom des chroniques' }).click();
    // The user says which chronicles, none is ticked for them.
    await expect(help().getByRole('status')).toHaveText('0 choisies (300 au plus)');
    await help().getByRole('button', { name: 'Tout cocher' }).click();
    await expect(help().getByRole('status')).toHaveText('12 choisies (300 au plus)');
    await help().getByRole('button', { name: 'Continuer' }).click();
    // Then which part of the name gives the group: no part is chosen for them.
    await expect(help().locator('[role=radio][aria-checked=true]')).toHaveCount(0);
    await expect(help().getByRole('button', { name: 'Continuer' })).toBeDisabled();
    await help().getByRole('radio', { name: /^« Lundi »/ }).click();
    await help().getByRole('button', { name: 'Continuer' }).click();
    await expect(help()).toContainText('Voici ce que cela donnerait. Rien n’est encore changé.');
    await expect(help().locator('details.help__box')).toHaveCount(6);
    await expect(help()).toContainText('Lundi2 chroniques');
  };
  await ask();
  await help().getByRole('button', { name: 'Ne pas les utiliser' }).click();
  await expect(dialog).toHaveCount(1);
  await expect.poll(names).toEqual(['Moment 1', 'Moment 2']);
  await expect(dialog.locator('[data-chronicle]')).toHaveCount(0);
  await expect(dialog.locator('.loose')).toHaveCount(0);
  await ask();
  await help().getByRole('button', { name: 'Utiliser ces groupes' }).click();
  await expect(dialog).toHaveCount(1);
  await expect.poll(names).toEqual(days);
  // Six groups: a compact list, each group opens to show its chronicles.
  const boxes = dialog.locator('.boxes');
  await expect(boxes).toHaveClass(/boxes--list/);
  await expect(dialog.locator('.box__count')).toHaveText(Array(6).fill('2 chroniques'));
  await expect(dialog.locator('[data-chronicle]')).toHaveCount(0);
  await dialog.locator('[data-open]').first().click();
  await expect(dialog.locator('[data-chronicle]')).toHaveCount(2);
  await dialog.locator('[data-open]').first().click();

  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(() => noScroll(page)).toBe(true);
  const body = dialog.locator('.wizard__body');
  expect(await body.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  for (const toggle of await dialog.locator('[data-open]').all()) {
    expect((await toggle.boundingBox()).height).toBeGreaterThanOrEqual(40);
  }
  await dialog.getByLabel('Nom du projet').fill('Semaine');
  const created = response(page, 'POST', '');
  await dialog.getByRole('button', { name: 'Voir la comparaison', exact: true }).click();
  await created;
  await expect(page.getByRole('heading', { name: 'Comparer 6 groupes' })).toBeVisible();
  await page.locator('.mobile-nav').getByRole('button', { name: 'Groupes', exact: true }).click();
  await expect(page.locator('.boxes')).toHaveClass(/boxes--list/);
  await expect(page.locator('.groups .box__count')).toHaveText(Array(6).fill('2 chroniques'));
  await expect.poll(() => noScroll(page)).toBe(true);
  expect(await page.locator('.groups').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('en anglais : la création en deux étapes et la phrase chiffrée', async ({ page }) => {
  page.setDefaultTimeout(7500);
  await login(page, 973);
  // The language is a preference of the application, kept in the browser.
  await page.evaluate(() => localStorage.setItem('actograph_preferences', JSON.stringify({ locale: 'en-US', darkMode: false })));
  await page.reload();
  await seed(page, 'Matin', 'Lire', 15, 60);
  await seed(page, 'Midi', 'Lire', 60, 120);
  const dialog = page.getByRole('dialog');
  await page.locator('.q-drawer').getByText('New project', { exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'What do you want to do?' })).toBeVisible();
  await expect(dialog.locator('button.choice')).toHaveCount(6);
  await dialog.getByRole('button', { name: /Before and after a change/ }).click();
  await expect(dialog.getByRole('heading', { name: 'Before or after the change?' })).toBeVisible();
  await expect.poll(() => dialog.locator('input.box__name').evaluateAll(l => l.map(input => input.value)))
    .toEqual(['Before the change', 'After the change']);
  const go = dialog.getByRole('button', { name: 'See the comparison', exact: true });
  await expect(dialog.locator('#wizard-why')).toHaveText('You need at least two groups with a chronicle in each.');
  await expect(go).toBeDisabled();
  for (const [name, group] of [['Matin', 'Before the change'], ['Midi', 'After the change']]) {
    await dialog.getByRole('button', { name: 'Add chronicles : ' + group }).click();
    const picker = top(page);
    await expect(picker.locator('[role=checkbox][aria-checked=true]')).toHaveCount(0);
    await picker.getByRole('checkbox', { name, exact: true }).click();
    await picker.getByRole('button', { name: 'Add 1 chronicle' }).click();
    await expect(dialog).toHaveCount(1);
  }
  await expect(dialog.locator('#wizard-why')).toHaveText('Give the project a name.');
  await dialog.getByLabel('Project name').fill('Reading');
  await go.click();
  await expect(page.getByRole('heading', { name: 'Compare “Before the change” and “After the change”' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Which observable do you want to compare?' })).toBeVisible();
  await expect(page.locator('.pick__code[aria-pressed=true]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Lire', exact: true }).click();
  await expect(page.locator('.answer')).toContainText('After the change, “Lire” takes up 50% of the time, compared with 25% before.');
});

/** The names of the graphs, from top to bottom. */
const graphNames = page => page.locator('.graphs .name__open');
const orderDialog = page => page.getByRole('dialog', { name: 'Ordre des chroniques' });
const orderLines = page => orderDialog(page).locator('.order__list li b');
const displayMenu = page => page.locator('.options__menu');
/** « Affichage »: every setting of the graphs of the project. */
const openDisplay = page => page.locator('.graphs__bar').getByRole('button', { name: 'Affichage', exact: true }).click();
/** Height of the whole sheet of graphs, those out of sight included. */
const sheetHeight = page => page.locator('svg.project-svg[role=group]')
  .evaluate(svg => svg.getBoundingClientRect().height);
const stored = async (page, id) =>
  (await (await page.request.get(origin + '/api/projects/' + id, { headers: await auth(page) })).json()).project;

/** Loads the application again, then opens the project from the list. */
async function reopen(page, name) {
  await page.goto(origin + '/#/userspace/home');
  await page.reload();
  await page.locator('.observation-item').getByText(name, { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vos chroniques, l’une sous l’autre' })).toBeVisible();
}

test('projet « voir ensemble » : sans comparaison, ordre, hauteur, agrandissement et export', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(10000);
  const unexpected = collectPageErrors(page);
  // Tall enough for the three graphs at their own height.
  await page.setViewportSize({ width: 1440, height: 1800 });
  await login(page, 974);
  // Identifiers, names and start dates each give a different order.
  await seed(page, 'Comptoir', 'Lire', 15, 60, 2);
  await seed(page, 'Atelier', 'Lire', 30, 60, 3);
  await seed(page, 'Bureau', 'Lire', 12, 60, 1);
  const byName = ['Atelier', 'Bureau', 'Comptoir'];
  const chosen = ['Bureau', 'Atelier', 'Comptoir'];
  const byStart = ['Bureau', 'Comptoir', 'Atelier'];
  const dialog = page.getByRole('dialog');

  // The first card, apart from the comparisons. Nothing is ticked for the user.
  await page.locator('.q-drawer').getByText('Nouveau projet', { exact: true }).click();
  const together = dialog.getByRole('region', { name: 'Voir', exact: true });
  await expect(together.locator('button.choice')).toHaveCount(1);
  await expect(dialog.getByRole('region', { name: 'Comparer, avec des chiffres' }).locator('button.choice')).toHaveCount(5);
  await expect(dialog.locator('button.choice').first()).toContainText('Plusieurs chroniques l’une sous l’autre');
  await expect(dialog.locator('[aria-current], [aria-pressed=true], [role=checkbox], [role=radio]')).toHaveCount(0);
  await together.locator('button.choice').click();
  await expect(dialog.getByRole('heading', { name: 'Quelles chroniques voulez-vous voir ensemble ?' })).toBeVisible();
  await expect(dialog.locator('[data-chronicle]')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Ajouter des chroniques', exact: true }).click();
  await pickChronicles(page, ['Comptoir', 'Atelier', 'Bureau']);
  await dialog.getByLabel('Nom du projet').fill('Journées');
  const created = response(page, 'POST', '');
  await dialog.getByRole('button', { name: 'Voir les graphes', exact: true }).click();
  const { id } = await (await created).json();

  // No word and no figure of a comparison.
  await expect(page.getByRole('heading', { name: 'Vos chroniques, l’une sous l’autre' })).toBeVisible();
  await expect(nav(page, 'Vue d’ensemble')).toBeVisible();
  await expect(nav(page, 'Chroniques')).toBeVisible();
  await expect(nav(page, 'Comparaison')).toHaveCount(0);
  await expect(nav(page, 'Groupes')).toHaveCount(0);
  await expect(page.locator('.answer')).toContainText('3 chroniques');
  await expect(page.locator('.answer')).not.toContainText(/%|par heure|Différences|Quel observable|Pour comparer/);
  await expect(page.locator('.pick__code, .group-bars__value')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Comparer des groupes', exact: true })).toBeVisible();
  await expect(graphNames(page)).toHaveText(byName);

  // The order window: nothing changes before it is saved.
  const openOrder = async () => {
    await openDisplay(page);
    await menu(page, 'Ordre des chroniques').click();
  };
  await openOrder();
  await expect(orderLines(page)).toHaveText(byName);
  await orderDialog(page).getByRole('button', { name: 'Descendre « Atelier »' }).click();
  await expect(orderLines(page)).toHaveText(chosen);
  await expect(graphNames(page)).toHaveText(byName);
  const ordered = response(page, 'PATCH', '/' + id);
  await orderDialog(page).getByRole('button', { name: 'Enregistrer l’ordre', exact: true }).click();
  expect((await ordered).status()).toBe(200);
  await expect(orderDialog(page)).toHaveCount(0);
  await expect(graphNames(page)).toHaveText(chosen);
  await reopen(page, 'Journées');
  await expect(graphNames(page)).toHaveText(chosen);

  // The list of chronicles follows the same order, and opens the same window.
  await nav(page, 'Chroniques').click();
  const items = page.locator('.groups .item');
  await expect(items).toContainText(chosen);
  const { revision } = await stored(page, id);
  await page.getByRole('button', { name: 'Changer l’ordre', exact: true }).click();
  await orderDialog(page).getByRole('button', { name: 'Trier par date de début', exact: true }).click();
  await expect(orderLines(page)).toHaveText(byStart);
  await orderDialog(page).getByRole('button', { name: 'Trier par nom', exact: true }).click();
  await expect(orderLines(page)).toHaveText(byName);
  await orderDialog(page).getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(orderDialog(page)).toHaveCount(0);
  await expect(items).toContainText(chosen);
  expect((await stored(page, id)).revision).toBe(revision);
  await nav(page, 'Vue d’ensemble').click();
  await expect(graphNames(page)).toHaveText(chosen);

  // The exported image has the same order, and no title for an absent group.
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter', exact: true }).click();
  await menu(page, 'Image SVG').click();
  const path = testInfo.outputPath('journees.svg');
  await (await pending).saveAs(path);
  const svg = await fs.readFile(path, 'utf8');
  const places = chosen.map(name => svg.indexOf(name));
  expect(places.every(at => at >= 0), 'every chronicle is named in the image').toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(svg).not.toContain('Toutes les chroniques');

  // Height, in a window which cannot show the three graphs at once.
  await page.setViewportSize({ width: 1440, height: 640 });
  await expect(graphNames(page).first()).toBeVisible();
  const original = await sheetHeight(page);
  const openHeight = () => openDisplay(page);
  const heightMenu = displayMenu(page);
  await openHeight();
  await expect(heightMenu).toContainText('Hauteur des graphes100 %');
  await expect(heightMenu.getByRole('button', { name: 'Hauteur d’origine' })).toHaveCount(0);
  const slider = heightMenu.getByRole('slider', { name: 'Hauteur des graphes' });
  const box = await slider.boundingBox();
  // The slider goes from 30 to 100: two sevenths of it is 50.
  let saved = response(page, 'PATCH', '/' + id);
  await slider.click({ position: { x: box.width * 2 / 7, y: box.height / 2 } });
  expect((await saved).status()).toBe(200);
  await expect(heightMenu).toContainText('Hauteur des graphes50 %');
  expect((await stored(page, id)).display.scale).toBe(50);
  await expect.poll(() => sheetHeight(page)).toBeLessThan(original * 0.75);
  const half = await sheetHeight(page);
  await reopen(page, 'Journées');
  await expect.poll(() => sheetHeight(page)).toBeCloseTo(half, 0);
  await openHeight();
  saved = response(page, 'PATCH', '/' + id);
  await heightMenu.getByRole('button', { name: 'Hauteur d’origine' }).click();
  expect((await saved).status()).toBe(200);
  await expect.poll(() => sheetHeight(page)).toBeCloseTo(original, 0);
  expect((await stored(page, id)).display.scale).toBeUndefined();
  saved = response(page, 'PATCH', '/' + id);
  await heightMenu.getByRole('button', { name: 'Tout voir à l’écran' }).click();
  expect((await saved).status()).toBe(200);
  await expect.poll(() => sheetHeight(page)).toBeLessThan(original);
  await expect(heightMenu.getByRole('status')).toHaveText('');
  await page.keyboard.press('Escape');
  await expect(heightMenu).toHaveCount(0);
  await expect(graphNames(page)).toHaveText(chosen);
  for (const name of await graphNames(page).all()) await expect(name).toBeInViewport();

  // Enlarged over the whole window, then back with Escape.
  const graphs = page.locator('section.graphs');
  const enlarge = page.getByRole('button', { name: 'Agrandir les graphes', exact: true });
  await enlarge.click();
  await expect.poll(() => graphs.boundingBox()).toEqual({ x: 0, y: 0, width: 1440, height: 640 });
  await expect(graphs.locator('.graphs__project')).toHaveText('Journées');
  await page.keyboard.press('Escape');
  await expect(graphs).not.toHaveClass(/graphs--large/);
  await expect.poll(async () => (await graphs.boundingBox()).height).toBeLessThan(640);
  await expect(enlarge).toBeFocused();

  // Comparing stays possible: a project with groups speaks of comparison again.
  await page.getByRole('button', { name: 'Comparer des groupes', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Que voulez-vous faire ?' })).toBeVisible();
  await expect(dialog.locator('button.choice')).toHaveCount(6);
  await expect(dialog.locator('button.choice').first()).toContainText('Affichée en ce moment');
  await dialog.getByRole('button', { name: /Avant et après un changement/ }).click();
  for (const [name, group] of [['Atelier', 'Avant'], ['Bureau', 'Avant'], ['Comptoir', 'Après']]) {
    await dialog.locator('.item').filter({ hasText: name })
      .getByRole('button', { name: 'Mettre dans « ' + group + ' le changement »' }).click();
  }
  await dialog.getByRole('button', { name: 'Voir la comparaison', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Comparer « Avant le changement » et « Après le changement »' })).toBeVisible();
  await expect(nav(page, 'Comparaison')).toBeVisible();
  await expect(nav(page, 'Groupes')).toBeVisible();
  await expect(nav(page, 'Vue d’ensemble')).toHaveCount(0);
  await expect(nav(page, 'Chroniques')).toHaveCount(0);
  expect(unexpected).toEqual([]);
});

test('projet « voir ensemble » sur un téléphone : ordre, hauteur et agrandissement restent accessibles', async ({ page }) => {
  const unexpected = collectPageErrors(page);
  await openPair(page, 975);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = page.locator('.mobile-nav');
  await expect(mobile.getByRole('button', { name: 'Ensemble' })).toBeVisible();
  await expect(mobile.getByRole('button', { name: 'Chroniques', exact: true })).toBeVisible();
  await expect.poll(() => noScroll(page)).toBe(true);
  const bar = name => page.locator('.graphs__bar').getByRole('button', { name, exact: true });
  const enlarge = bar('Agrandir les graphes');
  for (const button of [bar('Affichage'), bar('Exporter'), enlarge]) {
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
    const size = await button.boundingBox();
    expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(40);
  }

  const openOrder = async () => {
    await openDisplay(page);
    // The whole menu fits in the width of the phone.
    const { x, width } = await displayMenu(page).boundingBox();
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(390);
    await menu(page, 'Ordre des chroniques').click();
  };
  await openOrder();
  await expect(orderLines(page)).toHaveText(['Matin', 'Soir']);
  const down = orderDialog(page).getByRole('button', { name: 'Descendre « Matin »' });
  await expect(down).toBeInViewport({ ratio: 1 });
  await down.click();
  await expect(orderLines(page)).toHaveText(['Soir', 'Matin']);
  await orderDialog(page).getByRole('button', { name: 'Enregistrer l’ordre', exact: true }).click();
  await expect(orderDialog(page)).toHaveCount(0);
  await openOrder();
  await expect(orderLines(page)).toHaveText(['Soir', 'Matin']);
  await orderDialog(page).getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(orderDialog(page)).toHaveCount(0);

  await openDisplay(page);
  await expect(displayMenu(page).getByRole('button', { name: 'Tout voir à l’écran' })).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(displayMenu(page)).toHaveCount(0);

  await enlarge.click();
  const graphs = page.locator('section.graphs');
  await expect.poll(() => graphs.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  await expect(graphNames(page)).toHaveText(['Soir', 'Matin']);
  await page.getByRole('button', { name: 'Réduire les graphes et revenir à la page', exact: true }).click();
  await expect(graphs).not.toHaveClass(/graphs--large/);
  await expect.poll(() => noScroll(page)).toBe(true);
  expect(unexpected).toEqual([]);
});
