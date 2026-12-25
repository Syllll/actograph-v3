const { test, expect } = require('@playwright/test');
const { login } = require('./helpers.cjs');
test.afterEach(require('./helpers.cjs').removeFixtureProfile);

async function detach(owner, control) {
  const panel = owner.waitForEvent('popup');
  await control.click();
  return panel;
}

test('panneaux synchronisés, consultation dans un second onglet puis reprise du verrou', async ({ page, context }) => {
  await login(page, 421);
  context.setDefaultTimeout(10000);
  const home = page.url();
  const title = 'Onglets ' + Date.now();
  const now = new Date().toISOString();
  const data = {
    version: '3.0', exportedAt: now,
    observation: { name: title, mode: 'chronometer', createdAt: now, updatedAt: now },
    protocol: { name: 'Positions', items: [{
      type: 'category', action: 'discrete', name: 'Posture', order: 0,
      children: [{ type: 'observable', action: 'discrete', name: 'Assis', order: 0 }],
    }] },
    readings: [],
  };
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('Importer depuis un fichier', { exact: true }).click();
  await (await chooser).setFiles({
    name: 'onglets.jchronic', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  });
  const active = page.locator('.active-chronicle');
  await expect(active.locator('.text-h5')).toHaveText(title);
  await active.getByRole('button', { name: /Faire mon observation/ }).click();

  const second = await context.newPage();
  await second.goto(home);
  await second.locator('.observation-item').getByText(title, { exact: true }).first().click();
  await expect(second.getByText('Cette chronique est déjà ouverte dans un autre onglet.')).toBeVisible();
  await expect(second.getByText(/Lecture seule/)).toBeVisible();
  await expect(second.locator('.active-chronicle')).toHaveCount(0);

  await page.bringToFront();
  await page.getByRole('button', { name: /Mini-graphe/ }).click();
  const chart = page.getByTestId('mini-graph-panel');
  const graph = await detach(page, chart.getByRole('button', { name: 'Détacher le mini-graphe' }));
  await expect(graph.locator('.web-mode')).toContainText('Mode web');
  await expect(graph.locator('.popup-name')).toHaveText(title);
  await expect(chart).toBeHidden();
  await graph.close();
  await expect(chart).toBeVisible({ timeout: 5000 });
  await chart.getByRole('button', { name: 'Fermer le mini-graphe' }).click();

  const detachButtons = page.getByRole('button', { name: 'Détacher les boutons' });
  const buttons = await detach(page, detachButtons);
  await expect(buttons.locator('.web-mode')).toContainText('Mode web');
  await expect(buttons).toHaveURL(/#\/popup\/buttons\?observationId=/);
  await buttons.getByRole('button', { name: 'Démarrer', exact: true }).click();
  await expect(buttons.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  const rows = page.locator('[data-reading-key]');
  await expect(rows.first().locator('.readings-observable-input')).toHaveValue('Début de la chronique');
  await expect(rows).toHaveCount(1);
  await buttons.getByRole('button', { name: 'Assis', exact: true }).click();
  await expect(rows).toHaveCount(2, { timeout: 1000 });
  await expect(rows.last().locator('.readings-observable-input')).toHaveValue('Assis');
  const persistedPause = page.waitForResponse(response => response.url().endsWith('/observations/readings')
    && response.request().method() === 'POST' && response.request().postData().includes('pause_start'));
  await buttons.getByRole('button', { name: 'Pause', exact: true }).click();
  expect((await persistedPause).ok()).toBe(true);
  await buttons.close();
  await expect(detachButtons).toBeVisible({ timeout: 5000 });
  await expect(page.getByText('Observation en pause')).toBeVisible();
  await page.close();

  await second.bringToFront();
  await second.getByRole('button', { name: 'Réessayer' }).click();
  await expect(second.locator('.active-chronicle .text-h5')).toHaveText(title);
  await expect(second.getByText(/Lecture seule/)).toBeHidden();
  const openObservation = second.locator('.active-chronicle').getByRole('button', { name: /Faire mon observation/ });
  await openObservation.click();
  const labels = second.locator('[data-reading-key] .readings-observable-input');
  await expect(labels).toHaveCount(3);
  await expect(labels.nth(1)).toHaveValue('Assis');
  await expect(labels.last()).toHaveValue('Début de pause');

  // Nouvelle session locale. Fermer aussitôt sans attendre la boucle de sauvegarde.
  await second.getByRole('button', { name: 'Démarrer', exact: true }).click();
  await second.getByRole('button', { name: 'Assis', exact: true }).click();
  await second.getByRole('button', { name: 'Fermer cette chronique' }).click();
  // Séance en cours : une seule question, qui pose aussi le relevé de fin.
  await second.getByRole('dialog').getByRole('button', { name: 'Terminer et continuer', exact: true }).click();
  await expect(second).toHaveURL(home);
  await second.locator('.observation-item').getByText(title, { exact: true }).first().click();
  await openObservation.click();
  await expect(labels).toHaveCount(4); // la correction retire le second Début et la pause sans reprise
  await expect.poll(() => labels.evaluateAll(nodes => nodes.filter(node => node.value === 'Assis').length)).toBe(2);
});
