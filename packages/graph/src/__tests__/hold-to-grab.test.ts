import { HoldToGrab } from '../interaction/hold-to-grab';
import { GRAB_HOLD_MS, GRAB_HOLD_TOLERANCE_PX, GRAB_MOUSE_THRESHOLD_PX } from '../interaction/constants';
import type { ToolPointer } from '../interaction/types';

const at = (x: number, y = 0, pointerType: ToolPointer['pointerType'] = 'touch'): ToolPointer => ({
  pointerId: 1, pointerType, x, y, clientX: x, clientY: y, button: 0,
});

function setup() {
  let now = 0;
  let timer: { callback: () => void; at: number } | null = null;
  const grab = new HoldToGrab({
    now: () => now,
    setTimer: (callback, ms) => (timer = { callback, at: now + ms }),
    clearTimer: (handle) => { if (timer === handle) timer = null; },
  });
  const advance = (ms: number) => {
    now += ms;
    if (timer && timer.at <= now) {
      const { callback } = timer;
      timer = null;
      callback();
    }
  };
  const callbacks = { onGrab: jest.fn(), onAbort: jest.fn() };
  return { grab, advance, callbacks, hasTimer: () => timer !== null };
}

describe('HoldToGrab', () => {
  it.each(['touch', 'pen'] as const)('prend la cible après un appui maintenu (%s)', (type) => {
    const { grab, advance, callbacks } = setup();
    grab.start(at(10, 0, type), callbacks);
    grab.move(at(10 + GRAB_HOLD_TOLERANCE_PX, 0, type));
    advance(GRAB_HOLD_MS - 1);
    expect(callbacks.onGrab).not.toHaveBeenCalled();
    advance(1);
    // La prise part de la dernière position connue du doigt.
    expect(callbacks.onGrab).toHaveBeenCalledWith(at(10 + GRAB_HOLD_TOLERANCE_PX, 0, type));
    grab.move(at(300, 0, type));
    expect(callbacks.onAbort).not.toHaveBeenCalled();
    expect(callbacks.onGrab).toHaveBeenCalledTimes(1);
  });

  it('abandonne si le doigt bouge avant la fin de l’appui', () => {
    const { grab, advance, callbacks, hasTimer } = setup();
    grab.start(at(10), callbacks);
    grab.move(at(10 + GRAB_HOLD_TOLERANCE_PX + 1));
    expect(callbacks.onAbort).toHaveBeenCalledTimes(1);
    expect(hasTimer()).toBe(false);
    advance(GRAB_HOLD_MS);
    grab.move(at(300));
    expect(callbacks.onGrab).not.toHaveBeenCalled();
    expect(callbacks.onAbort).toHaveBeenCalledTimes(1);
  });

  it('prend la cible à la souris au seuil de mouvement, sans attente', () => {
    const { grab, advance, callbacks, hasTimer } = setup();
    grab.start(at(10, 0, 'mouse'), callbacks);
    expect(hasTimer()).toBe(false);
    advance(GRAB_HOLD_MS * 2);
    grab.move(at(10 + GRAB_MOUSE_THRESHOLD_PX, 0, 'mouse'));
    expect(callbacks.onGrab).not.toHaveBeenCalled();
    grab.move(at(11 + GRAB_MOUSE_THRESHOLD_PX, 0, 'mouse'));
    grab.move(at(50, 0, 'mouse'));
    expect(callbacks.onGrab).toHaveBeenCalledTimes(1);
  });

  it('oublie l’appui interrompu', () => {
    const { grab, advance, callbacks, hasTimer } = setup();
    grab.start(at(10), callbacks);
    grab.cancel();
    expect(hasTimer()).toBe(false);
    advance(GRAB_HOLD_MS);
    expect(callbacks.onGrab).not.toHaveBeenCalled();
    expect(callbacks.onAbort).not.toHaveBeenCalled();
  });

  it('donne l’avancement de l’appui, de 0 à 1', () => {
    const { grab, advance, callbacks } = setup();
    expect(grab.progress()).toBe(0);
    grab.start(at(10), callbacks);
    expect(grab.progress()).toBe(0);
    advance(GRAB_HOLD_MS / 2);
    expect(grab.progress()).toBeCloseTo(0.5);
    advance(GRAB_HOLD_MS / 2);
    expect(grab.progress()).toBe(0);

    grab.start(at(10, 0, 'mouse'), callbacks);
    advance(GRAB_HOLD_MS / 2);
    expect(grab.progress()).toBe(0);
  });
});
