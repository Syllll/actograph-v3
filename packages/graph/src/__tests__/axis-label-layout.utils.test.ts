import { getYAxisObservableHeight } from '../lib/axis-layout.constants';
import { selectNonOverlappingLabels, rotatedLabelBounds, resolveAutomaticLabelAngle } from '../utils/axis-label-layout.utils';

describe('selectNonOverlappingLabels', () => {
  it('keeps all labels when they do not overlap', () => {
    const items = [
      { id: 'a', x: 10, width: 20, anchorX: 0 },
      { id: 'b', x: 50, width: 20, anchorX: 0 },
      { id: 'c', x: 100, width: 20, anchorX: 0 },
    ];

    const kept = selectNonOverlappingLabels(items);

    expect(kept).toEqual(new Set(['a', 'b', 'c']));
  });

  it('skips overlapping labels from left to right while considering all candidates', () => {
    const items = [
      { id: 'a', x: 10, width: 40, anchorX: 0 },
      { id: 'b', x: 30, width: 40, anchorX: 0 },
      { id: 'c', x: 80, width: 30, anchorX: 0 },
      { id: 'd', x: 95, width: 30, anchorX: 0 },
    ];

    const kept = selectNonOverlappingLabels(items, 4);

    expect(kept.has('a')).toBe(true);
    expect(kept.has('b')).toBe(false);
    expect(kept.has('c')).toBe(true);
    expect(kept.has('d')).toBe(false);
  });

  it('uses anchorX when computing horizontal extent', () => {
    const items = [
      { id: 'a', x: 50, width: 40, anchorX: 0.5 },
      { id: 'b', x: 65, width: 20, anchorX: 0 },
    ];

    const kept = selectNonOverlappingLabels(items, 0);

    expect(kept.has('a')).toBe(true);
    expect(kept.has('b')).toBe(false);
  });

  describe('avec rangs d’éclaircissage', () => {
    /** Graduations tous les 10 px, rang binaire de l'ordinal (0 = rang maximal). */
    const ticks = (firstOrdinal: number, count: number, width = 14) => Array.from({ length: count }, (_, index) => {
      const ordinal = firstOrdinal + index;
      let zeros = 0;
      for (let n = ordinal; n > 0 && n % 2 === 0; n /= 2) zeros += 1;
      return { id: String(ordinal), x: ordinal * 10, width, priority: ordinal === 0 ? 20 : zeros };
    });
    const kept = (items: ReturnType<typeof ticks>, padding = 4) =>
      [...selectNonOverlappingLabels(items, padding)].map(Number).sort((a, b) => a - b);

    it('le rang inférieur cède : les libellés gardés restent ancrés quand la plage glisse', () => {
      // Fenêtre 10…17 puis 11…18 : sans rang, la parité des libellés gardés s'inverserait.
      expect(kept(ticks(10, 8))).toEqual([10, 12, 14, 16]);
      expect(kept(ticks(11, 8))).toEqual([12, 14, 16, 18]);
    });

    it('éclaircit régulièrement, sans libellé de bord qui comble un trou', () => {
      // Libellés de 30 px tous les 10 px : un sur quatre, y compris aux bords.
      expect(kept(ticks(9, 12, 30))).toEqual([12, 16, 20]);
      expect(kept(ticks(10, 12, 30))).toEqual([12, 16, 20]);
      expect(kept(ticks(11, 12, 30))).toEqual([12, 16, 20]);
    });

    it('un libellé isolé trop près d’un repère cède seul, sans éclaircir tout l’axe', () => {
      // 01, 06, 11, 16, 21, 26 puis le 1er suivant à 3 jours du 26 (février).
      const items = [0, 50, 100, 150, 200, 250, 280].map((x, index) => ({
        id: String(index), x, width: 40, priority: index === 0 || index === 6 ? 10 : index % 2 === 0 ? 1 : 0,
      }));
      expect([...selectNonOverlappingLabels(items, 4)]).toEqual(['0', '1', '2', '3', '4', '6']);
    });

    it('à rang égal, les deux cèdent, sauf au rang le plus élevé où celui de gauche reste', () => {
      const equal = [
        { id: 'b', x: 0, width: 30, priority: 0 },
        { id: 'c', x: 20, width: 30, priority: 0 },
        { id: 'a', x: 100, width: 30, priority: 5 },
        { id: 'd', x: 200, width: 30, priority: 0 },
      ];
      expect([...selectNonOverlappingLabels(equal, 4)]).toEqual(['a', 'd']);
      const top = [
        { id: 'a', x: 0, width: 30, priority: 7 },
        { id: 'b', x: 20, width: 30, priority: 7 },
        { id: 'c', x: 40, width: 30, priority: 7 },
      ];
      expect([...selectNonOverlappingLabels(top, 4)]).toEqual(['a', 'c']);
    });

    it('ne laisse jamais deux libellés gardés se chevaucher', () => {
      let seed = 7;
      const random = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
      };
      for (let round = 0; round < 300; round += 1) {
        const items = Array.from({ length: 30 }, (_, index) => ({
          id: String(index), x: Math.round(random() * 600), width: 10 + Math.round(random() * 60),
          priority: Math.floor(random() * 5),
        }));
        const keptIds = selectNonOverlappingLabels(items, 4);
        const boxes = items.filter((item) => keptIds.has(item.id)).sort((a, b) => a.x - b.x);
        for (let index = 1; index < boxes.length; index += 1) {
          expect(boxes[index]!.x).toBeGreaterThanOrEqual(boxes[index - 1]!.x + boxes[index - 1]!.width + 4);
        }
        expect(keptIds.size).toBeGreaterThan(0);
      }
    });

    it('sans chevauchement : tous gardés, quel que soit le rang', () => {
      const items = [0, 1, 2].map((index) => ({ id: String(index), x: index * 100, width: 20, priority: index }));
      expect(selectNonOverlappingLabels(items).size).toBe(3);
    });
  });

  it('returns empty set for empty input', () => {
    expect(selectNonOverlappingLabels([])).toEqual(new Set());
  });
});


describe('rotated label layout', () => {
  it('extends downwards on both inclinations and uses the proper left/right anchor', () => {
    const right = rotatedLabelBounds(200, 24, 45, 0);
    const left = rotatedLabelBounds(200, 24, -45, 1);
    expect(right.bottom).toBeCloseTo(left.bottom);
    expect(left.left).toBeCloseTo(-right.right);
    expect(left.top).toBeCloseTo(0);
    expect(right.top).toBeCloseTo(0);
    const horizontal = rotatedLabelBounds(200, 24, 0, 0.5);
    expect(horizontal.left).toBeCloseTo(-100);
    expect(horizontal.right).toBeCloseTo(100);
    expect(horizontal.top).toBeCloseTo(0);
    expect(horizontal.bottom).toBeCloseTo(24);
  });

  it('chooses horizontal only when every candidate fits, before hiding collisions', () => {
    const labels = [{ id: 'a', x: 0, width: 80, anchorX: 0.5 },
      { id: 'b', x: 90, width: 80, anchorX: 0.5 }];
    expect(resolveAutomaticLabelAngle(labels)).toBe(0);
    expect(resolveAutomaticLabelAngle([...labels, { id: 'c', x: 100, width: 80, anchorX: 0.5 }])).toBe(45);
  });
});


it('scales Y row spacing with text while keeping legacy metadata at 30px', () => {
  expect(getYAxisObservableHeight(undefined)).toBe(30);
  expect(getYAxisObservableHeight(12)).toBe(30);
  expect(getYAxisObservableHeight(24)).toBe(60);
  expect(getYAxisObservableHeight(10)).toBe(25);
});
