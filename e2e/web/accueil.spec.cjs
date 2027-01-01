const { test, expect } = require('@playwright/test');
const { login, origin, removeFixtureProfile } = require('./helpers.cjs');

test.afterEach(removeFixtureProfile);

const pagination = '**/observations/paginate**';
const unavailable = route => route.fulfill({ status: 503, json: { message: 'Unavailable' } });

test('distingue la panne de la liste vide et permet de créer au clavier', async ({ page }) => {
  await page.setViewportSize({ width: 1060, height: 580 });
  await page.route(pagination, unavailable);
  await login(page, 931);
  const recent = page.locator('.my-observations');
  await expect(recent.getByRole('alert')).toContainText('Erreur lors du chargement des chroniques');
  await expect(recent).not.toContainText('Aucune chronique');
  await expect(recent).not.toContainText('0 au total');
  const retry = recent.getByRole('button', { name: 'Réessayer' });
  await expect(retry).toBeInViewport();
  await page.unroute(pagination, unavailable);
  await retry.click();
  await expect(recent.getByText('Aucune chronique', { exact: true })).toBeVisible();
  await expect(recent.getByRole('alert')).toHaveCount(0);

  const welcome = page.locator('.welcome-hero');
  const create = welcome.getByRole('button', { name: /Nouvelle chronique/ });
  await create.focus();
  await page.keyboard.press('Tab');
  const project = welcome.getByRole('button', { name: /Nouveau projet/ });
  await expect(project).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(welcome.getByRole('button', { name: /Importer/ })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(project).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Créer', exact: true })).toBeVisible();
});

test('recherche sur petit écran, conserve le filtre après une panne et ouvre au clavier', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page, 932);
  const token = await page.evaluate(() => localStorage.getItem('token'));
  const name = 'Atelier_avec_un_nom_de_chronique_très_long_pour_le_téléphone';
  for (const title of [name, 'Z Atelier avec espaces']) {
    const create = await page.request.post(origin + '/api/observations', {
      headers: { Authorization: 'Bearer ' + token },
      data: { name: title, mode: 'chronometer' },
    });
    expect(create.status()).toBe(201);
  }
  await page.getByRole('button', { name: 'Rechercher une chronique' }).click();
  const dialog = page.getByRole('dialog');
  const search = dialog.getByRole('searchbox');
  const match = dialog.getByRole('button', { name: /^Atelier_/ });
  await expect(match).toBeVisible();
  await expect(search).toBeVisible();
  await expect.poll(() => search.evaluate(input => input.clientWidth)).toBeGreaterThan(150);
  await expect.poll(() => dialog.locator('.q-table__middle').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Nom', exact: true }).click();
  await expect(dialog.locator('.chronicle-name').first()).toContainText(name);
  await search.fill('introuvable');
  await expect(dialog.getByText('Aucune chronique trouvée')).toBeVisible();
  await page.route(pagination, unavailable);
  await search.fill('lier_avec');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog).not.toContainText('0 chroniques');
  await page.unroute(pagination, unavailable);
  await dialog.getByRole('button', { name: 'Réessayer' }).click();
  await expect(search).toHaveValue('lier_avec');
  await expect(dialog.getByText('1 chronique', { exact: true })).toBeVisible();
  await expect(match).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(dialog.getByRole('columnheader', { name: 'Type' })).toBeVisible();
  await match.press('Enter');
  await expect(page.locator('.active-chronicle .text-h5')).toHaveText(name);
});

test('mêle projets et chroniques, du plus récent au plus ancien', async ({ page }) => {
  await login(page, 933);
  const headers = { Authorization: 'Bearer ' + await page.evaluate(() => localStorage.getItem('token')) };
  const create = async (path, data) => {
    const response = await page.request.post(origin + path, { headers, data });
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()).id;
  };
  const chronicle = name => create('/api/observations', { name, mode: 'calendar' });
  await chronicle('La plus ancienne');
  const stored = await chronicle('Dans le projet');
  await create('/api/projects', { name: 'Le projet', add: [stored] });
  await chronicle('La plus récente');
  await page.reload();
  await expect(page.locator('.my-observations .observation-item .text-weight-medium'))
    .toHaveText(['La plus récente', 'Le projet', 'La plus ancienne']);
});
