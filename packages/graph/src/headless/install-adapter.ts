import { DOMAdapter, type Adapter } from 'pixi.js';
import type { FontMeasurer } from './font-measurer';

const noop = (): void => undefined;

/** Contexte 2D réduit : mesure des textes ; le tracé (tuiles de motifs) est sans effet. */
class HeadlessContext2D {
  font = '10px Arial';
  letterSpacing = '0px';
  textLetterSpacing = '0px';
  strokeStyle = '';
  fillStyle = '';
  lineWidth = 1;
  clearRect = noop;
  beginPath = noop;
  moveTo = noop;
  lineTo = noop;
  stroke = noop;
  arc = noop;
  fill = noop;

  constructor(private readonly measurer: FontMeasurer) {}

  measureText(text: string) {
    return this.measurer.measure(text, this.font);
  }
}

/** Point d'extension officiel de Pixi : aucune variable globale du navigateur n'est posée. */
export function installHeadlessAdapter(measurer: FontMeasurer): void {
  const unsupported = (name: string) => () => {
    throw new Error(`Headless graph: ${name} unavailable`);
  };
  DOMAdapter.set({
    createCanvas: (width = 0, height = 0) => {
      const context = new HeadlessContext2D(measurer);
      return {
        width,
        height,
        getContext: (type: string) => (type === '2d' ? context : null),
      };
    },
    getCanvasRenderingContext2D: () => HeadlessContext2D,
    getWebGLRenderingContext: unsupported('WebGL'),
    getNavigator: () => ({ userAgent: 'headless', gpu: null }),
    getBaseUrl: () => '',
    getFontFaceSet: () => null,
    fetch: unsupported('fetch'),
    parseXML: unsupported('parseXML'),
    createImage: unsupported('createImage'),
  } as unknown as Adapter);
}
