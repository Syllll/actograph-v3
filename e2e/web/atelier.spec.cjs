const { test, expect } = require('@playwright/test');
const { chooseChronicleType, convertChronicleType, login, origin } = require('./helpers.cjs');

test('Atelier : crée un parcours, ajoute une ligne, saisit une plage au clic et bascule aller-retour', async ({ page }) => {
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  const dialog = page.getByRole('dialog');
  const drawer = page.locator('.q-drawer');
  const panel = page.locator('[data-test=range-edit-panel]');
  const name = 'Parcours Atelier ' + Date.now();
  await login(page, 731);

  // Création : type « Parcours », le nom seul suffit ; arrivée dans l'Atelier, état vide.
  await drawer.getByText('Nouvelle chronique', { exact: true }).click();
  await chooseChronicleType(page, 'Parcours');
  await expect(dialog.locator('textarea')).toHaveCount(0);
  await expect(page.locator('[data-testid=protocol-source]')).toHaveCount(0);
  await dialog.locator('input[type=text]').first().fill(name);
  await dialog.getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect(page.locator('[data-test=atelier-empty]')).toBeVisible();

  // Une grande catégorie : son titre est en saisie, texte sélectionné ; puis la ligne, renommée sur place.
  await page.locator('[data-test=atelier-empty-add-group]').click();
  const groupName = page.locator('input[data-test=atelier-group-name]');
  await expect(groupName).toBeFocused();
  await page.keyboard.type('Emploi');
  await page.keyboard.press('Enter');
  await expect(groupName).toHaveValue('Emploi');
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
  // Une année seule s'affiche comme une année, se corrige à la fin, et vaut le 1er janvier pour un début.
  await start.pressSequentially('2013');
  await expect(start).toHaveValue('2013');
  await start.press('Backspace');
  await start.press('4');
  await expect(start).toHaveValue('2014');
  await start.press('Tab');
  await expect(start).toHaveValue('01/01/2014');
  await start.click();
  await start.press('Control+a');
  await start.press('Backspace');
  await start.pressSequentially('2012');
  const saved = page.waitForResponse(r => r.url().endsWith('/observations/readings/batch') && r.request().method() === 'POST');
  await page.keyboard.press('Enter');
  expect((await saved).ok()).toBeTruthy();
  // La date précède le début de la chronique : dans l'Atelier, le début recule sans question.
  await expect(panel).toBeHidden();

  // Bascule vers l'interface complète puis retour par le menu : mêmes données.
  await page.locator('[data-test=full-interface]').first().click();
  await expect(page).toHaveURL(/#\/userspace\/(analyse|protocol)/);
  await drawer.getByText('Protocole', { exact: true }).click();
  await expect(page.getByText('Infirmière', { exact: true }).first()).toBeVisible();
  await drawer.getByText('Atelier', { exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect(page.locator('input[data-test=atelier-row-name]')).toHaveValue('Poste');
  // Précédent du navigateur : la page et le menu concordent (interface complète).
  await page.goBack();
  await expect(page).toHaveURL(/#\/userspace\/(protocol|analyse)/);
  await expect(drawer.getByText('Protocole', { exact: true })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect(drawer.getByText('Protocole', { exact: true })).toHaveCount(0);

  const token = await page.evaluate(() => localStorage.getItem('token'));
  const headers = { Authorization: 'Bearer ' + token };
  // La préférence part par une file d'enregistrement différé : on attend qu'elle soit arrivée.
  let created;
  await expect.poll(async () => {
    const observations = await (await page.request.get(origin + '/api/observations', { headers })).json();
    created = observations.find(observation => observation.name === name);
    return created?.meta?.interface ?? null;
  }, { timeout: 15000 }).toBe('atelier');
  const readings = await (await page.request.get(origin + '/api/observations/readings/paginate', {
    headers, params: { observationId: created.id, limit: 100 },
  })).json();
  expect(readings.results.some(reading => reading.name === 'Infirmière'
    && reading.dateTime.startsWith('2012-01-01'))).toBeTruthy();
  expect(unexpected).toEqual([]);
  const cleanup = await page.request.delete(origin + '/api/users/current', { headers });
  expect(cleanup.status()).toBe(204);
});

test('Changer de type : une saisie manuelle devient un Parcours par la puce, puis redevient une saisie manuelle', async ({ page }) => {
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  const dialog = page.getByRole('dialog');
  const drawer = page.locator('.q-drawer');
  const chip = drawer.locator('.chronicle-type-chip');
  const name = 'Notes à convertir ' + Date.now();
  await login(page, 732);

  // Sur un petit écran, les boutons restent visibles sans défiler.
  await page.setViewportSize({ width: 1280, height: 720 });
  await drawer.getByText('Nouvelle chronique', { exact: true }).click();
  await chooseChronicleType(page, 'Saisie manuelle');
  await expect(dialog.getByRole('button', { name: 'Créer', exact: true })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1440, height: 900 });
  // Le premier champ de texte modifiable : les menus déroulants n'en sont pas.
  await dialog.locator('input[type=text]:not([readonly])').first().fill(name);
  await dialog.getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/protocol/);
  await expect(chip).toContainText('Saisie manuelle');

  // Le Début posé automatiquement ne compte pas comme un relevé : les durées restent possibles.
  await chip.click();
  const convert = page.getByTestId('convert-type-dialog');
  await expect(convert.getByTestId('convert-type-chronometer')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(convert.getByTestId('convert-type-chronometer')).not.toContainText('Impossible');
  await expect(convert.getByTestId('convert-type-confirm')).toBeDisabled();
  await convert.getByTestId('convert-type-parcours').click();
  await expect(convert.getByTestId('convert-type-effects')).toContainText('Atelier');
  await convert.getByTestId('convert-type-confirm').click();
  await expect(convert).toHaveCount(0);
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect(page.locator('[data-test=atelier-empty]')).toBeVisible();
  await expect(chip).toContainText('Parcours');

  const token = await page.evaluate(() => localStorage.getItem('token'));
  const headers = { Authorization: 'Bearer ' + token };
  const saved = async () => {
    const observations = await (await page.request.get(origin + '/api/observations', { headers })).json();
    return observations.find(observation => observation.name === name);
  };
  expect((await saved()).meta.chronicleType).toBe('parcours');

  // Retour : l'Atelier laisse la place à l'interface complète.
  await convertChronicleType(page, 'manual', { chip });
  await expect(page).toHaveURL(/#\/userspace\/observation/);
  await expect(chip).toContainText('Saisie manuelle');
  await expect(drawer.getByText('Atelier', { exact: true })).toHaveCount(0);
  expect((await saved()).meta.chronicleType).toBe('manual');

  expect(unexpected).toEqual([]);
  const cleanup = await page.request.delete(origin + '/api/users/current', { headers });
  expect(cleanup.status()).toBe(204);
});
