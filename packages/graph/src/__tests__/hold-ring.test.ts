// Pixi lit l'agent utilisateur à l'import, y compris sous Node.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// La triangulation ne sert qu'au rendu GPU, absent ici.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import { Graphics } from 'pixi.js';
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
});
