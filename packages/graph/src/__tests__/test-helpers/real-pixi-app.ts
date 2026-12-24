/**
 * `PixiApp` complet sur les vrais conteneurs de Pixi, sans GPU : seuls
 * l'`Application` (rendu, extraction) et la mesure des textes sont remplacés.
 * Le fichier de test doit d'abord neutraliser `earcut` (voir
 * `svg-scene-exporter.test.ts`) et importer ce module avant `pixi.js`.
 */
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

import { CanvasTextMetrics, Container, Rectangle } from 'pixi.js';
import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  type IObservation,
  type IProtocolItem,
} from '@actograph/core';
import { PixiApp } from '../../pixi-app';

export const T0 = Date.UTC(2026, 0, 5, 8, 0, 0);
export const MINUTE = 60_000;

type Handler = (evt: unknown) => void;

function category(id: string, displayMode: DisplayModeEnum, names: string[], extra: object = {}): IProtocolItem {
  return {
    id,
    name: id,
    type: ProtocolItemTypeEnum.Category,
    action: displayMode === DisplayModeEnum.VerticalLine
      ? ProtocolItemActionEnum.Discrete : ProtocolItemActionEnum.Continuous,
    graphPreferences: { displayMode, color: '#112233' },
    children: names.map((name) => ({
      id: `${id}-${name}`, name, type: ProtocolItemTypeEnum.Observable,
      ...(name.endsWith('1') ? { graphPreferences: { color: '#ff0000' } } : {}),
    })),
    ...extra,
  } as IProtocolItem;
}

/** Une heure, une catégorie par mode d'affichage et une catégorie masquée. */
export function sampleObservation(): IObservation {
  const items = [
    category('traits', DisplayModeEnum.Normal, ['t1', 't2', 't3']),
    category('frise', DisplayModeEnum.Frieze, ['f1', 'f2']),
    category('fond', DisplayModeEnum.Background, ['b1', 'b2']),
    category('fond-cible', DisplayModeEnum.Background, ['s1'], {
      graphPreferences: { displayMode: DisplayModeEnum.Background, supportCategoryId: 'frise' },
    }),
    category('verticale', DisplayModeEnum.VerticalLine, ['v1']),
    category('masquee', DisplayModeEnum.Normal, ['m1'], {
      graphPreferences: { displayMode: DisplayModeEnum.Normal, visible: false },
    }),
  ];
  const reading = (id: number, type: ReadingTypeEnum, minute: number, name: string | null = null) =>
    ({ id, type, name, dateTime: new Date(T0 + minute * MINUTE) });
  return {
    readings: [
      reading(1, ReadingTypeEnum.START, 0),
      reading(2, ReadingTypeEnum.DATA, 5, 't1'),
      reading(3, ReadingTypeEnum.DATA, 5, 'f1'),
      reading(4, ReadingTypeEnum.DATA, 20, 't2'),
      reading(5, ReadingTypeEnum.DATA, 30, 'v1'),
      reading(6, ReadingTypeEnum.STOP, 60),
    ],
    protocol: { _items: items },
  } as unknown as IObservation;
}

/** Images d'animation déclenchées à la main. */
export function installFrames(): { flush(): void; uninstall(): void } {
  let next = 1;
  const pending = new Map<number, () => void>();
  const scope = globalThis as unknown as Record<string, unknown>;
  const previous = { raf: scope.requestAnimationFrame, caf: scope.cancelAnimationFrame };
  scope.requestAnimationFrame = (callback: () => void) => {
    pending.set(next, callback);
    return next++;
  };
  scope.cancelAnimationFrame = (id: number) => { pending.delete(id); };
  return {
    flush() {
      const callbacks = [...pending.values()];
      pending.clear();
      callbacks.forEach((callback) => callback());
    },
    uninstall() {
      scope.requestAnimationFrame = previous.raf;
      scope.cancelAnimationFrame = previous.caf;
    },
  };
}

export function mockTextMetrics(): void {
  jest.spyOn(CanvasTextMetrics, 'measureText').mockImplementation((text) => {
    const value = String(text ?? '');
    const width = value.length * 6;
    return {
      text: value, lines: [value], lineWidths: [width], maxLineWidth: width, width,
      height: 14, lineHeight: 14, fontProperties: { ascent: 10, descent: 4, fontSize: 14 },
    } as unknown as CanvasTextMetrics;
  });
}

export function createEngine(options: { interactive?: boolean } = {}) {
  const engine = new PixiApp();
  const listeners = new Map<string, Handler[]>();
  const captured = new Set<number>();
  const windowListeners = new Map<string, Handler>();
  const canvas = {
    style: { cursor: '', touchAction: '' },
    parentElement: null,
    ownerDocument: {
      defaultView: {
        addEventListener: (type: string, fn: Handler) => windowListeners.set(type, fn),
        removeEventListener: (type: string) => windowListeners.delete(type),
      },
    },
    getBoundingClientRect: () => ({ left: 10, top: 5, width: 800, height: 400, right: 810, bottom: 405 }),
    addEventListener: (type: string, fn: Handler) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    removeEventListener: (type: string, fn: Handler) => {
      listeners.set(type, (listeners.get(type) ?? []).filter((other) => other !== fn));
    },
    setPointerCapture: (id: number) => { captured.add(id); },
    hasPointerCapture: (id: number) => captured.has(id),
    releasePointerCapture: (id: number) => { captured.delete(id); },
  };
  const screen = new Rectangle(0, 0, 800, 400);
  const stage = new Container();
  const base64 = jest.fn(async (_options: unknown) => 'data:image/png;base64,AAAA');
  const app = {
    canvas, screen, stage,
    ticker: { stop: jest.fn() },
    renderer: {
      resize: (width: number, height: number) => { screen.width = width; screen.height = height; },
      extract: { base64 },
    },
    init: jest.fn(async () => undefined),
    render: jest.fn(),
    destroy: jest.fn(),
  };
  Object.assign(engine, { app });
  const ready = () => engine.init({
    view: canvas as unknown as HTMLCanvasElement,
    interactive: options.interactive,
  });
  const fire = (type: string, evt: Record<string, unknown> = {}) => {
    const event = { target: null, preventDefault: jest.fn(), stopPropagation: jest.fn(), ...evt };
    for (const fn of listeners.get(type) ?? []) fn(event);
    return event;
  };
  return {
    engine, app, stage, canvas, listeners, windowListeners, captured, base64, ready, fire,
    pressKey: (key: string) =>
      windowListeners.get('keydown')?.({ key, preventDefault: jest.fn(), stopPropagation: jest.fn() }),
  };
}

/** Dessine et déclenche les images d'animation jusqu'à la fin du dessin. */
export async function settle<T>(work: Promise<T>, frames: { flush(): void }): Promise<T> {
  let done = false;
  const tracked = work.finally(() => { done = true; });
  tracked.catch(() => undefined);
  for (let i = 0; i < 50 && !done; i += 1) {
    frames.flush();
    await new Promise((resolve) => setImmediate(resolve));
  }
  return tracked;
}
