import {
  createEngine, installFrames, mockTextMetrics, sampleObservation, settle, MINUTE, T0,
} from './test-helpers/real-pixi-app';
import { Graphics, type Container } from 'pixi.js';

jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({
  __esModule: true, default: () => [],
}));

const TOOL_COLOR = '#abcdef';
const GHOST_COLOR = '#fedcba';
const NOTE_TEXT = 'Pause au salon';

interface Tools {
  layer: Container;
  ghostSlot: Container;
  annotationSlot: Container;
  annotations: { setExportMode(exporting: boolean): void };
  adjust: { sync(): void; syncPositions(): void; onPointerDown(): boolean; onPointerCancel(): void };
  ghost: { sync(): void };
}

describe('PixiApp : export avec les outils', () => {
  let frames: ReturnType<typeof installFrames>;

  beforeEach(() => {
    frames = installFrames();
    mockTextMetrics();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    frames.uninstall();
    jest.restoreAllMocks();
  });

  async function setup(interactive = true) {
    const kit = createEngine({ interactive });
    await kit.ready();
    kit.engine.setAnnotations([{
      id: 'a', kind: 'note', atMs: T0 + 10 * MINUTE, categoryId: 'traits', text: NOTE_TEXT,
      show: 'hover', offset: { dx: 40, dy: 60 }, shape: 'frame', color: 'yellow',
    }]);
    kit.engine.setTool('adjust');
    kit.engine.setData(sampleObservation());
    await settle(kit.engine.draw(), frames);
    const tools = (kit.engine as unknown as { toolset: { parts: Tools } }).toolset.parts;
    tools.layer.addChild(new Graphics().rect(200, 100, 5, 5).fill(TOOL_COLOR));
    tools.ghostSlot.addChild(new Graphics().rect(200, 100, 5, 5).fill(GHOST_COLOR));
    const visibility = () => ({
      tool: tools.layer.visible, ghost: tools.ghostSlot.visible, annotations: tools.annotationSlot.visible,
    });
    return { ...kit, tools, visibility };
  }

  const shown = { tool: true, ghost: true, annotations: true };

  it('SVG : annotations dessinées en bulles, calques d’outil absents puis remis', async () => {
    const { engine, tools, visibility } = await setup();
    const exportMode = jest.spyOn(tools.annotations, 'setExportMode');
    const svg = await settle(engine.exportAsSvg(), frames);
    expect(svg!.markup).toContain(NOTE_TEXT);
    expect(svg!.markup).not.toContain(TOOL_COLOR);
    expect(svg!.markup).not.toContain(GHOST_COLOR);
    expect(exportMode.mock.calls).toEqual([[true], [false]]);
    expect(visibility()).toEqual(shown);
  });

  it('SVG : situe le tracé dans le document', async () => {
    const { engine } = await setup();
    const svg = await settle(engine.exportAsSvg(), frames);
    const { x, y, width, height } = svg!.plot!;
    // Les libellés des lignes sont à gauche, ceux du temps en dessous.
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(width).toBeGreaterThan(svg!.width / 2);
    expect(x + width).toBeLessThanOrEqual(svg!.width + 1);
    expect(height).toBeGreaterThan(0);
    expect(y + height).toBeLessThan(svg!.height);
  });

  it('SVG : annotations: false, ou annotations masquées à l’écran, les laisse de côté', async () => {
    const { engine, visibility } = await setup();
    const without = await settle(engine.exportAsSvg({ annotations: false }), frames);
    expect(without!.markup).not.toContain(NOTE_TEXT);
    expect(visibility()).toEqual(shown);
    engine.setAnnotationsVisible(false);
    const hidden = await settle(engine.exportAsSvg(), frames);
    expect(hidden!.markup).not.toContain(NOTE_TEXT);
  });

  it.each([true, false])('image (interactif : %s) : même règle pendant l’extraction', async (interactive) => {
    const { engine, base64, visibility } = await setup(interactive);
    const during: unknown[] = [];
    base64.mockImplementation(async () => {
      during.push(visibility());
      return 'data:image/png;base64,AAAA';
    });
    await settle(engine.exportAsImage('png'), frames);
    await settle(engine.exportAsImage('jpeg', 0.9, { annotations: false }), frames);
    expect(during).toEqual([
      { tool: false, ghost: false, annotations: true },
      { tool: false, ghost: false, annotations: false },
    ]);
    expect(visibility()).toEqual(shown);
  });

  it('remet tout en état quand la capture échoue', async () => {
    const { engine, tools, base64, visibility } = await setup();
    const exportMode = jest.spyOn(tools.annotations, 'setExportMode');
    base64.mockRejectedValue(new Error('GPU'));
    await expect(settle(engine.exportAsImage('png', 1, { annotations: false }), frames)).rejects.toThrow('GPU');
    expect(visibility()).toEqual(shown);
    expect(exportMode).toHaveBeenLastCalledWith(false);
  });

  it('ne recalcule les calques d’outil qu’une fois la vue rétablie, et annule le geste en cours', async () => {
    const { engine, tools, fire } = await setup();
    jest.spyOn(tools.adjust, 'onPointerDown').mockReturnValue(true);
    const cancel = jest.spyOn(tools.adjust, 'onPointerCancel');
    const exporting = () => (engine as unknown as { exportInProgress: boolean }).exportInProgress;
    const states: boolean[] = [];
    jest.spyOn(tools.adjust, 'syncPositions').mockImplementation(() => { states.push(exporting()); });
    jest.spyOn(tools.ghost, 'sync').mockImplementation(() => { states.push(exporting()); });
    fire('pointerdown', {
      pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, isPrimary: true, clientX: 200, clientY: 100,
    });
    await settle(engine.exportAsSvg({ timeRange: 'full' }), frames);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(states).toEqual([false, false]);
  });
});
