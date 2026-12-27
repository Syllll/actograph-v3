jest.mock('pixi.js', () => {
  class MockDisplayObject {
    visible = true;
    eventMode = 'auto';
    x = 0;
    y = 0;
    angle = 0;
    text = '';
    parent: MockDisplayObject | null = null;
    anchor = { x: 0, y: 0, set: jest.fn() };
    style: Record<string, unknown> = {};
    children: MockDisplayObject[] = [];
    addChild(child: MockDisplayObject) {
      child.parent = this;
      this.children.push(child);
      return child;
    }
    removeChild(child: MockDisplayObject) {
      this.children = this.children.filter((c) => c !== child);
      if (child.parent === this) {
        child.parent = null;
      }
      return child;
    }
    destroy() {
      this.parent?.removeChild(this);
    }
  }

  // Signature objet de Pixi v8 : `new Text({ text, style })`.
  class MockText extends MockDisplayObject {
    constructor(options: { text?: string; style?: Record<string, unknown> } = {}) {
      super();
      this.style = options.style ?? {};
      if (options.text !== undefined) {
        this.text = options.text;
      }
    }
  }

  return {
    Application: class {},
    Container: MockDisplayObject,
    Text: MockText,
  };
});

import { Container, Text } from 'pixi.js';
import { AxisLabelOverlay, type AxisLabelDescriptor } from '../layers/AxisLabelOverlay';

function makeDescriptor(
  partial: Partial<AxisLabelDescriptor> & Pick<AxisLabelDescriptor, 'id' | 'kind'>,
): AxisLabelDescriptor {
  return {
    text: partial.text ?? partial.id,
    worldX: partial.worldX ?? 0,
    worldY: partial.worldY ?? 0,
    angleDeg: partial.angleDeg ?? 0,
    anchorX: partial.anchorX ?? 0,
    anchorY: partial.anchorY ?? 0,
    fontSize: partial.fontSize ?? 12,
    fontFamily: partial.fontFamily ?? 'Arial',
    fill: partial.fill ?? 'black',
    kind: partial.kind,
    id: partial.id,
    labelWidth: partial.labelWidth,
    fontWeight: partial.fontWeight,
    fontStyle: partial.fontStyle,
    priority: partial.priority,
    offsetYPx: partial.offsetYPx,
  };
}

describe('AxisLabelOverlay', () => {
  let overlay: AxisLabelOverlay;
  let overlayRoot: Container;

  beforeEach(() => {
    overlayRoot = new Container();
    overlay = new AxisLabelOverlay();
    overlayRoot.addChild(overlay.container);
    overlay.setProjectors({
      worldToOverlay: (p) => ({ x: p.x * 2, y: p.y * 2 }),
    });
  });

  it('projects labels into overlay space on sync', () => {
    overlay.sync([
      makeDescriptor({
        id: 'y-1',
        kind: 'y-tick',
        worldX: 10,
        worldY: 20,
      }),
    ]);

    const text = overlay.container.children[0] as Text;
    expect(text.x).toBe(20);
    expect(text.y).toBe(40);
  });

  it('skips overlapping x-tick labels but keeps y-tick labels', () => {
    overlay.sync([
      makeDescriptor({
        id: 'x-1',
        kind: 'x-tick',
        worldX: 10,
        labelWidth: 50,
        anchorX: 0,
      }),
      makeDescriptor({
        id: 'x-2',
        kind: 'x-tick',
        worldX: 15,
        labelWidth: 50,
        anchorX: 0,
      }),
      makeDescriptor({
        id: 'y-1',
        kind: 'y-tick',
        worldX: 5,
        worldY: 10,
      }),
    ]);

    const texts = overlay.container.children as Text[];
    expect(texts.length).toBe(2);
    const visibleTexts = texts.filter((t) => t.visible);
    expect(visibleTexts.length).toBe(2);
    expect(visibleTexts.some((t) => t.text === 'x-1')).toBe(true);
    expect(visibleTexts.some((t) => t.text === 'y-1')).toBe(true);
    expect(texts.some((t) => t.text === 'x-2')).toBe(false);
  });

  it('syncPositions updates coordinates without clearing labels', () => {
    overlay.sync([
      makeDescriptor({
        id: 'y-1',
        kind: 'y-tick',
        worldX: 10,
        worldY: 20,
      }),
    ]);

    const childCountBefore = overlay.container.children.length;
    overlay.setProjectors({
      worldToOverlay: (p) => ({ x: p.x * 3, y: p.y * 3 }),
    });
    overlay.syncPositions();

    expect(overlay.container.children.length).toBe(childCountBefore);
    const text = overlay.container.children[0] as Text;
    expect(text.x).toBe(30);
    expect(text.y).toBe(60);
  });

  it('reuses label pool across successive sync calls', () => {
    const descriptors = [
      makeDescriptor({
        id: 'y-1',
        kind: 'y-tick',
        worldX: 10,
        worldY: 20,
      }),
      makeDescriptor({
        id: 'y-2',
        kind: 'y-tick',
        worldX: 10,
        worldY: 40,
      }),
    ];

    const createTextSpy = jest.spyOn(
      overlay as unknown as { createText: (descriptor: AxisLabelDescriptor) => Text },
      'createText',
    );

    for (let i = 0; i < 5; i++) {
      overlay.sync(descriptors);
    }

    expect(createTextSpy).toHaveBeenCalledTimes(2);
    expect(overlay.container.children.length).toBe(2);
    createTextSpy.mockRestore();
  });

  it('recreate option replaces pooled Text instances', () => {
    const descriptors = [
      makeDescriptor({
        id: 'y-1',
        kind: 'y-tick',
        worldX: 10,
        worldY: 20,
      }),
    ];

    overlay.sync(descriptors);
    const first = overlay.container.children[0];

    overlay.sync(descriptors, { recreate: true });

    expect(overlay.container.children.length).toBe(1);
    expect(overlay.container.children[0]).not.toBe(first);
  });

  it('updates existing label text in place when the id is unchanged', () => {
    overlay.sync([
      makeDescriptor({
        id: 'x-tick-1',
        kind: 'x-tick',
        text: '10:00',
        worldX: 40,
        labelWidth: 20,
      }),
    ]);
    const first = overlay.container.children[0] as Text;

    overlay.sync([
      makeDescriptor({
        id: 'x-tick-1',
        kind: 'x-tick',
        text: '10:00:00',
        worldX: 40,
        labelWidth: 40,
      }),
    ]);

    expect(overlay.container.children.length).toBe(1);
    expect(overlay.container.children[0]).toBe(first);
    expect(first.text).toBe('10:00:00');
  });

  it('syncPositions after clear does not recreate labels', () => {
    overlay.sync([
      makeDescriptor({
        id: 'y-1',
        kind: 'y-tick',
        worldX: 10,
        worldY: 20,
      }),
    ]);

    overlay.clear();
    overlay.syncPositions();

    expect(overlay.container.children.length).toBe(0);
  });

  it('clamps format-mention labels to the overlay viewport width', () => {
    overlay.setViewportSize(100);
    overlay.sync([
      makeDescriptor({
        id: 'format-mention',
        kind: 'format-mention',
        worldX: 80,
        worldY: 10,
        labelWidth: 40,
        anchorX: 0.5,
      }),
    ]);

    const text = overlay.container.children[0] as Text;
    // world 80 → overlay 160 with the *2 projector; clamp to viewport 100 - 20.
    expect(text.x).toBe(80);
  });

  it('clamps a right-anchored mention and applies its screen offset below the labels', () => {
    overlay.setViewportSize(100);
    overlay.sync([
      makeDescriptor({
        id: 'format-mention',
        kind: 'format-mention',
        worldX: 80,
        worldY: 10,
        labelWidth: 40,
        anchorX: 1,
        offsetYPx: 30,
      }),
    ]);

    const text = overlay.container.children[0] as Text;
    // world 80 → overlay 160 ; ancre à droite : ramené au bord droit de la vue.
    expect(text.x).toBe(100);
    // world 10 → overlay 20, plus 30 px écran indépendants du zoom.
    expect(text.y).toBe(50);
  });

  it('thins x-tick labels by priority instead of left to right', () => {
    const tick = (id: string, worldX: number, priority: number) =>
      makeDescriptor({ id, kind: 'x-tick', worldX, worldY: 0, labelWidth: 30, angleDeg: 0, anchorX: 0.5, priority });
    overlay.sync([tick('a', 0, 0), tick('b', 10, 1000), tick('c', 20, 0)]);
    const visible = overlay.container.children.filter((child) => child.visible).map((child) => (child as Text).text);
    expect(visible).toEqual(['b']);
  });
});

it('recomputes Auto before collisions on zoom, while keeping text at the requested screen size', () => {
  const overlay = new AxisLabelOverlay();
  overlay.setProjectors({ worldToOverlay: p => p });
  const descriptors = [0, 100].map((x, index) => ({
    ...makeDescriptor({ id: `auto-${index}`, kind: 'x-tick', worldX: x,
      labelWidth: 80, fontSize: 24 }), automaticOrientation: true,
  }));
  overlay.sync(descriptors);
  expect(overlay.container.children.map(child => (child as Text).angle)).toEqual([0, 0]);
  overlay.setProjectors({ worldToOverlay: p => ({ x: p.x / 2, y: p.y }) });
  overlay.syncPositions();
  expect(overlay.container.children.filter(c => c.visible).map(c => (c as Text).angle)).toEqual([45]);
  expect((overlay.container.children[0] as Text).style.fontSize).toBe(24);
  overlay.setProjectors({ worldToOverlay: p => p });
  overlay.syncPositions();
  expect(overlay.container.children.map(c => (c as Text).angle)).toEqual([0, 0]);
});


it('gives newly created labels valid font defaults, including a format mention added after font resizing', () => {
  const overlay = new AxisLabelOverlay();
  overlay.setProjectors({ worldToOverlay: p => p });
  overlay.sync([makeDescriptor({ id: 'large', kind: 'x-tick', fontSize: 24 })]);
  overlay.sync([makeDescriptor({ id: 'large', kind: 'x-tick', fontSize: 24 }),
    makeDescriptor({ id: 'mention', kind: 'format-mention', fontSize: 11, fontStyle: 'italic' })]);
  const mention = overlay.container.children.find(child => (child as Text).text === 'mention') as Text;
  expect(mention.style.fontSize).toBe(11);
  expect(mention.style.fontStyle).toBe('italic');
  expect(mention.style.fontWeight).toBe('normal');
});

it('cale les noms droits sur les pixels, et recrée un libellé qui se redresse', () => {
  const overlay = new AxisLabelOverlay();
  overlay.setProjectors({ worldToOverlay: (p) => p });
  const texts = () => (overlay.container as unknown as { children: Text[] }).children;
  overlay.sync([
    makeDescriptor({ id: 'y', kind: 'y-tick' }),
    makeDescriptor({ id: 'x', kind: 'x-tick', angleDeg: 45 }),
  ]);
  expect(texts().map((t) => t.roundPixels)).toEqual([true, false]);
  const [name] = texts();
  overlay.sync([makeDescriptor({ id: 'y', kind: 'y-tick' }), makeDescriptor({ id: 'x', kind: 'x-tick' })]);
  expect(texts().map((t) => t.roundPixels)).toEqual([true, true]);
  expect(texts()[0]).toBe(name);
});
