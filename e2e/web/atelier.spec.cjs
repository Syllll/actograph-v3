const { test, expect } = require('@playwright/test');
const { login, origin } = require('./helpers.cjs');

test('Atelier : crée un parcours, ajoute une ligne, saisit une plage au clic et bascule aller-retour', async ({ page }) => {
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  const dialog = page.getByRole('dialog');
  const drawer = page.locator('.q-drawer');
  const panel = page.locator('[data-test=range-edit-panel]');
  const name = 'Parcours Atelier ' + Date.now();
  await login(page, 731);

  // Création avec le modèle Parcours : arrivée dans l'Atelier, état vide.
  await drawer.getByText('Nouvelle chronique', { exact: true }).click();
  await page.locator('[data-testid=creation-entry]').click();
  await page.getByRole('option', { name: /Saisie manuelle/ }).click();
  await dialog.getByText('Parcours (frise sur plusieurs années)').click();
  await dialog.locator('input[type=text]').first().fill(name);
  await dialog.getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect(page.locator('[data-test=atelier-empty]')).toBeVisible();

  // Une grande catégorie et sa première ligne, renommée sur place.
  await page.locator('[data-test=atelier-empty-add-group]').click();
  const rowName = page.locator('input[data-test=atelier-row-name]');
  await expect(rowName).toHaveValue('Nouvelle ligne');
  await rowName.fill('Poste');
  await rowName.press('Enter');
  await expect(rowName).toHaveValue('Poste');
  const guide = page.locator('[data-test=atelier-guides] .atelier-guides__row').first();
  await expect(guide).toBeVisible();

  // Une plage au clic dans la ligne : panneau ancré, intitulé nouveau.
  const box = await guide.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(panel).toBeVisible();
  await expect(panel.locator('input[data-test=range-panel-label]')).toBeFocused();
  await panel.locator('input[data-test=range-panel-label]').fill('Infirmière');
  const start = panel.locator('input[data-test=range-panel-start]');
  await start.click();
  await start.press('Control+a');
  await start.press('Backspace');
  await start.pressSequentially('01012012');
  const saved = page.waitForResponse(r => r.url().endsWith('/observations/readings/batch') && r.request().method() === 'POST');
  await page.keyboard.press('Enter');
  expect((await saved).ok()).toBeTruthy();
  // La date précède le début de la chronique : la question est posée dans le panneau.
  await panel.locator('[data-test=range-panel-confirm-ok]').click();
  await expect(panel).toBeHidden();

  // Bascule vers l'interface complète puis retour par le menu : mêmes données.
  await page.locator('[data-test=full-interface]').first().click();
  await expect(page).toHaveURL(/#\/userspace\/(analyse|protocol)/);
  await drawer.getByText('Protocole', { exact: true }).click();
  await expect(page.getByText('Infirmière', { exact: true }).first()).toBeVisible();
  await drawer.getByText('Atelier', { exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect(page.locator('input[data-test=atelier-row-name]')).toHaveValue('Poste');

  const token = await page.evaluate(() => localStorage.getItem('token'));
  const headers = { Authorization: 'Bearer ' + token };
  const observations = await (await page.request.get(origin + '/api/observations', { headers })).json();
  const created = observations.find(observation => observation.name === name);
  expect(created.meta.interface).toBe('parcours');
  const readings = await (await page.request.get(origin + '/api/observations/readings/paginate', {
    headers, params: { observationId: created.id, limit: 100 },
  })).json();
  expect(readings.results.some(reading => reading.name === 'Infirmière'
    && reading.dateTime.startsWith('2012-01-01'))).toBeTruthy();
  expect(unexpected).toEqual([]);
  const cleanup = await page.request.delete(origin + '/api/users/current', { headers });
  expect(cleanup.status()).toBe(204);
});
