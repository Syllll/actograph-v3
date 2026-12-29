// Pixi lit l'agent utilisateur à l'import, y compris sous Node.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// La triangulation ne sert qu'au rendu GPU, absent ici.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import type { Graphics } from 'pixi.js';
import { ANNOTATION_SHAPES } from '@actograph/core';
import { layoutAnnotations, type NoteLayout, type Point } from '../annotations/annotation-layout';
import { NOTE_SHAPES, paintOf, speechOutline } from '../annotations/annotation-shapes';
import { AnnotationTextCache } from '../annotations/annotation-text';
import type { ScreenRect } from '../interaction/types';
import { note } from './annotation-test.helpers';

/** Note les tracés demandés à `Graphics`. */
function recorder() {
  const calls: Array<[string, unknown[]]> = [];
  const graphics: Record<string, unknown> = {};
  for (const name of ['moveTo', 'lineTo', 'stroke', 'fill', 'rect', 'roundRect', 'poly', 'circle']) {
    graphics[name] = (...args: unknown[]) => {
      calls.push([name, args]);
      return graphics;
    };
  }
  return { calls, graphics: graphics as unknown as Graphics };
}

const toPoints = (flat: number[]): Point[] =>
  Array.from({ length: flat.length / 2 }, (_, i) => ({ x: flat[2 * i]!, y: flat[2 * i + 1]! }));

function inside({ x, y }: Point, polygon: Point[]): boolean {
  let odd = false;
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!;
    if ((a.y > y) !== (b.y > y) && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) odd = !odd;
  });
  return odd;
}

/** Vrai si deux côtés non voisins du contour fermé se croisent. */
function crosses(outline: Point[]): boolean {
  // Les points répétés (côtés nuls) sont retirés.
  const points = outline.filter((p, i) => {
    const next = outline[(i + 1) % outline.length]!;
    return Math.hypot(p.x - next.x, p.y - next.y) > 1e-6;
  });
  const turn = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [points[i]!, points[(i + 1) % n]!, points[j]!, points[(j + 1) % n]!];
      if (turn(a, b, c) * turn(a, b, d) < -1e-9 && turn(c, d, a) * turn(c, d, b) < -1e-9) return true;
    }
  }
  return false;
}

function laidOut(shape: NoteLayout['shape'], text: string): NoteLayout & { bubble: ScreenRect } {
  const [layout] = layoutAnnotations([note({ shape, text })], {
    plot: { left: 100, right: 500, top: 50, bottom: 350 },
    frame: { width: 520, height: 400 },
    fontSize: 10,
    timeToX: (ms) => 100 + ms / 10,
    getRowAnchor: () => ({ y: 100 }) as never,
    getPlotRows: () => [],
    texts: new AnnotationTextCache((t) => t.length * 6),
    collapsible: true,
    openedId: null,
  });
  return layout as NoteLayout & { bubble: ScreenRect };
}

const TEXTS = ['', 'a', 'Bonjour', 'un texte assez long pour passer sur plusieurs lignes '.repeat(4)];

describe('formes des notes', () => {
  it.each(ANNOTATION_SHAPES.note)('%s garde son texte dans la bulle', (shape) => {
    for (const text of TEXTS) {
      const layout = laidOut(shape, text);
      const { calls, graphics } = recorder();
      NOTE_SHAPES[shape].draw(graphics, layout, { paint: paintOf(layout), highlighted: false });
      const { left, top, right, bottom } = layout.bubble;
      const { padding } = NOTE_SHAPES[shape];
      const poly = calls.find(([name]) => name === 'poly');
      if (!poly) {
        const [name, args] = calls.find(([n]) => n === 'roundRect' || n === 'rect')!;
        expect([name, args.slice(0, 4)]).toEqual([name, [left, top, right - left, bottom - top]]);
        continue;
      }
      const outline = toPoints(poly[1][0] as number[]);
      for (let i = 0; i <= 20; i += 1) {
        const x = left + padding + (i / 20) * (right - left - 2 * padding);
        const y = top + padding + (i / 20) * (bottom - top - 2 * padding);
        for (const point of [
          { x, y: top + padding }, { x, y: bottom - padding },
          { x: left + padding, y }, { x: right - padding, y },
        ]) expect(inside(point, outline)).toBe(true);
      }
      if (shape === 'cloud' || shape === 'burst') {
        for (const { x, y } of outline) {
          expect(x).toBeGreaterThanOrEqual(left - 1e-6);
          expect(x).toBeLessThanOrEqual(right + 1e-6);
          expect(y).toBeGreaterThanOrEqual(top - 1e-6);
          expect(y).toBeLessThanOrEqual(bottom + 1e-6);
        }
      }
    }
  });
});

describe('contour de la bulle de parole', () => {
  const rects = [
    { left: 100, top: 100, right: 220, bottom: 140 },
    // La plus petite : texte vide.
    { left: 100, top: 100, right: 116, bottom: 129 },
  ];

  it('atteint la pointe de chaque côté et près des coins, sans se croiser', () => {
    for (const rect of rects) {
      const xs = [rect.left - 80, rect.left - 2, rect.left + 3, (rect.left + rect.right) / 2,
        rect.right - 3, rect.right + 2, rect.right + 80];
      const ys = [rect.top - 80, rect.top - 2, rect.top + 3, (rect.top + rect.bottom) / 2,
        rect.bottom - 3, rect.bottom + 2, rect.bottom + 80];
      for (const x of xs) {
        for (const y of ys) {
          const outline = speechOutline(rect, { x, y });
          const outside = x < rect.left || x > rect.right || y < rect.top || y > rect.bottom;
          expect({ x, y, tip: outline.some((p) => p.x === x && p.y === y) }).toEqual({ x, y, tip: outside });
          expect({ x, y, crosses: crosses(outline) }).toEqual({ x, y, crosses: false });
        }
      }
    }
  });
});
