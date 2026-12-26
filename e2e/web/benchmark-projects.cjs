// Manual only. Requires the local web stack, Chromium and a built core.
// Uses and removes synthetic account 963.
const { chromium, expect } = require('@playwright/test');
const { login, removeFixtureProfile } = require('./helpers.cjs');
const { editProject, emptyProject, writeProjectFile } = require('../../packages/core/dist');

function fixture() {
  const items = [{
    name: 'Activité', type: 'category', id: 'cat',
    children: ['Lire', 'Classer'].map((name, i) => ({ name, type: 'observable', id: 'o' + i })),
  }];
  const sources = Array.from({ length: 300 }, (_, i) => ({
    name: 'Séance ' + i, id: i + 1, items, parcours: false,
  }));
  const project = editProject(emptyProject('Mesure'), sources, {
    add: sources.map(o => o.id), groupBy: 'm',
    criteria: [{ id: 'm', name: 'Moment', values: [{ id: 'a', name: 'Avant' }, { id: 'b', name: 'Après' }] }],
    assignments: sources.map(o => ({ observationId: o.id, values: { m: o.id % 2 ? 'a' : 'b' } })),
  });
  const clean = JSON.parse(JSON.stringify(items, (key, value) => key === 'id' ? undefined : value));
  const files = sources.map(({ id, name }) => {
    const at = i => new Date(Date.UTC(2026, 0, id, 9, 0, i)).toISOString();
    return {
      version: '1.0.0', exportedAt: at(200), protocol: { name: 'Poste', items: clean },
      observation: { name, mode: 'calendar', createdAt: at(0), updatedAt: at(200) },
      readings: [
        { type: 'start', name: '', dateTime: at(0) },
        ...Array.from({ length: 200 }, (_, i) => ({
          type: 'data', name: items[0].children[i % 2].name, dateTime: at(i),
        })),
        { type: 'stop', name: '', dateTime: at(200) },
      ],
    };
  });
  return Buffer.from(writeProjectFile(project, sources, files));
}

async function main() {
  const buffer = fixture();
  const browser = await chromium.launch();
  const page = await browser.newPage({ locale: 'fr-FR', viewport: { width: 1440, height: 900 } });
  try {
    await login(page, 963);
    const picker = page.waitForEvent('filechooser');
    await page.getByText('Importer depuis un fichier', { exact: true }).click();
    await (await picker).setFiles({ name: 'mesure.jproject', mimeType: 'application/json', buffer });
    await expect(page.locator('.chronicles-table tbody tr')).toHaveCount(300, { timeout: 180000 });
    await page.locator('.project-nav-steps').getByText('Graphe', { exact: true }).click();
    const groups = page.locator('.project-svg [aria-expanded=false]');
    await expect(groups).toHaveCount(2);
    await expect(page.locator('.project-svg path')).toHaveCount(0);
    const timings = await page.locator('.project-canvas__scroll').evaluate(async el => {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const start = await frame();
      for (const g of el.querySelectorAll('[aria-expanded=false]')) g.dispatchEvent(new MouseEvent('click'));
      await frame();
      let previous = await frame();
      const open = previous - start;
      const intervals = [];
      for (let i = 1; i <= 120; i++) {
        el.scrollTop = (el.scrollHeight - el.clientHeight) * i / 120;
        const now = await frame();
        intervals.push(now - previous);
        previous = now;
      }
      return { open, p95: intervals.sort((a, b) => a - b)[113], paths: el.querySelectorAll('path').length };
    });
    await expect(page.locator('.project-svg [aria-label="Ouvrir Séance 299"]')).toBeInViewport();
    expect(timings.paths).toBeGreaterThan(0);
    console.log('300 chronicles, 60000 readings, milliseconds', timings);
  } finally {
    try {
      await removeFixtureProfile({ context: page.context() });
    } finally {
      await browser.close();
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
