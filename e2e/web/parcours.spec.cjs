const { test, expect } = require('@playwright/test');
const { convertChronicleType, login, origin, collectPageErrors } = require('./helpers.cjs');

test('construit un protocole, enregistre au chronomètre, affiche et exporte les résultats', async ({ page }) => {
  const unexpected = collectPageErrors(page);
  page.on('request', request => {
    if (request.url().includes('/security/electron/')) unexpected.push(request.url());
  });
  const button = name => page.getByRole('button', { name, exact: true });
  const text = label => page.getByText(label, { exact: true });
  const dialog = page.getByRole('dialog');
  const drawer = page.locator('.q-drawer');
  const name = 'Essai au chronomètre ' + Date.now();
  await login(page, 721);
  await drawer.getByText('Nouvelle chronique', { exact: true }).click();
  await dialog.locator('input[type=text]').fill(name);
  await dialog.getByRole('button', { name: 'Créer', exact: true }).click();
  // La page Observation s'ouvre d'elle-même juste après la création.
  await expect(page).toHaveURL(/#\/userspace\/observation/);
  await text('Constituer mon protocole').click();

  await page.getByRole('textbox', { name: 'Nom de la catégorie', exact: true }).fill('Activité');
  // Le bouton de validation reste en face du champ voisin, avec ou sans « Fin explicite ».
  const middle = async locator => { const box = await locator.boundingBox(); return Math.round(box.y + box.height / 2); };
  const groupField = page.locator('.category-options-fields .q-field__control').first();
  expect(Math.abs(await middle(button('Valider la ligne')) - await middle(groupField))).toBeLessThanOrEqual(1);
  await text('ponctuelle').first().click();
  await button('Valider la ligne').click();
  await button('Ajouter un observable').click();
  await page.getByRole('textbox', { name: "Nom de l'observable", exact: true }).fill('Geste');
  await button('Valider la ligne').click();
  await expect(text('Geste').first()).toBeVisible();
  await button("Aller à l'observation").click();
  await convertChronicleType(page, 'chronometer');
  await button('Démarrer').click();
  const readingSaved = page.waitForResponse(r => r.url().endsWith('/observations/readings')
    && r.request().method() === 'POST' && r.request().postData().includes('Geste'));
  await button('Geste').click();
  expect((await readingSaved).ok()).toBeTruthy();
  await button('Terminer').click();
  await dialog.getByRole('button', { name: 'Terminer', exact: true }).click();
  await expect(page.locator('.readings-observable-input').last()).toHaveValue('Fin de la chronique');
  await drawer.getByText('Graphe', { exact: true }).click();
  await expect(page.locator('.student-watermark').first()).toBeVisible();
  await expect(page.locator('canvas:visible').first()).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/#\/userspace\/analyse/);
  await expect(drawer.getByText(name, { exact: true }).first()).toBeVisible();
  await expect(page.locator('.student-watermark').first()).toBeVisible();
  await expect(page.locator('canvas:visible').first()).toBeVisible();
  await drawer.getByText('Statistiques', { exact: true }).click();
  await expect(page.locator('.student-stats-notice')).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), text('Exporter la chronique').click()]);
  const exported = JSON.parse(await require('node:fs/promises').readFile(await file.path(), 'utf8'));
  expect(exported.observation.name).toBe(name);
  expect(exported.readings.some(r => r.name === 'Geste')).toBeTruthy();
  expect(unexpected).toEqual([]);
  const token = await page.evaluate(() => localStorage.getItem('token'));
  const cleanup = await page.request.delete(origin + '/api/users/current', {
    headers: { Authorization: 'Bearer ' + token },
  });
  expect(cleanup.status()).toBe(204);
});

test('ouvre une copie personnelle de l’exemple intégré puis invalide la première session', async ({ browser, page }) => {
  await login(page, 722);
  const request = page.waitForResponse(r => r.url().endsWith('/observations/clone-example'));
  await page.getByRole('button', { name: /Découvrir avec l.exemple intégré/ }).click();
  const response = await request;
  expect(response.status()).toBe(201);
  const copy = await response.json();
  await expect(page.locator('.active-chronicle .text-h5')).toHaveText(copy.name);
  // Use two independent browser contexts and real local web sessions.
  const secondStudent = await browser.newPage({ locale: 'fr-FR' });
  try {
    await login(secondStudent, 723);
    const token = await secondStudent.evaluate(() => localStorage.getItem('token'));
    const headers = { Authorization: 'Bearer ' + token };
    const detail = origin + '/api/observations/' + copy.id;
    const client = secondStudent.request;
    await expect(secondStudent.locator('.observation-item').getByText(copy.name, { exact: true })).toHaveCount(0);
    expect((await client.get(detail, { headers })).status()).toBe(404);
    expect((await client.get(detail + '/export', { headers })).status()).toBe(404);
    expect((await client.patch(detail, { headers, data: { name: 'Modification refusée' } })).status()).toBe(404);
    expect((await client.delete(detail, { headers })).status()).toBe(404);
    expect((await client.delete(origin + '/api/users/current', { headers })).status()).toBe(204);
  } finally {
    await secondStudent.close();
  }
  const firstToken = await page.evaluate(() => localStorage.getItem('token'));
  const other = await browser.newPage({ locale: 'fr-FR' });
  try {
    await login(other, 722);
    await expect(other.locator('.observation-item').getByText(copy.name, { exact: true }).first()).toBeVisible();
    const old = await page.request.get(origin + '/api/observations/' + copy.id, {
      headers: { Authorization: 'Bearer ' + firstToken },
    });
    expect(old.status()).toBe(401);
    await page.reload();
    await expect(page.locator('input[name=username]')).toBeVisible();
    const token = await other.evaluate(() => localStorage.getItem('token'));
    const cleanup = await other.request.delete(origin + '/api/users/current', {
      headers: { Authorization: 'Bearer ' + token },
    });
    expect(cleanup.status()).toBe(204);
  } finally {
    await other.close();
  }
});
