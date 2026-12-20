const { test, expect } = require('@playwright/test');
const { login, removeFixtureProfile } = require('./helpers.cjs');

const notice = page => page.getByRole('dialog', { name: 'Vous utilisez la version web' });
const profile = page => page.locator('.user-bar-item');

test.afterEach(removeFixtureProfile);

test('rappelle la connexion et le stockage avant le travail, y compris sur téléphone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page, 903, { acknowledge: false });
  const dialog = notice(page);
  await expect(dialog).toContainText('pendant toute l’observation');
  await expect(dialog).toContainText('Vos chroniques, protocoles et relevés sont stockés sur le serveur d’ActoGraph');
  await expect(dialog).toContainText('Les vidéos restent sur votre ordinateur');
  await expect(dialog).toContainText('Terrain sans Internet');
  await expect(dialog).toContainText('.jchronic');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  const proceed = dialog.getByRole('button', { name: 'Continuer en ligne' });
  await expect(proceed).toBeInViewport();
  await proceed.click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.locator('.mobile-nav')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Internet, stockage et travail hors ligne' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Fermer' }).click();
});

test('la licence du compte retire les mentions étudiantes sans masquer le mode web', async ({ page }) => {
  await login(page, 9033);
  await expect(profile(page)).toContainText('Accès professionnel');
  await expect(page.getByText(/étudiant/i)).toHaveCount(0);
  await page.getByRole('button', { name: /Découvrir avec l.exemple intégré/ }).click();
  const drawer = page.locator('.q-drawer');
  await drawer.getByText('Graphe', { exact: true }).click();
  await expect(page.locator('canvas:visible').first()).toBeVisible();
  await page.reload();
  await expect(page.locator('canvas:visible').first()).toBeVisible();
  await expect(profile(page)).toContainText('Accès professionnel');
  await expect(page.locator('.student-watermark')).toHaveCount(0);
  await expect(page.locator('.web-connection-notice')).toContainText('Données stockées sur le serveur ActoGraph');
  await drawer.getByText('Statistiques', { exact: true }).click();
  await expect(page).toHaveURL(/#\/userspace\/statistics/);
  await expect(page.locator('.student-stats-notice')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Accès professionnel');
});

test('une panne du service de licences est signalée sans accorder de droits', async ({ page }) => {
  await login(page, 904, { acknowledge: false });
  await expect(notice(page).getByRole('alert')).toContainText('Impossible de vérifier votre licence');
  await notice(page).getByRole('button', { name: 'Continuer en ligne' }).click();
  await expect(profile(page)).toContainText('Accès étudiant');
});
