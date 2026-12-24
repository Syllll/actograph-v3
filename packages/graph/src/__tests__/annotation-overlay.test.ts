// Pixi lit l'agent utilisateur à l'import, y compris sous Node.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// La triangulation ne sert qu'au rendu GPU, absent ici.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import { CanvasTextMetrics, Container, Graphics, Text } from 'pixi.js';
import { exportSvgScene } from '../engine/svg-scene-exporter';
import { AnnotationOverlay } from '../annotations/AnnotationOverlay';
import { fakeHost, note, zone } from './annotation-test.helpers';

const texts = (node: Container): string[] => [
  ...(node instanceof Text && node.visible ? [node.text] : []),
  ...node.children.flatMap((child) => texts(child as Container)),
];

function setup() {
  const host = fakeHost();
  return { host, overlay: new AnnotationOverlay(host) };
}

describe('AnnotationOverlay', () => {
  it('dessine dès setItems, avec Graphics et Text seulement, et ne capte rien', () => {
    const { host, overlay } = setup();
    overlay.setItems([note(), zone()]);
    expect(overlay.container.eventMode).toBe('none');
    expect(texts(overlay.container)).toEqual(['Pause', 'Bonjour']);
    for (const view of overlay.container.children) {
      for (const child of view.children) {
        expect(child instanceof Graphics || child instanceof Text).toBe(true);
      }
    }
    expect(host.requestRender).toHaveBeenCalled();
  });

  it('ne demande une image après sync et syncPositions que si quelque chose a changé', () => {
    let offset = 0;
    const host = fakeHost({ timeToX: (ms: number) => 100 + offset + ms / 10 });
    const overlay = new AnnotationOverlay(host);
    overlay.setItems([note()]);
    const view = overlay.container.children[0];
    host.requestRender.mockClear();
    overlay.sync();
    overlay.syncPositions();
    expect(host.requestRender).not.toHaveBeenCalled();
    offset = 20;
    overlay.syncPositions();
    expect(host.requestRender).toHaveBeenCalledTimes(1);
    expect(overlay.container.children[0]).toBe(view);
  });

  it('ne dessine et ne touche rien une fois masqué', () => {
    const { overlay } = setup();
    overlay.setItems([note()]);
    overlay.setVisible(false);
    expect(overlay.container.children).toHaveLength(0);
    expect(overlay.hitTest(200, 100, 10)).toBeNull();
  });

  it('ne dessine rien sans scène', () => {
    const overlay = new AnnotationOverlay(fakeHost({ getRowLayout: () => null }));
    overlay.setItems([note()]);
    expect(overlay.container.children).toHaveLength(0);
  });

  it('montre le texte d’une infobulle ouverte, à l’export ou sans interaction', () => {
    const { overlay } = setup();
    overlay.setItems([note({ show: 'hover' })]);
    expect(texts(overlay.container)).toEqual([]);
    overlay.setOpened('n');
    expect(texts(overlay.container)).toEqual(['Bonjour']);
    overlay.setOpened(null);
    overlay.setExportMode(true);
    expect(texts(overlay.container)).toEqual(['Bonjour']);
    expect(overlay.hitTest(200, 100, 10)?.part).not.toBe('pin');
    overlay.setExportMode(false);
    overlay.setInteractive(false);
    expect(texts(overlay.container)).toEqual(['Bonjour']);
  });

  it('efface l’aperçu et l’ébauche à setItems, et les ignore à l’export', () => {
    const { overlay } = setup();
    overlay.setItems([note()]);
    overlay.setPreview('n', { atMs: 2000 });
    overlay.setDraft({ atMs: 0, toMs: 1000 });
    expect((overlay.getLayout('n') as { tip: { x: number } }).tip.x).toBe(300);
    expect(overlay.container.children).toHaveLength(2);
    expect(overlay.getItem('n')!.atMs).toBe(1000);
    overlay.setExportMode(true);
    expect((overlay.getLayout('n') as { tip: { x: number } }).tip.x).toBe(200);
    expect(overlay.container.children).toHaveLength(1);
    overlay.setExportMode(false);
    overlay.setItems([note()]);
    expect((overlay.getLayout('n') as { tip: { x: number } }).tip.x).toBe(200);
    expect(overlay.container.children).toHaveLength(1);
  });
});

describe('AnnotationOverlay et export SVG', () => {
  it('écrit les bulles, les zones et la flèche', () => {
    const measure = jest.spyOn(CanvasTextMetrics, 'measureText').mockReturnValue({
      lines: ['Bonjour'], lineWidths: [42], maxLineWidth: 42, lineHeight: 13,
      fontProperties: { ascent: 9, descent: 3, fontSize: 10 },
    } as CanvasTextMetrics);
    try {
      const overlay = new AnnotationOverlay(fakeHost());
      overlay.setItems([note({ show: 'hover' }), zone()]);
      overlay.setExportMode(true);
      const stage = new Container();
      stage.addChild(overlay.container);
      const { markup } = exportSvgScene(stage, 600, 400);
      expect(markup).toContain('Bonjour');
      expect(markup.toLowerCase()).toContain('#fff6d6');
      expect(markup.toLowerCase()).toContain('#a86a00');
      expect(markup.toLowerCase()).toContain('#d9b44a');
    } finally {
      measure.mockRestore();
    }
  });
});
