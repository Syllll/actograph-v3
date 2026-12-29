#!/usr/bin/env node
/**
 * Essai de `dist-cjs/headless` sous Node seul : jest ne voit ni le format des
 * modules, ni `navigator`, absent de Node 20. Lancé par `yarn smoke:headless`,
 * après `yarn build:cjs`. Polices factices : 6 px par caractère de 12 px.
 */
const assert = require('node:assert/strict');

const before = Object.keys(globalThis);
const { configureHeadlessGraph, renderChronicleToSvg } = require('../dist-cjs/headless');

const font = {
  getAdvanceWidth: (text, size) => text.length * size * 0.5,
  getPath: (text, x, y, size) => ({
    getBoundingBox: () => ({ x1: 0, y1: -size * 0.7, x2: text.length * size * 0.5, y2: size * 0.2 }),
  }),
};
const observable = (name) => ({ type: 'observable', id: name, name });
const chronicle = {
  id: 1,
  name: 'Essai',
  mode: 'calendar',
  meta: {
    timeZone: 'Europe/Paris',
    annotations: {
      v: 1, visible: true,
      items: [{
        id: 'a_zone', kind: 'zone', text: 'zone verticale\nessai',
        at: Date.parse('2026-12-14T08:03:00Z'), to: Date.parse('2026-12-14T08:09:00Z'),
      }],
    },
  },
  protocol: {
    items: JSON.stringify([
      {
        type: 'category', id: 'c1', name: 'Posture', action: 'continuous',
        graphPreferences: { color: '#2563eb', backgroundPattern: 'diagonal' },
        children: [observable('Debout'), observable('Assis </svg>')],
      },
    ]),
  },
  readings: ['Debout', 'Assis </svg>', 'Debout'].map((name, index) => ({
    id: index + 1,
    type: 'data',
    name,
    dateTime: new Date(Date.parse('2026-12-14T08:00:00Z') + index * 600_000),
  })),
};

async function main() {
  const log = console.log;
  console.log = () => {};
  configureHeadlessGraph({ fonts: { regular: font, bold: font, italic: font } });
  const content = 'combined';
  const first = await renderChronicleToSvg(chronicle, { content });
  const second = await renderChronicleToSvg(chronicle, { content });
  const zoomed = await renderChronicleToSvg(chronicle, {
    timeRange: {
      start: new Date('2026-12-14T08:05:00Z'),
      end: new Date('2026-12-14T08:10:00Z'),
    },
  });
  console.log = log;

  assert.match(first.svg, /^<svg [^>]+>.*<\/svg>$/s);
  assert.ok(first.svg.includes('Posture') && first.svg.includes('Assis &lt;/svg&gt;'));
  for (const { svg } of [first, zoomed]) {
    assert.match(svg, />zone verticale<\/tspan><tspan [^>]+>essai<\/tspan>/);
  }
  assert.equal(first.svg, second.svg);
  assert.ok(first.width > 1200 && first.height > 100);
  assert.deepEqual(zoomed.period, {
    startMs: Date.parse('2026-12-14T08:05:00Z'),
    endMs: Date.parse('2026-12-14T08:10:00Z'),
  });
  assert.deepEqual(Object.keys(globalThis), before);
  assert.equal(typeof document, 'undefined');
  log(`Headless graph: OK (${process.version}, ${first.width}x${first.height})`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
