import { DOMAdapter, type ICanvas } from 'pixi.js';

let measureCanvas: ICanvas | null = null;

/** Pixi's adapter: the DOM in a browser, font files in the headless entry. */
function getMeasureCanvas(): ICanvas | null {
  if (!measureCanvas) {
    try {
      measureCanvas = DOMAdapter.get().createCanvas();
    } catch {
      return null; // Neither a DOM nor an adapter (unit tests).
    }
  }
  return measureCanvas;
}

/** Text metrics shared by axis layout and descriptors, in screen pixels. */
export function measureAxisTextWidth(text: string, fontSize: number, fontFamily: string,
  fontStyle?: string): number {
  const context = getMeasureCanvas()?.getContext('2d');
  if (!context) return text.length * fontSize * 0.6;
  context.font = `${fontStyle ? `${fontStyle} ` : ''}${fontSize}px ${fontFamily}`;
  return context.measureText(text).width;
}
