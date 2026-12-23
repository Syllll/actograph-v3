import * as safeGraphicsUtils from '../../utils/safe-graphics.utils';

type RectOptions = { fill?: unknown; stroke?: unknown };
export type RectCall = [graphic: unknown, x: number, y: number, w: number, h: number, options?: RectOptions];
/** Forme commune à `spyOnRects()` et à un espion Jest, pour les fonctions d'aide des tests. */
export type RectSpy = ReturnType<typeof spyOnRects>;

/**
 * Observe les rectangles tracés par les couches, qu'ils passent par
 * `safeRect` (un par un) ou par `safeRectBatch` (regroupés par couleur) :
 * `mock.calls` les rend un par un, dans l'ordre d'appel, sous la forme des
 * arguments de `safeRect`.
 */
export function spyOnRects() {
  const single = jest.spyOn(safeGraphicsUtils, 'safeRect');
  const batch = jest.spyOn(safeGraphicsUtils, 'safeRectBatch');
  return {
    mock: {
      get calls(): RectCall[] {
        const ordered: Array<{ order: number; calls: RectCall[] }> = [];
        single.mock.calls.forEach((call, index) => {
          ordered.push({ order: single.mock.invocationCallOrder[index]!, calls: [call as unknown as RectCall] });
        });
        batch.mock.calls.forEach(([graphic, rects, options], index) => {
          const calls: RectCall[] = [];
          for (let i = 0; i + 3 < rects.length; i += 4) {
            calls.push([graphic, rects[i]!, rects[i + 1]!, rects[i + 2]!, rects[i + 3]!, options as RectOptions]);
          }
          ordered.push({ order: batch.mock.invocationCallOrder[index]!, calls });
        });
        return ordered.sort((a, b) => a.order - b.order).flatMap((entry) => entry.calls);
      },
    },
    mockClear(): void {
      single.mockClear();
      batch.mockClear();
    },
    mockRestore(): void {
      single.mockRestore();
      batch.mockRestore();
    },
  };
}
