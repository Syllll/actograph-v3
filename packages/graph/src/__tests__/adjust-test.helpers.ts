/**
 * Cibles d'essai de l'outil Ajuster sur le faux hôte (10 ms par pixel, tracé de
 * (100, 50) à (500, 350)).
 *
 * - `lieu`, en traits : Cuisine (y 100) de 0 à 1000, Salon (y 130) de 1000 à
 *   2000, Terrasse (y 160) de 2000 à 4000 (Fin) ;
 * - `frise`, en frise (200 à 240) : f1 de 0 à 1500, f2 de 1500 à 4000 ;
 * - `appel`, ponctuelle (y 300) : un événement à 2500.
 */
import { DisplayModeEnum, type AdjustMark, type AdjustSegment } from '@actograph/core';
import type { AdjustTargets, GraphToolHost, RowAnchor, ToolPointer } from '../interaction/types';
import type { PlotHit } from '../utils/plot-hit-test.utils';
import { fakeHost } from './annotation-test.helpers';

const line = (y: number): RowAnchor => ({ y, top: 85, bottom: 175, displayMode: DisplayModeEnum.Normal });
const band: RowAnchor = { y: 220, top: 200, bottom: 240, displayMode: DisplayModeEnum.Frieze };

export const ADJUST_ROWS: Record<string, RowAnchor> = {
  'lieu:Cuisine': line(100),
  'lieu:Salon': line(130),
  'lieu:Terrasse': line(160),
  'frise:f1': band,
  'frise:f2': band,
  'appel:Appel': { y: 300, top: 285, bottom: 315, displayMode: DisplayModeEnum.Normal },
  'trait:Sonnerie': { y: 50, top: 50, bottom: 350, displayMode: DisplayModeEnum.VerticalLine },
  'fond:Jour': { y: 50, top: 50, bottom: 350, displayMode: DisplayModeEnum.Background },
};

export function mark(extra: Partial<AdjustMark> = {}): AdjustMark {
  return {
    id: 'm1', kind: 'change', categoryId: 'lieu', observableName: 'Salon', previousObservableName: 'Cuisine',
    atMs: 1000, minMs: 1, maxMs: 1999, ...extra,
  };
}

export function segment(extra: Partial<AdjustSegment> = {}): AdjustSegment {
  return {
    id: 's1', categoryId: 'lieu', observableName: 'Salon', startMs: 1000, endMs: 2000,
    startMarkId: 'm1', endMarkId: 'm2', minDeltaMs: -999, maxDeltaMs: 1999, ...extra,
  };
}

export function sampleTargets(extra: Partial<AdjustTargets> = {}): AdjustTargets {
  return {
    marks: [
      mark(),
      mark({ id: 'm2', observableName: 'Terrasse', previousObservableName: 'Salon', atMs: 2000, minMs: 1001, maxMs: 4000 }),
      mark({ id: 'f', categoryId: 'frise', observableName: 'f2', previousObservableName: 'f1', atMs: 1500, minMs: 1, maxMs: 4000 }),
      mark({ id: 'e', kind: 'event', categoryId: 'appel', observableName: 'Appel', previousObservableName: null, atMs: 2500, minMs: 0, maxMs: 4000 }),
    ],
    segments: [
      segment({ id: 's0', observableName: 'Cuisine', startMs: 0, endMs: 1000, startMarkId: null, endMarkId: 'm1', minDeltaMs: 0, maxDeltaMs: 0 }),
      segment(),
      segment({ id: 's2', observableName: 'Terrasse', startMs: 2000, endMs: 4000, startMarkId: 'm2', endMarkId: null, minDeltaMs: -999, maxDeltaMs: 2000 }),
      segment({ id: 'f1', categoryId: 'frise', observableName: 'f1', startMs: 0, endMs: 1500, startMarkId: null, endMarkId: 'f', minDeltaMs: 0, maxDeltaMs: 0 }),
      segment({ id: 'f2', categoryId: 'frise', observableName: 'f2', startMs: 1500, endMs: 4000, startMarkId: 'f', endMarkId: null, minDeltaMs: -1499, maxDeltaMs: 2500 }),
    ],
    categories: [
      { categoryId: 'lieu', continuous: true, observableNames: ['Cuisine', 'Salon', 'Terrasse'] },
      { categoryId: 'frise', continuous: true, observableNames: ['f1', 'f2'] },
      { categoryId: 'appel', continuous: false, observableNames: ['Appel'] },
    ],
    spans: [{ startMs: 0, endMs: 4000 }],
    ...extra,
  };
}

/** Ligne à moins de 15 px, comme le vrai test de position. */
function hitRow(x: number, y: number): PlotHit | null {
  for (const [key, row] of Object.entries(ADJUST_ROWS)) {
    const [categoryId, name] = key.split(':') as [string, string];
    const frieze = row.displayMode === DisplayModeEnum.Frieze;
    if (!frieze && row.displayMode !== DisplayModeEnum.Normal) continue;
    if (frieze ? y < row.top || y > row.bottom : Math.abs(y - row.y) > 15) continue;
    return {
      categoryId, continuous: categoryId !== 'appel', observableName: frieze ? null : name,
      timeMs: (x - 100) * 10, range: null,
    };
  }
  return null;
}

export function adjustHost(overrides: Partial<GraphToolHost> = {}) {
  return fakeHost({
    getRowAnchor: jest.fn((categoryId: string, name?: string | null) =>
      ADJUST_ROWS[`${categoryId}:${name}`] ?? null),
    hitTestPlot: jest.fn(hitRow),
    ...overrides,
  } as Partial<GraphToolHost>);
}

export function pointer(x: number, y: number, pointerType: ToolPointer['pointerType'] = 'mouse'): ToolPointer {
  return { pointerId: 1, pointerType, x, y, clientX: x + 5, clientY: y + 7, button: 0 };
}
