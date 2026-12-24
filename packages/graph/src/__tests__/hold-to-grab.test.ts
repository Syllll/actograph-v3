import { HoldToGrab } from '../interaction/hold-to-grab';
import {
  GRAB_HOLD_MS,
  GRAB_HOLD_TOLERANCE_PX,
  GRAB_MOUSE_THRESHOLD_PX,
  type ToolPointer,
} from '../interaction/types';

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
    expect(grab.phase).toBe('grabbed');
    // La prise part de la dernière position connue du doigt.
    expect(callbacks.onGrab).toHaveBeenCalledWith(at(10 + GRAB_HOLD_TOLERANCE_PX, 0, type));
    grab.move(at(300, 0, type));
    expect(callbacks.onAbort).not.toHaveBeenCalled();
    expect(grab.end()).toBe('drop');
    expect(grab.phase).toBe('idle');
  });

  it('abandonne si le doigt bouge avant la fin de l’appui', () => {
    const { grab, advance, callbacks, hasTimer } = setup();
    grab.start(at(10), callbacks);
    expect(grab.move(at(10 + GRAB_HOLD_TOLERANCE_PX + 1))).toBe('idle');
    expect(callbacks.onAbort).toHaveBeenCalledTimes(1);
    expect(hasTimer()).toBe(false);
    advance(GRAB_HOLD_MS);
    expect(callbacks.onGrab).not.toHaveBeenCalled();
    expect(grab.end()).toBe('none');
  });

  it('prend la cible à la souris au seuil de mouvement, sans attente', () => {
    const { grab, advance, callbacks, hasTimer } = setup();
    grab.start(at(10, 0, 'mouse'), callbacks);
    expect(hasTimer()).toBe(false);
    advance(GRAB_HOLD_MS * 2);
    expect(grab.move(at(10 + GRAB_MOUSE_THRESHOLD_PX, 0, 'mouse'))).toBe('holding');
    expect(grab.move(at(11 + GRAB_MOUSE_THRESHOLD_PX, 0, 'mouse'))).toBe('grabbed');
    expect(callbacks.onGrab).toHaveBeenCalledTimes(1);
    expect(grab.end()).toBe('drop');
  });

  it('rend « tap » pour un appui court', () => {
    const { grab, advance, callbacks, hasTimer } = setup();
    grab.start(at(10), callbacks);
    advance(100);
    expect(grab.end()).toBe('tap');
    expect(hasTimer()).toBe(false);
    expect(callbacks.onGrab).not.toHaveBeenCalled();
    expect(callbacks.onAbort).not.toHaveBeenCalled();
  });

  it('oublie le geste interrompu, avant comme après la prise', () => {
    const { grab, advance, callbacks } = setup();
    grab.start(at(10), callbacks);
    grab.cancel();
    advance(GRAB_HOLD_MS);
    expect(callbacks.onGrab).not.toHaveBeenCalled();
    expect(grab.end()).toBe('none');

    grab.start(at(10), callbacks);
    advance(GRAB_HOLD_MS);
    expect(grab.phase).toBe('grabbed');
    grab.cancel();
    expect(grab.end()).toBe('none');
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
