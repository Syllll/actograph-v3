const { test, expect } = require('@playwright/test');
const { login, origin, site, credentials } = require('./helpers.cjs');

const studentId = (browser, index) => 621 + 10 * ['chromium', 'firefox', 'webkit'].indexOf(browser) + index;
const profile = page => page.locator('.user-bar-item');
const signedOut = async page => {
  await expect(page).toHaveURL(/#\/auth\/login/);
  await expect(page.locator('input[name=username]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  await expect(profile(page)).toHaveCount(0);
};

test('le mandataire ne répète pas les en-têtes de sécurité', async ({ request }) => {
  const names = ['cache-control', 'content-security-policy', 'x-content-type-options', 'referrer-policy'];
  for (const [path, cache] of [['/', 'no-cache'], ['/api/security/say-hi', 'no-store']]) {
    const headers = (await request.get(origin + path)).headersArray();
    for (const name of names) {
      expect([path, name, headers.filter(header => header.name.toLowerCase() === name).length]).toEqual([path, name, 1]);
    }
    expect(headers.find(header => header.name.toLowerCase() === 'cache-control').value).toBe(cache);
  }
});

test('accès étudiant, données locales et déconnexion sur tous les onglets', async ({ context, page, browserName }) => {
  const id = studentId(browserName, 0);
  const disallowed = [];
  context.on('request', request => {
    const url = new URL(request.url());
    if (/\/(security\/electron|auth-jwt\/login|cloud|auth-tokens)(\/|$)/.test(url.pathname)
      || (url.origin !== site && request.postData()?.includes(credentials(id).password))) {
      disallowed.push(url.pathname);
    }
  });
  await login(page, id);
  await expect(page).toHaveTitle('ActoGraph Web');
  const notice = page.locator('.web-connection-notice:visible');
  await expect(notice).toContainText('Connexion Internet requise');
  await expect(notice).toContainText('Données stockées sur le serveur ActoGraph');
  await context.setOffline(true);
  try {
    await expect(notice).toContainText('Hors connexion');
    await expect(notice.locator('.web-mode')).toContainText('Mode web');
  } finally {
    await context.setOffline(false);
  }
  await expect(notice).toContainText('Connexion Internet requise');
  await expect(profile(page)).toContainText('Test ' + id);
  await expect(profile(page)).toContainText('Accès étudiant');
  await expect(page.getByText(/cloud|changer de licence/i)).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('actograph_cloud_')))).toBe(false);
  expect(await page.evaluate(({ username, password }) => {
    const stored = JSON.stringify(localStorage);
    return stored.includes(username) || stored.includes(password);
  }, credentials(id))).toBe(false);

  const other = await context.newPage();
  await other.goto(origin + '/#/userspace/home');
  await expect(profile(other)).toContainText('Test ' + id);
  await other.reload();
  await expect(profile(other)).toContainText('Accès étudiant');
  await page.bringToFront();
  const logout = page.waitForResponse(response =>
    response.url().endsWith('/security/web/session') && response.request().method() === 'DELETE');
  await page.getByText('Se déconnecter', { exact: true }).click();
  expect((await logout).status()).toBe(204);
  await signedOut(page);
  await signedOut(other);
  await other.goto(origin + '/#/userspace/observation');
  await signedOut(other);
  await login(page, id + 1);
  await expect(profile(page)).toContainText('Test ' + (id + 1));
  await expect(page.getByText('Test ' + id)).toHaveCount(0);
  expect(disallowed).toEqual([]);
});

test('la suppression exige le mot de confirmation et préserve le compte du site', async ({ page, browserName }) => {
  const id = studentId(browserName, 2);
  await login(page, id);
  await page.locator('.q-drawer').getByText('Nouvelle chronique', { exact: true }).click();
  const creation = page.getByRole('dialog');
  await creation.getByRole('textbox').first().fill('Test suppression ' + Date.now());
  await creation.getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/observation/);
  await profile(page).click();
  // Folded under its own title: nothing to delete by mistake.
  await page.getByRole('dialog').getByText('Données et confidentialité', { exact: true }).click();
  await page.getByRole('button', { name: 'Supprimer mes données' }).click();
  const prompt = page.getByRole('dialog').filter({ hasText: 'Saisissez SUPPRIMER' });
  const button = prompt.getByRole('button', { name: 'Supprimer mes données' });
  await prompt.locator('input').fill('SUPPR');
  await expect(button).toBeDisabled();
  await prompt.locator('input').fill('SUPPRIMER');
  const deletion = page.waitForResponse(response =>
    response.url().endsWith('/users/current') && response.request().method() === 'DELETE');
  await button.click();
  expect((await deletion).status()).toBe(204);
  await signedOut(page);
  await page.getByText('Données et confidentialité').click();
  await expect(page.locator('.web-mode')).toContainText('Mode web');
  await expect(page.getByText(/Les vidéos restent sur votre ordinateur/)).toBeVisible();
  await login(page, id);
  await expect(page.getByText('Aucune chronique', { exact: true })).toBeVisible();
});

test('la version web locale n’utilise que le site simulé et explique les erreurs dans les deux langues', async ({ context, page, browserName }) => {
  await context.route('**/*', route =>
    [origin, site].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  await page.goto(origin);
  await expect(page.locator('.web-login')).toContainText('Vos chroniques, protocoles et relevés sont stockés sur le serveur d’ActoGraph.');
  await expect(page.locator('.web-login')).toContainText('Terrain sans Internet');
  await expect(page.getByText('Environnement local de test')).toBeVisible();
  await expect(page.locator('a[href^="http"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Utiliser ces identifiants' }).click();
  await expect(page.locator('input[name=username]')).toHaveValue(credentials(1).username);
  await page.locator('input[name=username]').fill(credentials(studentId(browserName, 3)).username);
  await page.locator('input[name=password]').fill('invalid');
  await page.locator('button[type=submit]').click();
  await expect(page.getByRole('alert')).toContainText('Vérifiez les identifiants du compte fictif.');
  await expect(page.locator('input[name=password]')).toHaveValue('');
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Check the test account credentials.');
  await expect(page).toHaveTitle('ActoGraph Web');
  await expect(page.locator('.web-mode')).toContainText('Web mode');
  await signedOut(page);
});

test('une panne de renouvellement isole le nouvel onglet et autorise un réessai', async ({ context, page, browserName }) => {
  const id = studentId(browserName, 4);
  await login(page, id);
  const other = await context.newPage();
  await other.route('**/auth-jwt/refreshToken', route =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } }), { times: 1 });
  await other.goto(origin + '/#/userspace/home');
  await expect(other.getByRole('alert')).toContainText('Le service n’a pas pu vérifier votre session.');
  await expect(profile(other)).toHaveCount(0);
  await expect(other.locator('input[name=password]')).toHaveCount(0);
  await expect(profile(page)).toContainText('Test ' + id);
  await other.getByRole('button', { name: 'Réessayer' }).click();
  await expect(profile(other)).toContainText('Test ' + id);
  await expect(page).toHaveURL(/#\/userspace\/home/);
});
