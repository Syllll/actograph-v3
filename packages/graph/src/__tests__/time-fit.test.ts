import { createEngine, installFrames, mockTextMetrics, sampleObservation, settle } from './test-helpers/real-pixi-app';
import type { PixiApp } from '../pixi-app';

jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({
  __esModule: true, default: () => [],
}));

describe('« Tout afficher » avec un temps étiré', () => {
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

  async function setup({ x = 1, height = 400, fontSize = 12 } = {}) {
    const kit = createEngine();
    await kit.ready();
    const { engine, app } = kit;
    const box = { width: 800, height };
    app.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: box.width, bottom: box.height, ...box });
    engine.setGraphRenderOptions({ yAxisFontSize: fontSize }, { redraw: false });
    engine.setData(sampleObservation());
    const run = async (action: () => Promise<unknown> | void) => {
      await settle(Promise.resolve(action()).then(() => undefined), frames);
    };
    await run(() => engine.setAxisStretch({ x }, { redraw: false }));
    await run(() => engine.settleInitialLayoutFit());
    const camera = engine as unknown as { viewport: { x: number; scale: { x: number; y: number } } };
    /** Dernière abscisse du tracé, à l'écran. */
    const end = () => engine.getRowLayout()!.plot.right;
    const resize = (next: Partial<typeof box>) => run(() => {
      Object.assign(box, next);
      engine.resizeFromCanvas();
      return engine.draw();
    });
    return { ...kit, engine: engine as PixiApp, run, end, camera, resize, rowScale: () => camera.viewport.scale.y };
  }

  it.each([12, 16])('ramène le temps à la largeur, sans réduire les lignes (police %i)', async (fontSize) => {
    const { engine, run, end, rowScale } = await setup({ fontSize });
    const rows = rowScale();
    await run(() => engine.setAxisStretch({ x: 3 }));
    expect(engine.getTimeFit()).toEqual({ whole: false, stretchX: 3 });
    expect(end()).toBeGreaterThan(800);
    const changes = jest.fn();
    engine.events.on('timeFit', changes);

    await run(() => engine.fitView());
    const fit = engine.getTimeFit()!;
    expect(fit.whole).toBe(true);
    expect(fit.stretchX).toBeGreaterThanOrEqual(1);
    expect(fit.stretchX).toBeLessThan(3);
    expect(engine.getAxisStretch().x).toBe(fit.stretchX);
    expect(changes).toHaveBeenLastCalledWith(fit);
    expect(end()).toBeLessThanOrEqual(800);
    expect(rowScale()).toBeCloseTo(rows, 3);
  });

  it('un graphe réduit par sa hauteur remplit la largeur', async () => {
    const { engine, run, end } = await setup({ height: 160 });
    const before = end();
    await run(() => engine.setAxisStretch({ x: 3 }));
    await run(() => engine.fitView());
    expect(engine.getTimeFit()!.stretchX).toBeGreaterThan(1.2);
    expect(end()).toBeGreaterThan(before);
    expect(end()).toBeLessThanOrEqual(800);
  });

  it('reste entier quand le canevas change de taille, puis retrouve l’étirement', async () => {
    const { engine, run, end, resize } = await setup({ height: 160 });
    await run(() => engine.setAxisStretch({ x: 3 }));
    await run(() => engine.fitView());
    const { stretchX } = engine.getTimeFit()!;
    await resize({ height: 260 });
    expect(engine.getTimeFit()).toMatchObject({ whole: true });
    expect(engine.getTimeFit()!.stretchX).toBeLessThan(stretchX);
    expect(end()).toBeLessThanOrEqual(800);
    await resize({ height: 160 });
    expect(engine.getTimeFit()).toEqual({ whole: true, stretchX });
  });

  it('garde un étirement voulu plus large que la vue à l’ouverture et au retour sur l’écran', async () => {
    const { engine, run, resize } = await setup({ x: 3 });
    expect(engine.getTimeFit()).toEqual({ whole: false, stretchX: 3 });
    engine.refreshAfterResume();
    await run(() => engine.draw());
    await resize({ height: 300 });
    expect(engine.getAxisStretch().x).toBe(3);
  });

  it('le même réglage redit ne défait pas le cadrage ; un autre choix s’applique', async () => {
    const { engine, run } = await setup({ x: 3 });
    await run(() => engine.fitView());
    const { x } = engine.getAxisStretch();
    await run(() => engine.setAxisStretch({ x: 3 }));
    expect(engine.getAxisStretch().x).toBe(x);
    await run(() => engine.setAxisStretch({ x }));
    expect(engine.getTimeFit()).toEqual({ whole: true, stretchX: x });
    await run(() => engine.setAxisStretch({ x: 2 }));
    expect(engine.getTimeFit()).toEqual({ whole: false, stretchX: 2 });
    await run(() => engine.fitView());
    await run(() => engine.setAxisStretch({ x: 2 }, { chosen: true }));
    expect(engine.getTimeFit()).toEqual({ whole: false, stretchX: 2 });
  });

  it('une vue zoomée à la main garde sa place quand le canevas change de taille', async () => {
    const { engine, resize } = await setup();
    engine.zoomIn();
    const zoom = engine.getZoomLevel();
    await resize({ height: 300 });
    expect(engine.getZoomLevel()).toBe(zoom);
  });
});
