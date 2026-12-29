const { expect } = require('@playwright/test');
const port = process.env.WEB_PORT || '18481';
const sitePort = process.env.WEB_SITE_PORT || '13801';
if (![port, sitePort].every(v => /^\d{4,5}$/.test(v))) throw Error('Invalid local ports');
const origin = 'http://127.0.0.1:' + port;
const site = 'http://127.0.0.1:' + sitePort;
const credentials = id => ({ username: 'student' + id + '@example.test', password: 'Test-Local-2026' });

async function login(page, id, { acknowledge = true } = {}) {
  // Synthetic credentials and fixtures must never reach the real site.
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    return [origin, site].includes(url.origin) ? route.continue() : route.abort();
  });
  const { username, password } = credentials(id);
  await page.goto(origin);
  await page.locator('input[name=username]').fill(username);
  await page.locator('input[name=password]').fill(password);
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/#\/userspace\/home/);
  if (acknowledge) {
    const notice = page.getByRole('dialog', { name: 'Vous utilisez la version web' });
    await notice.getByRole('button', { name: 'Continuer en ligne' }).click();
    await expect(notice).toBeHidden();
  }
  await expect(page.getByText('Se déconnecter', { exact: true }).or(page.locator('.mobile-nav'))).toBeVisible();
}

// Dialogue de création : choisit une option du menu « Type de chronique » par son libellé long.
async function chooseChronicleType(page, label, gesture = 'click') {
  // Sur téléphone, le menu s'ouvre dans un second dialogue qui répète le champ : on garde celui du formulaire.
  const field = page.getByRole('dialog').locator('.q-field', { has: page.locator('[data-testid=creation-type]') }).first();
  await field[gesture]();
  // Le nom accessible d'une option réunit le libellé et sa description.
  await page.getByRole('option', { name: new RegExp('^\\s*' + label) })[gesture]();
  await expect(field).toContainText(label);
}

// Convertit la chronique ouverte par sa puce (par défaut celle du bandeau).
async function convertChronicleType(page, typeId, {
  chip = page.locator('.chronicle-header-bar .chronicle-type-chip'), gesture = 'click',
} = {}) {
  await chip[gesture]();
  const dialog = page.getByTestId('convert-type-dialog');
  await dialog.getByTestId('convert-type-' + typeId)[gesture]();
  await dialog.getByTestId('convert-type-confirm')[gesture]();
  await expect(dialog).toHaveCount(0);
}

// Messages des erreurs de la page, à comparer à une liste vide en fin d'essai.
// Exception : sur l'accueil, pendant le chargement des listes, WebKit reporte
// parfois d'une image les zones de défilement de Quasar et le signale ainsi.
// Rien ne se voit, et la même erreur ailleurs fait échouer l'essai.
// Autre exception : recharger la page coupe la lecture périodique du journal des
// assistants IA, et WebKit présente cette coupure comme un refus d'accès. L'API
// est à la même adresse que la page : ce ne peut pas être un vrai refus.
const CUT_BY_RELOAD = /\/api\/mcp-admin\/activity\?since=\d+ due to access control checks\.$/;
function collectPageErrors(page) {
  const errors = [];
  page.on('pageerror', ({ message }) => {
    const atHome = page.url().includes('/userspace/home');
    if (atHome && message.startsWith('ResizeObserver loop')) return;
    if (CUT_BY_RELOAD.test(message)) return;
    errors.push(message);
  });
  return errors;
}

module.exports = {
  origin, site, credentials, login, chooseChronicleType, convertChronicleType, collectPageErrors,
};

// Use only for the specs which keep the same synthetic identity until teardown.
// Repeated runs should not consume the chronicle quota of a local fixture.
module.exports.removeFixtureProfile = async ({ context }) => {
  const page = context.pages().find(candidate => candidate.url().startsWith(origin + '/'));
  if (!page) return;
  const token = await page.evaluate(() => localStorage.getItem('token'));
  if (!token) return;
  const response = await context.request.delete(origin + '/api/users/current', {
    headers: { Authorization: 'Bearer ' + token }, maxRedirects: 0,
  });
  expect(response.status()).toBe(204);
};
