import { ToolController, type ToolPointerEvent } from '../interaction/ToolController';
import type { GraphToolId } from '../interaction/types';

type Listener = (evt: unknown) => void;

function fakeTarget() {
  const listeners = new Map<string, Listener[]>();
  return {
    listeners,
    addEventListener: (type: string, fn: Listener) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    removeEventListener: (type: string, fn: Listener) => {
      listeners.set(type, (listeners.get(type) ?? []).filter((other) => other !== fn));
    },
    fire: (type: string, evt: unknown) => [...(listeners.get(type) ?? [])].forEach((fn) => fn(evt)),
    count: () => [...listeners.values()].reduce((total, list) => total + list.length, 0),
  };
}

function fakeTool(id: GraphToolId) {
  const tool = {
    id,
    activate: jest.fn(),
    deactivate: jest.fn(),
    onPointerDown: jest.fn(() => false),
    onPointerMove: jest.fn(),
    onPointerUp: jest.fn(),
    onPointerCancel: jest.fn(),
    onHover: jest.fn(),
    sync: jest.fn(),
    syncPositions: jest.fn(),
    destroy: jest.fn(),
  };
  return tool;
}

function setup() {
  const view = fakeTarget();
  const canvasEvents = fakeTarget();
  const captured = new Set<number>();
  const canvas = {
    ...canvasEvents,
    ownerDocument: { defaultView: view },
    getBoundingClientRect: () => ({ left: 100, top: 20 }),
    setPointerCapture: jest.fn((id: number) => { captured.add(id); }),
    hasPointerCapture: (id: number) => captured.has(id),
    releasePointerCapture: jest.fn((id: number) => { captured.delete(id); }),
  };
  const adjust = fakeTool('adjust');
  const annotate = fakeTool('annotate');
  const deps = {
    getCanvas: () => canvas as unknown as HTMLCanvasElement,
    onHeld: jest.fn(),
    onReleased: jest.fn(),
    isBlocked: jest.fn(() => false),
    onHoldReleased: jest.fn(),
  };
  const controller = new ToolController(deps, { adjust, annotate });
  return { controller, adjust, annotate, deps, canvas, canvasEvents, view };
}

const pointer = (extra: Partial<ToolPointerEvent> = {}): ToolPointerEvent => ({
  pointerId: 1, pointerType: 'touch', clientX: 150, clientY: 60, button: 0, buttons: 1, isPrimary: true, ...extra,
});

describe('ToolController', () => {
  it('en « view », ne suit rien, ne consomme rien et n’écoute rien', () => {
    const { controller, adjust, annotate, deps, canvasEvents, view } = setup();
    expect(controller.getTool()).toBe('view');
    expect(controller.pointerDown(pointer())).toBe(false);
    expect(controller.pointerMove(pointer())).toBe(false);
    expect(controller.takeGesture(1)).toBe(false);
    expect(controller.pointerUp(pointer())).toBe(false);
    controller.pointerLeave(pointer());
    expect(canvasEvents.count() + view.count()).toBe(0);
    expect(deps.onHeld).not.toHaveBeenCalled();
    for (const tool of [adjust, annotate]) {
      expect(tool.onPointerDown).not.toHaveBeenCalled();
      expect(tool.onHover).not.toHaveBeenCalled();
    }
  });

  it('prise immédiate : capture le pointeur et réserve la suite du geste à l’outil', () => {
    const { controller, adjust, deps, canvas, canvasEvents, view } = setup();
    controller.setTool('adjust');
    adjust.onPointerDown.mockReturnValue(true);
    expect(controller.pointerDown(pointer({ pointerType: 'mouse' }))).toBe(true);
    expect(adjust.onPointerDown).toHaveBeenCalledWith({
      pointerId: 1, pointerType: 'mouse', x: 50, y: 40, clientX: 150, clientY: 60, button: 0,
    });
    expect(canvas.setPointerCapture).toHaveBeenCalledWith(1);
    expect(deps.onHeld).toHaveBeenCalledTimes(1);

    expect(controller.pointerMove(pointer({ pointerType: 'mouse', clientX: 170 }))).toBe(true);
    expect(adjust.onPointerMove).toHaveBeenCalledWith(expect.objectContaining({ x: 70 }));
    expect(controller.pointerUp(pointer({ pointerType: 'mouse', buttons: 0 }))).toBe(true);
    expect(adjust.onPointerUp).toHaveBeenCalledTimes(1);
    expect(adjust.onPointerCancel).not.toHaveBeenCalled();
    expect(canvas.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(deps.onReleased).toHaveBeenCalledTimes(1);
    expect(controller.isHeld()).toBe(false);
    expect(canvasEvents.count() + view.count()).toBe(0);
  });

  it('prise après coup : l’outil suit le pointeur, puis prend le geste', () => {
    const { controller, adjust, deps } = setup();
    controller.setTool('adjust');
    expect(controller.pointerDown(pointer())).toBe(false);
    expect(controller.pointerMove(pointer({ clientX: 152 }))).toBe(false);
    expect(adjust.onPointerMove).toHaveBeenCalledTimes(1);
    expect(controller.takeGesture(9)).toBe(false);
    expect(controller.takeGesture(1)).toBe(true);
    expect(controller.takeGesture(1)).toBe(true);
    expect(deps.onHeld).toHaveBeenCalledTimes(1);
    expect(controller.pointerMove(pointer({ clientX: 180 }))).toBe(true);
    expect(controller.pointerUp(pointer())).toBe(true);
    expect(controller.takeGesture(1)).toBe(false);
  });

  it('appui maintenu : le graphe ne suit plus ce pointeur, jusqu’à l’abandon ou la fin du geste', () => {
    const { controller } = setup();
    controller.setTool('adjust');
    controller.holdGesture(1);
    expect(controller.isPanSuspended()).toBe(false);
    controller.pointerDown(pointer());
    controller.holdGesture(9);
    expect(controller.isPanSuspended()).toBe(false);
    controller.holdGesture(1);
    expect(controller.isPanSuspended()).toBe(true);
    expect(controller.isHeld()).toBe(false);
    controller.releaseHold(1);
    expect(controller.isPanSuspended()).toBe(false);
    controller.holdGesture(1);
    controller.pointerUp(pointer());
    expect(controller.isPanSuspended()).toBe(false);
  });

  it('rend le pointeur au graphe là où il est quand l’appui maintenu est abandonné', () => {
    const { controller, deps } = setup();
    controller.setTool('adjust');
    controller.pointerDown(pointer());
    controller.holdGesture(1);
    controller.pointerMove(pointer({ clientX: 163, clientY: 65 }));
    controller.releaseHold(9);
    expect(deps.onHoldReleased).not.toHaveBeenCalled();
    controller.releaseHold(1);
    controller.releaseHold(1);
    expect(deps.onHoldReleased.mock.calls).toEqual([[163, 65]]);

    // Prise faite : le graphe ne reprend pas la main.
    controller.holdGesture(1);
    controller.takeGesture(1);
    controller.releaseHold(1);
    expect(deps.onHoldReleased).toHaveBeenCalledTimes(1);
  });

  it('pendant un export, aucun geste ne commence et rien ne se survole', () => {
    const { controller, adjust, deps, view } = setup();
    controller.setTool('adjust');
    deps.isBlocked.mockReturnValue(true);
    expect(controller.pointerDown(pointer())).toBe(false);
    expect(controller.takeGesture(1)).toBe(false);
    controller.pointerMove(pointer({ pointerType: 'mouse', buttons: 0 }));
    controller.pointerUp(pointer());
    for (const spy of [adjust.onPointerDown, adjust.onPointerMove, adjust.onPointerUp, adjust.onHover]) {
      expect(spy).not.toHaveBeenCalled();
    }
    expect(view.count()).toBe(0);
  });

  it('garde le geste si le navigateur refuse la capture', () => {
    const { controller, canvas } = setup();
    controller.setTool('adjust');
    canvas.setPointerCapture.mockImplementation(() => { throw new Error('NotFoundError'); });
    controller.pointerDown(pointer());
    expect(controller.takeGesture(1)).toBe(true);
    expect(controller.isHeld()).toBe(true);
  });

  it('un second doigt annule le geste, tenu ou non, et rend la main au graphe', () => {
    const { controller, adjust, deps } = setup();
    controller.setTool('adjust');
    for (const held of [true, false]) {
      adjust.onPointerDown.mockReturnValueOnce(held);
      adjust.onPointerCancel.mockClear();
      deps.onReleased.mockClear();
      controller.pointerDown(pointer());
      expect(controller.pointerDown(pointer({ pointerId: 2, isPrimary: false }))).toBe(false);
      expect(adjust.onPointerCancel).toHaveBeenCalledTimes(1);
      expect(deps.onReleased).toHaveBeenCalledTimes(held ? 1 : 0);
      expect(controller.takeGesture(1)).toBe(false);
      expect(controller.takeGesture(2)).toBe(false);
      adjust.onPointerUp.mockClear();
      expect(controller.pointerUp(pointer())).toBe(false);
      expect(adjust.onPointerUp).not.toHaveBeenCalled();
    }
    expect(adjust.onPointerDown).toHaveBeenCalledTimes(2);
  });

  it('Échap annule le geste tenu sans atteindre l’écran', () => {
    const { controller, adjust, view } = setup();
    controller.setTool('adjust');
    const key = (name: string) => ({ key: name, preventDefault: jest.fn(), stopPropagation: jest.fn() });

    controller.pointerDown(pointer());
    controller.takeGesture(1);
    const other = key('a');
    view.fire('keydown', other);
    expect(controller.isHeld()).toBe(true);
    const escape = key('Escape');
    view.fire('keydown', escape);
    expect(controller.isHeld()).toBe(false);
    expect(adjust.onPointerCancel).toHaveBeenCalledTimes(1);
    expect(escape.stopPropagation).toHaveBeenCalled();
    expect(other.stopPropagation).not.toHaveBeenCalled();
    // Bouton encore enfoncé : ni survol ni reprise du geste.
    controller.pointerMove(pointer({ pointerType: 'mouse' }));
    expect(adjust.onHover).not.toHaveBeenCalled();
    expect(view.count()).toBe(0);
  });

  it('pointercancel, perte de la capture et sortie du canevas annulent le geste', () => {
    const { controller, adjust, canvasEvents } = setup();
    controller.setTool('adjust');
    adjust.onPointerDown.mockReturnValue(true);
    const interruptions = [
      () => controller.pointerCancel(pointer()),
      () => canvasEvents.fire('lostpointercapture', { pointerId: 1 }),
      () => controller.pointerLeave(pointer()),
    ];
    interruptions.forEach((interrupt, index) => {
      controller.pointerDown(pointer());
      interrupt();
      expect(adjust.onPointerCancel).toHaveBeenCalledTimes(index + 1);
      expect(controller.isHeld()).toBe(false);
    });
  });

  it('ne donne à l’outil ni le bouton secondaire ni les autres pointeurs', () => {
    const { controller, adjust } = setup();
    controller.setTool('adjust');
    controller.pointerDown(pointer({ pointerType: 'mouse', button: 2, buttons: 2 }));
    expect(adjust.onPointerDown).not.toHaveBeenCalled();
    controller.pointerDown(pointer());
    controller.pointerMove(pointer({ pointerId: 5 }));
    controller.pointerUp(pointer({ pointerId: 5 }));
    expect(adjust.onPointerMove).not.toHaveBeenCalled();
    expect(adjust.onPointerUp).not.toHaveBeenCalled();
  });

  it('survol : souris sans bouton seulement, puis null à la sortie', () => {
    const { controller, adjust } = setup();
    controller.setTool('adjust');
    controller.pointerMove(pointer({ pointerType: 'mouse', buttons: 0 }));
    expect(adjust.onHover).toHaveBeenLastCalledWith(expect.objectContaining({ x: 50, y: 40 }));
    controller.pointerMove(pointer({ pointerType: 'mouse', buttons: 1 }));
    controller.pointerMove(pointer({ pointerType: 'pen', buttons: 0 }));
    expect(adjust.onHover).toHaveBeenCalledTimes(1);
    controller.pointerLeave(pointer({ pointerType: 'mouse' }));
    expect(adjust.onHover).toHaveBeenLastCalledWith(null);
  });

  it('changement d’outil : annule le geste, désactive l’ancien, active le nouveau', () => {
    const { controller, adjust, annotate } = setup();
    controller.setTool('adjust');
    controller.setTool('adjust');
    expect(adjust.activate).toHaveBeenCalledTimes(1);
    controller.pointerDown(pointer());
    controller.takeGesture(1);
    controller.setTool('annotate');
    const order = (fn: jest.Mock) => fn.mock.invocationCallOrder[0];
    expect(order(adjust.onPointerCancel)).toBeLessThan(order(adjust.deactivate));
    expect(order(adjust.deactivate)).toBeLessThan(order(annotate.activate));
    expect(annotate.sync).toHaveBeenCalledTimes(1);
    expect(controller.isHeld()).toBe(false);

    adjust.sync.mockClear();
    controller.sync();
    controller.syncPositions();
    expect(annotate.sync).toHaveBeenCalledTimes(2);
    expect(annotate.syncPositions).toHaveBeenCalledTimes(1);
    expect(adjust.sync).not.toHaveBeenCalled();
    expect(adjust.syncPositions).not.toHaveBeenCalled();
  });

  it('un outil peut en changer au relâchement sans que son geste soit annulé', () => {
    const { controller, adjust } = setup();
    controller.setTool('adjust');
    adjust.onPointerDown.mockReturnValue(true);
    adjust.onPointerUp.mockImplementation(() => controller.setTool('view'));
    controller.pointerDown(pointer());
    expect(controller.pointerUp(pointer())).toBe(true);
    expect(adjust.onPointerCancel).not.toHaveBeenCalled();
    expect(controller.getTool()).toBe('view');
  });

  it('la destruction annule le geste et détruit tous les outils', () => {
    const { controller, adjust, annotate, canvasEvents, view } = setup();
    controller.setTool('adjust');
    controller.pointerDown(pointer());
    controller.destroy();
    expect(adjust.onPointerCancel).toHaveBeenCalledTimes(1);
    expect(adjust.destroy).toHaveBeenCalledTimes(1);
    expect(annotate.destroy).toHaveBeenCalledTimes(1);
    expect(canvasEvents.count() + view.count()).toBe(0);
  });
});
