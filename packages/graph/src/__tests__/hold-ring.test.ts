// Pixi lit l'agent utilisateur à l'import, y compris sous Node.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// La triangulation ne sert qu'au rendu GPU, absent ici.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import { Graphics } from 'pixi.js';
import { HOLD_RING_OUTER_RADIUS_PX } from '../interaction/constants';
import { HoldRing } from '../interaction/hold-ring';

const instructions = (ring: HoldRing) => (ring.container.children[0] as Graphics).context.instructions.length;

describe('HoldRing', () => {
  it('se montre vide au point donné, se remplit, se cache', () => {
    const ring = new HoldRing();
    expect(ring.container.visible).toBe(false);
    ring.show(10, 20);
    expect([ring.container.visible, ring.container.x, ring.container.y]).toEqual([true, 10, 20]);
    expect(instructions(ring)).toBe(1);
    ring.setProgress(0.5);
    expect(instructions(ring)).toBe(2);
    ring.hide();
    expect(ring.container.visible).toBe(false);
    ring.destroy();
  });

  it('mesure 104 px, passe à l’état pris avec un rebond, et se déplace', () => {
    const ring = new HoldRing();
    ring.show(10, 20);
    expect(ring.container.getLocalBounds().width).toBeCloseTo(2 * HOLD_RING_OUTER_RADIUS_PX);
    expect(HOLD_RING_OUTER_RADIUS_PX).toBe(52);
    ring.setProgress(1);
    ring.setGrabbed();
    expect(instructions(ring)).toBe(1);
    ring.setBounce(0.5);
    expect(ring.container.scale.x).toBeGreaterThan(1);
    ring.setBounce(3);
    expect(ring.container.scale.x).toBe(1);
    ring.setBounce(0.5);
    ring.moveTo(30, 40);
    expect([ring.container.x, ring.container.y]).toEqual([30, 40]);
    ring.show(0, 0);
    expect(ring.container.scale.x).toBe(1);
  });
});
