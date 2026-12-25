import { buildLegendSvg, LEGEND_LAYOUT } from '../export/legend';
import { buildFittedLegendSvg, FITTED_LEGEND } from '../headless/fitted-legend';
import type { FontMeasurer } from '../headless/font-measurer';

/** 7 px par lettre, 8 en gras. */
const measurer: FontMeasurer = {
  measure: (text, font) => ({
    width: [...text].length * (font.startsWith('bold') ? 8 : 7),
    actualBoundingBoxLeft: 0,
    actualBoundingBoxRight: 0,
    actualBoundingBoxAscent: 0,
    actualBoundingBoxDescent: 0,
  }),
};
const rows = (...names: string[]) => [
  { label: 'Posture', color: '#ff0000', isCategory: true },
  ...names.map((name) => ({ label: `  ${name}`, color: '#00ff00' })),
];

describe('fitted legend', () => {
  it('follows its longest name', () => {
    const name = 'Range les outils au poste 3';
    const { width, markup } = buildFittedLegendSvg(rows('Debout', name), measurer);
    expect(width).toBe(LEGEND_LAYOUT.padding * 2 + 34 + (name.length + 2) * 7);
    expect(markup).toContain(name);
    expect(markup).toContain(`<rect width="${width}"`);
    expect(buildFittedLegendSvg(rows('A'), measurer).width).toBe(FITTED_LEGEND.minWidth);
  });

  it('cuts a name no legend could hold, between two letters', () => {
    const { width, markup } = buildFittedLegendSvg(rows('😀'.repeat(5000)), measurer);
    expect(width).toBeLessThanOrEqual(FITTED_LEGEND.maxWidth);
    expect(markup).toMatch(/> {2}😀+…</u);
  });

  it('leaves the legend of the application as it was', () => {
    expect(buildLegendSvg(rows('Debout')).width).toBe(900);
  });
});
