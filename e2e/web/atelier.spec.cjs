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

  // Pages complètes puis retour : mêmes données, et un menu qui ne change pas.
  const bar = page.locator('[data-test=interface-bar]');
  await page.locator('[data-test=full-interface]').first().click();
  await expect(page).toHaveURL(/#\/userspace\/(analyse|protocol)/);
  await expect(drawer.getByText('Protocole', { exact: true })).toHaveCount(0);
  await bar.locator('[data-test=interface-bar-protocol]').click();
  await expect(page).toHaveURL(/#\/userspace\/protocol/);
  await expect(page.getByText('Infirmière', { exact: true }).first()).toBeVisible();
  await bar.locator('[data-test=interface-bar-back]').click();
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect(bar).toHaveCount(0);
  await expect(page.locator('input[data-test=atelier-row-name]')).toHaveValue('Poste');
  // Précédent du navigateur : la page complète revient avec sa barre, le menu reste.
  await page.goBack();
  await expect(page).toHaveURL(/#\/userspace\/(protocol|analyse)/);
  await expect(bar).toBeVisible();
  await expect(drawer.getByText('Protocole', { exact: true })).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect(drawer.getByText('Protocole', { exact: true })).toHaveCount(0);

  const token = await page.evaluate(() => localStorage.getItem('token'));
  const headers = { Authorization: 'Bearer ' + token };
  // Passer par l'interface complète n'enregistre aucun choix d'écran.
  const observations = await (await page.request.get(origin + '/api/observations', { headers })).json();
  const created = observations.find(observation => observation.name === name);
  expect(created.meta.interface ?? null).toBeNull();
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

test('Chronique convertie en Parcours depuis le Graphe : rouverte dans l’Atelier, sans lignes superposées', async ({ page }) => {
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  const drawer = page.locator('.q-drawer');
  const protocol = drawer.getByText('Protocole', { exact: true });
  const name = 'Chronique à convertir ' + Date.now();
  await login(page, 733);

  // Chronique classique : des lignes sans grande catégorie, puis une grande catégorie titrée.
  const at = month => new Date(Date.UTC(2020, month, 1, 12)).toISOString();
  const lines = ['Milieu', 'Contrat', 'Postes', 'Un intitulé de ligne nettement plus long que la colonne', 'Horaires'];
  const file = {
    version: '1.0.0', exportedAt: at(0),
    observation: { name, mode: 'calendar', createdAt: at(0), updatedAt: at(0),
      meta: { categoryGroups: [{ name: 'Travail', showTitle: true }] } },
    protocol: { name, items: lines.map((line, order) => ({
      type: 'category', name: line, action: 'continuous', order,
      ...(order > 2 ? { meta: { group: 'Travail' } } : {}),
      graphPreferences: { displayMode: 'frieze' },
      children: [{ type: 'observable', name: line + ' A', order: 0 }],
    })) },
    readings: [['start', '', 0], ...lines.map((line, i) => ['data', line + ' A', i + 1]), ['stop', '', 11]]
      .map(([type, label, month], sortOrder) => ({ type, name: label, dateTime: at(month), sortOrder })),
  };

  // Importée depuis le Graphe d'une autre chronique, puis affichée sur son graphe.
  await drawer.getByText('Nouvelle chronique', { exact: true }).click();
  await chooseChronicleType(page, 'Saisie manuelle');
  await page.getByRole('dialog').locator('input[type=text]:not([readonly])').first().fill(name + ' (départ)');
  await page.getByRole('dialog').getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/protocol/);
  await drawer.getByText('Graphe', { exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/analyse/);
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    drawer.getByText('Importer depuis un fichier', { exact: true }).click(),
  ]);
  await picker.setFiles({ name: 'classique.jchronic', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(drawer.getByText(name, { exact: true }).first()).toBeVisible();
  await expect(protocol).toBeVisible();

  await convertChronicleType(page, 'parcours', { chip: drawer.locator('.chronicle-type-chip') });
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect(protocol).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/#\/userspace\/analyse/);
  await drawer.getByText('Mes chroniques', { exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/home/);
  await expect(protocol).toHaveCount(0);
  await page.locator('.my-observations .observation-item', { hasText: name }).filter({ hasNotText: '(départ)' }).first().click();
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect(protocol).toHaveCount(0);

  // Aucune ligne de la colonne n'en recouvre une autre.
  await expect(page.locator('input[data-test=atelier-row-name]')).toHaveCount(lines.length);
  await expect(page.locator('[data-test=atelier-add-row-none]')).toBeVisible();
  await expect.poll(() => page.locator('[data-test=atelier-rows-frame]').evaluate(frame => {
    const boxes = [...frame.children].map(child => child.getBoundingClientRect()).sort((a, b) => a.top - b.top);
    return boxes.filter((box, i) => i > 0 && box.top < boxes[i - 1].bottom - 0.5).length;
  })).toBe(0);

  expect(unexpected).toEqual([]);
  const token = await page.evaluate(() => localStorage.getItem('token'));
  const cleanup = await page.request.delete(origin + '/api/users/current', {
    headers: { Authorization: 'Bearer ' + token },
  });
  expect(cleanup.status()).toBe(204);
});

test('Parcours converti : le même menu sur toutes les pages, avec un retour depuis les pages complètes', async ({ page }) => {
  test.setTimeout(120000);
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  const drawer = page.locator('.q-drawer');
  const bar = page.locator('[data-test=interface-bar]');
  const name = 'Classique vers Parcours ' + Date.now();
  await login(page, 735);

  const at = year => new Date(Date.UTC(year, 0, 15, 12)).toISOString();
  const file = {
    version: '1.0.0', exportedAt: at(2020),
    observation: { name, mode: 'calendar', createdAt: at(2020), updatedAt: at(2020), meta: {} },
    protocol: { name, items: [{ type: 'category', name: 'Poste', action: 'continuous', order: 0,
      graphPreferences: { displayMode: 'frieze' },
      children: [{ type: 'observable', name: 'Infirmière', order: 0 }] }] },
    readings: [['start', '', 2010], ['data', 'Infirmière', 2012], ['stop', '', 2020]]
      .map(([type, label, year], sortOrder) => ({ type, name: label, dateTime: at(year), sortOrder })),
  };
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    drawer.getByText('Importer depuis un fichier', { exact: true }).click(),
  ]);
  await picker.setFiles({ name: 'classique.jchronic', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(drawer.getByText(name, { exact: true }).first()).toBeVisible();

  // Étapes de la chronique dans le menu de gauche, avant ses actions.
  const steps = () => drawer.locator('.chronicle-subitems .q-list').evaluate(list => {
    const items = [...list.children];
    return items.slice(0, items.findIndex(item => item.classList.contains('chronicle-actions-separator')))
      .map(item => item.innerText.split('\n').pop().trim());
  });
  const CLASSIC = ['Protocole', 'Observation', 'Graphe', 'Statistiques'];
  const PARCOURS = ['Atelier', 'Statistiques'];
  const goTo = async path => {
    await page.evaluate(hash => { location.hash = hash; }, '#/userspace/' + path);
    await expect(page).toHaveURL(new RegExp('#/userspace/' + path));
  };
  const FULL = [['protocol', 'Protocole'], ['observation', 'Observation'], ['analyse', 'Graphe']];

  // Classique : le menu habituel, sans barre. Convertie depuis le Graphe : l'Atelier.
  await drawer.getByText('Graphe', { exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/analyse/);
  await expect.poll(steps).toEqual(CLASSIC);
  await expect(bar).toHaveCount(0);
  await convertChronicleType(page, 'parcours');
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect.poll(steps).toEqual(PARCOURS);

  // Pages communes et Atelier, à l'adresse puis après rechargement.
  for (const path of ['atelier', 'statistics', 'home']) {
    await goTo(path);
    await expect.poll(steps).toEqual(PARCOURS);
    await expect(bar).toHaveCount(0);
  }
  for (const [path, label] of FULL) {
    await goTo(path);
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      await expect(bar.locator('[aria-current=page]')).toHaveText(label);
      await expect.poll(steps).toEqual(PARCOURS);
    }
  }

  // « Tous les réglages », d'une page complète à l'autre, Statistiques, puis retour.
  await bar.locator('[data-test=interface-bar-back]').click();
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await page.locator('[data-test=atelier-display]').getByRole('button', { name: 'Affichage' }).click();
  await page.locator('[data-test=atelier-all-settings]').click();
  await expect(page).toHaveURL(/#\/userspace\/analyse/);
  await expect.poll(steps).toEqual(PARCOURS);
  await bar.locator('[data-test=interface-bar-observation]').click();
  await expect(page).toHaveURL(/#\/userspace\/observation/);
  await drawer.getByText('Statistiques', { exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/statistics/);
  await expect.poll(steps).toEqual(PARCOURS);
  await expect(bar).toHaveCount(0);

  // Téléphone : la barre du bas garde l'Atelier, la barre de retour tient en largeur.
  await goTo('analyse');
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.locator('.mobile-nav button')).toHaveText([/Accueil/, /Atelier/, /Stats/, /Menu/]);
  await expect.poll(() => bar.evaluate(nav => nav.scrollWidth <= nav.clientWidth
    && [...nav.querySelectorAll('button')].every(b => b.getBoundingClientRect().right <= innerWidth && b.scrollWidth <= b.clientWidth))).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });

  // Conversion inverse depuis une page complète : le menu habituel revient, sans barre.
  await convertChronicleType(page, 'manual');
  await expect(page).toHaveURL(/#\/userspace\/analyse/);
  await expect.poll(steps).toEqual(CLASSIC);
  await expect(bar).toHaveCount(0);

  expect(unexpected).toEqual([]);
  const token = await page.evaluate(() => localStorage.getItem('token'));
  const cleanup = await page.request.delete(origin + '/api/users/current', {
    headers: { Authorization: 'Bearer ' + token },
  });
  expect(cleanup.status()).toBe(204);
});

test('Atelier : glisse une ligne vers une autre grande catégorie, puis ajoute un événement', async ({ page }) => {
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  const drawer = page.locator('.q-drawer');
  const name = 'Parcours à réordonner ' + Date.now();
  await login(page, 734);

  const at = year => new Date(Date.UTC(year, 0, 15, 12)).toISOString();
  const lines = [['Poste', 'Travail'], ['Contrat', 'Travail'], ['Suivi', 'Santé']];
  const file = {
    version: '1.0.0', exportedAt: at(2020),
    observation: { name, mode: 'calendar', createdAt: at(2020), updatedAt: at(2020),
      meta: { chronicleType: 'parcours', entryMode: 'manual', timeZone: 'Europe/Paris',
        categoryGroups: [{ name: 'Travail', showTitle: true }, { name: 'Santé', showTitle: true }] } },
    protocol: { name, items: lines.map(([line, group], order) => ({
      type: 'category', name: line, action: 'continuous', order, meta: { group },
      graphPreferences: { displayMode: 'frieze' },
      children: [{ type: 'observable', name: line + ' A', order: 0 }],
    })) },
    readings: [['start', '', 2010], ...lines.map(([line], i) => ['data', line + ' A', 2011 + i]), ['stop', '', 2020]]
      .map(([type, label, year], sortOrder) => ({ type, name: label, dateTime: at(year), sortOrder })),
  };
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    drawer.getByText('Importer depuis un fichier', { exact: true }).click(),
  ]);
  await picker.setFiles({ name: 'ordre.jchronic', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(page).toHaveURL(/#\/userspace\/atelier/);
  await expect(page.locator('input[data-test=atelier-row-name]')).toHaveCount(lines.length);

  // Titres et lignes de la colonne, de haut en bas.
  const column = () => page.locator('[data-test=atelier-rows-frame]').evaluate(frame => [...frame.children]
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
    .map(child => child.querySelector('input').value));
  await expect.poll(column).toEqual(['Travail', 'Poste', 'Contrat', 'Santé', 'Suivi']);

  // La dernière ligne de « Travail », lâchée sur le titre « Santé », devient sa première.
  const contract = page.locator('.atelier-rows__row', { has: page.locator('input[title="Contrat"]') });
  await contract.locator('[data-test=atelier-row-handle]')
    .dragTo(page.locator('[data-test="atelier-group-Santé"]'));
  const moved = ['Travail', 'Poste', 'Santé', 'Contrat', 'Suivi'];
  await expect.poll(column).toEqual(moved);
  await page.reload();
  await expect.poll(column).toEqual(moved);

  // Annuler puis Échap : aucune ligne d'événements n'est créée.
  const first = page.locator('[data-test=atelier-add-first-event]');
  const panel = page.locator('[data-test=event-edit-panel]');
  await first.click();
  await panel.locator('[data-test=event-panel-cancel]').click();
  await expect(panel).toHaveCount(0);
  await first.click();
  await expect(panel.locator('input').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.locator('[data-test=atelier-event-line-name]')).toHaveCount(0);

  // Validation : la ligne « Événements » naît avec son premier événement.
  await first.click();
  await panel.locator('input').first().fill('Déménagement');
  const date = panel.locator('input[data-test=event-panel-date]');
  await date.click();
  await date.press('Control+a');
  await date.press('Backspace');
  await date.pressSequentially('15062015120000');
  await panel.locator('[data-test=event-panel-save]').click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('input[data-test=atelier-event-line-name]')).toHaveValue('Événements');
  await expect(page.locator('[data-test^="atelier-add-event-"]')).toBeVisible();
  await expect(first).toHaveCount(0);

  expect(unexpected).toEqual([]);
  const token = await page.evaluate(() => localStorage.getItem('token'));
  const cleanup = await page.request.delete(origin + '/api/users/current', {
    headers: { Authorization: 'Bearer ' + token },
  });
  expect(cleanup.status()).toBe(204);
});
