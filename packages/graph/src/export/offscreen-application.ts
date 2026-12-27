import { Container, Rectangle, type Application } from 'pixi.js';

/** Ce que le moteur lit d'un canevas : sa taille. Sans pointeur ni fenêtre. */
export function createOffscreenCanvas(width: number, height: number): HTMLCanvasElement {
  const ignore = () => undefined;
  return {
    style: {},
    parentElement: null,
    ownerDocument: { defaultView: null },
    getBoundingClientRect: () => ({
      left: 0, top: 0, right: width, bottom: height, width, height,
    }),
    addEventListener: ignore,
    removeEventListener: ignore,
  } as unknown as HTMLCanvasElement;
}

/** Double de l'`Application` Pixi : une scène et une taille, sans moteur de rendu. */
export function createOffscreenApplication(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): Application {
  const ignore = () => undefined;
  const screen = new Rectangle(0, 0, width, height);
  return {
    canvas,
    screen,
    stage: new Container(),
    ticker: { stop: ignore },
    renderer: {
      resize(nextWidth: number, nextHeight: number) {
        screen.width = nextWidth;
        screen.height = nextHeight;
      },
    },
    init: async () => undefined,
    render: ignore,
    destroy: ignore,
  } as unknown as Application;
}
