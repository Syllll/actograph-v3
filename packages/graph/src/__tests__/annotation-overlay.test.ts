// Pixi lit l'agent utilisateur à l'import, y compris sous Node.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// La triangulation ne sert qu'au rendu GPU, absent ici.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import { CanvasTextMetrics, Container, Graphics, Text } from 'pixi.js';
import { ANNOTATION_PAINTS, ANNOTATION_SHAPES } from '@actograph/core';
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
  it('dessine dès update, avec Graphics et Text seulement, et ne capte rien', () => {
    const { host, overlay } = setup();
    overlay.update({ items: [note(), zone()] });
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
    overlay.update({ items: [note()] });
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

  it('un mouvement ne redessine que l’annotation déplacée, et une vue inchangée rien du tout', () => {
    let revision = 1;
    let offset = 0;
    const timeToX = jest.fn((ms: number) => 100 + offset + ms / 10);
    const overlay = new AnnotationOverlay(fakeHost({ getRevision: () => revision, timeToX }));
    overlay.update({
      items: Array.from({ length: 200 }, (_, i) => (i % 2
        ? note({ id: `n${i}`, atMs: i * 10 }) : zone({ id: `z${i}`, atMs: i * 10, toMs: i * 10 + 400 }))),
    });
    const redraws = jest.spyOn(Graphics.prototype, 'clear');
    try {
      overlay.setPreview('n101', { offset: { dx: 10, dy: 10 } });
      expect(redraws).toHaveBeenCalledTimes(1);
      overlay.setHighlighted('n101');
      expect(redraws).toHaveBeenCalledTimes(2);

      timeToX.mockClear();
      overlay.syncPositions();
      expect(timeToX).not.toHaveBeenCalled();
      revision += 1;
      overlay.syncPositions();
      expect(redraws).toHaveBeenCalledTimes(2);
      offset = 3;
      revision += 1;
      overlay.syncPositions();
      expect(redraws).toHaveBeenCalledTimes(202);
    } finally {
      redraws.mockRestore();
    }
  });

  it('données, visibilité et interaction : un seul dessin', () => {
    const { host, overlay } = setup();
    const redraws = jest.spyOn(Graphics.prototype, 'clear');
    try {
      overlay.update({ items: [note({ show: 'hover' })], visible: true, interactive: false });
      expect(redraws).toHaveBeenCalledTimes(1);
      expect(host.requestRender).toHaveBeenCalledTimes(1);
      expect(texts(overlay.container)).toEqual(['Bonjour']);
    } finally {
      redraws.mockRestore();
    }
  });

  it('ne dessine et ne touche rien une fois masqué', () => {
    const { overlay } = setup();
    overlay.update({ items: [note()] });
    overlay.update({ visible: false });
    expect(overlay.container.children).toHaveLength(0);
    expect(overlay.hitTest(200, 100, 10)).toBeNull();
  });

  it('ne dessine rien sans scène', () => {
    const overlay = new AnnotationOverlay(fakeHost({ getPlotRect: () => null }));
    overlay.update({ items: [note()] });
    expect(overlay.container.children).toHaveLength(0);
  });

  it('montre le texte d’une infobulle ouverte, à l’export ou sans interaction', () => {
    const { overlay } = setup();
    overlay.update({ items: [note({ show: 'hover' })] });
    expect(texts(overlay.container)).toEqual([]);
    overlay.setOpened('n');
    expect(texts(overlay.container)).toEqual(['Bonjour']);
    overlay.setOpened(null);
    overlay.setExportMode(true);
    expect(texts(overlay.container)).toEqual(['Bonjour']);
    expect(overlay.hitTest(200, 100, 10)?.part).not.toBe('pin');
    overlay.setExportMode(false);
    overlay.update({ interactive: false });
    expect(texts(overlay.container)).toEqual(['Bonjour']);
  });

  it('efface l’aperçu et l’ébauche aux données suivantes, et les ignore à l’export', () => {
    const { overlay } = setup();
    overlay.update({ items: [note()] });
    overlay.setPreview('n', { atMs: 2000 });
    overlay.setDraft({ atMs: 0, toMs: 1000 });
    expect((overlay.getLayout('n') as { tip: { x: number } }).tip.x).toBe(300);
    expect(overlay.container.children).toHaveLength(2);
    expect(overlay.getItem('n')!.atMs).toBe(1000);
    overlay.setExportMode(true);
    expect((overlay.getLayout('n') as { tip: { x: number } }).tip.x).toBe(200);
    expect(overlay.container.children).toHaveLength(1);
    overlay.setExportMode(false);
    overlay.update({ items: [note()] });
    expect((overlay.getLayout('n') as { tip: { x: number } }).tip.x).toBe(200);
    expect(overlay.container.children).toHaveLength(1);
  });
});

describe('AnnotationOverlay : formes et couleurs', () => {
  it('dessine la forme et la couleur par défaut comme avant', () => {
    const names = ['roundRect', 'fill', 'stroke'] as const;
    const calls: unknown[][] = [];
    const spies = names.map((name) => {
      const original = Graphics.prototype[name] as (...args: unknown[]) => Graphics;
      return jest.spyOn(Graphics.prototype, name).mockImplementation(function (this: Graphics, ...args: unknown[]) {
        calls.push([name, ...args]);
        return original.apply(this, args);
      });
    });
    try {
      const { overlay } = setup();
      overlay.update({ items: [zone(), note()] });
      const { bubble } = overlay.getLayout('n') as { bubble: { left: number; top: number; right: number; bottom: number } };
      expect(calls).toEqual([
        ['fill', { color: '#D9B44A', alpha: 0.18 }],
        ['stroke', { color: '#D9B44A', width: 1 }],
        ['fill', { color: '#FFF6D6', alpha: 0.85 }],
        ['stroke', { color: '#A86A00', width: 1.5 }],
        ['roundRect', bubble.left, bubble.top, bubble.right - bubble.left, bubble.bottom - bubble.top, 6],
        ['fill', { color: '#FFF6D6' }],
        ['stroke', { color: '#D9B44A', width: 1 }],
      ]);
      const text = overlay.container.children[1]!.children[1] as Text;
      expect([text.style.fill, text.x, text.y]).toEqual(['#3B3B3B', bubble.left + 8, bubble.top + 8]);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });

  it('redessine au changement de forme ou de couleur ; « text » colore le texte', () => {
    const { overlay } = setup();
    overlay.update({ items: [note()] });
    const text = () => overlay.container.children[0]!.children[1] as Text;
    overlay.update({ items: [note({ shape: 'text', color: 'blue' })] });
    expect(text().style.fill).toBe(ANNOTATION_PAINTS.blue.ink);
    overlay.update({ items: [note()] });
    expect(text().style.fill).toBe('#3B3B3B');
  });
});

describe('AnnotationOverlay et export SVG', () => {
  it.each([
    ...ANNOTATION_SHAPES.note.map((shape) => note({ shape, color: 'red' })),
    ...ANNOTATION_SHAPES.zone.map((shape) => zone({ shape, color: 'red' })),
  ])('écrit la forme $shape avec son texte et sa couleur', (item) => {
    const measure = jest.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(((text: string) => ({
      lines: text.split('\n'), lineWidths: [42], maxLineWidth: 42, lineHeight: 13,
      fontProperties: { ascent: 9, descent: 3, fontSize: 10 },
    })) as never);
    try {
      const overlay = new AnnotationOverlay(fakeHost());
      overlay.update({ items: [item] });
      overlay.setExportMode(true);
      const stage = new Container();
      stage.addChild(overlay.container);
      const markup = exportSvgScene(stage, 600, 400).markup.toLowerCase();
      expect(markup).toContain(item.text.toLowerCase());
      expect(markup).toMatch(/<(path|rect|polygon)/);
      const { fill, border, ink } = ANNOTATION_PAINTS.red;
      expect([fill, border, ink].some((color) => markup.includes(color.toLowerCase()))).toBe(true);
      expect(markup).not.toContain('#fff6d6');
    } finally {
      measure.mockRestore();
    }
  });


  it('écrit les bulles, les zones et la flèche', () => {
    const measure = jest.spyOn(CanvasTextMetrics, 'measureText').mockReturnValue({
      lines: ['Bonjour'], lineWidths: [42], maxLineWidth: 42, lineHeight: 13,
      fontProperties: { ascent: 9, descent: 3, fontSize: 10 },
    } as CanvasTextMetrics);
    try {
      const overlay = new AnnotationOverlay(fakeHost());
      overlay.update({ items: [note({ show: 'hover' }), zone()] });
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
