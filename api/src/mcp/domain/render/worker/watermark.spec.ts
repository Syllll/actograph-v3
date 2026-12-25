import { addStudentWatermark } from './watermark';

const SVG = '<svg><g/></svg>';
/** Chasse moyenne d'Arimo en gras, capitales. */
const measure = (text: string) => text.length * 0.7;
const EM_WIDTH = 14 * (0.7 + 0.08);

describe('student watermark', () => {
  it.each<[string, number, number]>([
    ['typical', 1000, 315],
    ['two rows', 1000, 75],
    ['wide and flat', 2200, 75],
    ['tall and narrow', 280, 1500],
    ['large', 1360, 1755],
    ['tiny', 190, 75],
  ])('is centred on a %s plot, large and inside it', (_, width, height) => {
    const plot = { x: 146, y: 176, width, height };
    const svg = addStudentWatermark(SVG, plot, measure);
    expect(svg.startsWith('<svg><g/><text ')).toBe(true);
    expect(
      svg.endsWith('fill-opacity="0.14">ACCÈS ÉTUDIANT</text></svg>'),
    ).toBe(true);
    const [, angle, cx, cy] = (
      /rotate\((\S+) (\S+) (\S+)\)/.exec(svg) ?? []
    ).map(Number);
    expect([cx, cy]).toEqual([146 + width / 2, 176 + height / 2]);
    expect(angle).toBeLessThan(0);
    expect(angle).toBeGreaterThanOrEqual(-24);
    const size = Number(/font-size="([\d.]+)"/.exec(svg)?.[1]);
    const radians = (-angle * Math.PI) / 180;
    const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
    const across = size * (EM_WIDTH * cos + sin);
    const up = size * (EM_WIDTH * sin + cos);
    expect(across).toBeLessThanOrEqual(width);
    expect(up).toBeLessThanOrEqual(height);
    // Lisible : elle remplit l'un des deux côtés.
    expect(Math.max(across / width, up / height)).toBeGreaterThan(0.6);
    expect(size).toBeGreaterThan(12);
  });

  it('fails rather than leaving the graph unmarked', () => {
    const plot = { x: 0, y: 0, width: 100, height: 100 };
    expect(() => addStudentWatermark('', plot, measure)).toThrow();
    for (const flat of [{ height: 0 }, { width: 0 }, { width: NaN }]) {
      expect(() =>
        addStudentWatermark(SVG, { ...plot, ...flat }, measure),
      ).toThrow();
    }
  });
});
