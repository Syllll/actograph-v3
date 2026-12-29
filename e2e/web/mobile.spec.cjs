const { test, expect } = require('@playwright/test');
const { chooseChronicleType, convertChronicleType, login, removeFixtureProfile } = require('./helpers.cjs');

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
test.afterEach(removeFixtureProfile);

const button = (root, name) => root.getByRole('button', { name, exact: true });
const bar = page => page.getByRole('navigation', { name: 'Navigation principale' });

async function expectMobileLayout(page) {
  await expect(page.locator('.q-header .web-mode')).toContainText('Mode web');
  await expect(page.locator('.q-drawer')).toHaveCount(0);
  await expect(bar(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const nav = document.querySelector('.mobile-nav');
    const page = document.querySelector('.actograph-userspace > main');
    if (!nav || !page) return false;
    const rect = nav.getBoundingClientRect();
    const main = page.getBoundingClientRect();
    return Math.abs(rect.bottom - innerHeight) <= 1 && rect.left === 0
      && main.left === 0 && main.width === innerWidth && main.bottom <= rect.top + 1
      && document.documentElement.scrollWidth <= innerWidth
      && document.documentElement.scrollHeight <= innerHeight + 1
      && page.querySelector('.page-scroll').scrollWidth <= innerWidth
      && [...nav.querySelectorAll('button')].every(b =>
        b.clientWidth >= 44 && b.clientHeight >= 44 && b.scrollWidth <= b.clientWidth);
  })).toBe(true);
}

test('barre basse, panneaux et retour au bureau sans perdre la chronique', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page, 921);
  await expectMobileLayout(page);
  const nav = bar(page);
  await expect(button(nav, 'Nouvelle chronique')).toBeVisible();
  await expect(button(nav, 'Importer depuis un fichier')).toBeVisible();
  await page.getByRole('button', { name: /Découvrir avec l.exemple intégré/ }).tap();
  const active = page.locator('.active-chronicle .text-h5');
  await expect(active).toBeVisible();
  const title = await active.innerText();
  await expectMobileLayout(page);
  await button(nav, 'Menu').tap();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('Accès étudiant');
  await expect(sheet).toContainText(title.trim());
  await expect(sheet).toContainText('Se déconnecter');
  await sheet.getByText('Préférences', { exact: true }).tap();
  await sheet.getByTestId('preferences-data').getByText('Données et confidentialité', { exact: true }).tap();
  await expect(button(sheet, 'Supprimer mes données…')).toBeVisible();
  await button(sheet, 'Fermer').last().tap();
  await expect(sheet).toHaveCount(0);

  await button(nav, 'Graphe').tap();
  await expect(page.locator('canvas:visible').first()).toBeVisible();
  await expectMobileLayout(page);
  await button(page, 'Réglages').tap();
  await expect(page.locator('.graph-customization-side-container')).toBeVisible();
  await expect(page.locator('.graph-shell')).toBeHidden();
  await button(page.locator('.panel-choices'), 'Graphe').tap();
  await expect(page.locator('canvas:visible').first()).toBeVisible();
  await button(nav, 'Statistiques').tap();
  await expect(page.locator('.student-stats-notice')).toBeVisible();
  await expectMobileLayout(page);
  await button(nav, 'Protocole').tap();
  await expect(button(page, 'Ajouter une catégorie')).toBeVisible();
  await expectMobileLayout(page);
  await button(nav, 'Observation').tap();
  await expect(page.locator('.buttons-side-container')).toBeVisible();
  await button(page, 'Relevés').tap();
  await expect(page.locator('.readings-side-container')).toBeVisible();
  await expect(page.locator('.buttons-side-container')).toBeHidden();
  await page.setViewportSize({ width: 844, height: 390 });
  await expectMobileLayout(page);
  await expect(button(page, 'Relevés')).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(nav).toHaveCount(0);
  await expect(page.locator('.q-drawer')).toContainText(title.trim());
  await expect(page.locator('.buttons-side-container')).toBeVisible();
  await expect(page.locator('.readings-side-container')).toBeVisible();
  await page.setViewportSize({ width: 768, height: 1024 });
  await expectMobileLayout(page);
  await button(nav, 'Mes chroniques').tap();
  await expect(active).toHaveText(title.trim());
});

test('saisie tactile au chronomètre et export par le menu', async ({ page }) => {
  test.setTimeout(100000);
  await login(page, 922);
  const nav = bar(page);
  const dialog = page.getByRole('dialog');
  const title = 'Essai mobile ' + Date.now();
  await button(nav, 'Nouvelle chronique').tap();
  await dialog.locator('input[type=text]').fill(title);
  await button(dialog, 'Créer').tap();
  // La page Observation s'ouvre d'elle-même juste après la création.
  await expect(page).toHaveURL(/#\/userspace\/observation/);
  await page.getByText('Constituer mon protocole', { exact: true }).tap();
  await page.getByRole('textbox', { name: 'Nom de la catégorie', exact: true }).fill('Activité');
  await page.getByText('ponctuelle', { exact: true }).first().tap();
  await button(page, 'Valider la ligne').tap();
  await button(page, 'Ajouter un observable').tap();
  await page.getByRole('textbox', { name: "Nom de l'observable", exact: true }).fill('Geste');
  await button(page, 'Valider la ligne').tap();
  await expect(page.getByText('Geste', { exact: true }).first()).toBeVisible();
  await expectMobileLayout(page);
  await button(nav, 'Observation').tap();
  await convertChronicleType(page, 'chronometer', { gesture: 'tap' });
  await button(page, 'Démarrer').tap();
  await button(page, 'Geste').tap();
  await button(page, 'Terminer').tap();
  await button(dialog, 'Terminer').tap();
  await button(page, 'Relevés').tap();
  await expect(page.locator('.readings-observable-input').last()).toHaveValue('Fin de la chronique');
  await button(nav, 'Menu').tap();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByText('Exporter la chronique', { exact: true }).tap(),
  ]);
  const exported = JSON.parse(await require('node:fs/promises').readFile(await file.path(), 'utf8'));
  expect(exported.observation.name).toBe(title);
  expect(exported.readings.some(r => r.name === 'Geste')).toBe(true);
});

test('conserve la vidéo locale en passant du portrait au paysage', async ({ page }) => {
  await login(page, 923);
  const dialog = page.getByRole('dialog');
  await button(bar(page), 'Nouvelle chronique').tap();
  await chooseChronicleType(page, 'Observation sur une vidéo', 'tap');
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    dialog.getByRole('button', { name: 'Sélectionner une vidéo' }).tap(),
  ]);
  await picker.setFiles(require('node:path').join(__dirname, 'fixtures', 'local-video.mp4'));
  await dialog.getByRole('textbox').first().fill('Vidéo portrait et paysage');
  await button(dialog, 'Créer').tap();
  const video = page.locator('video');
  await expect(video).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => video.evaluate(el => el.duration)).toBe(12);
  await expect(video).toHaveAttribute('playsinline', '');
  const source = await video.getAttribute('src');
  await video.evaluate(el => { el.currentTime = 3; });
  await expect.poll(() => video.evaluate(el => !el.seeking && el.currentTime)).toBe(3);
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await expectMobileLayout(page);
    await expect.poll(() => page.evaluate(() => {
      const player = document.querySelector('video').getBoundingClientRect();
      const board = document.querySelector('.buttons-side-container').getBoundingClientRect();
      return player.width >= 180 && player.height >= 90 &&
        (innerWidth > innerHeight ? player.right <= board.left : player.bottom <= board.top);
    })).toBe(true);
    await expect(video).toHaveAttribute('src', source);
    expect(await video.evaluate(el => el.currentTime)).toBeCloseTo(3, 1);
  }
});
