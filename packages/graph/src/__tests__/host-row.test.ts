import {
  createEngine, installFrames, mockTextMetrics, sampleObservation, settle,
} from './test-helpers/real-pixi-app';
import { HostRow, measureHostRow } from '../export/host-row';

jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({
  __esModule: true, default: () => [],
}));

/** Formes et noms du tracé, dans l'ordre où ils sont dessinés. */
const shapes = (svg: string) =>
  [...svg.matchAll(/ d="([^"]+)"|<tspan[^>]*>([^<]*)</g)].map((m) => m[1] ?? m[2]);

describe('Une chronique dans une image commune', () => {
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

  it('dessine les mêmes formes que son propre graphe, sur la même échelle', async () => {
    const own = createEngine({ interactive: false });
    await own.ready();
    own.engine.setData(sampleObservation());
    await settle(own.engine.draw(), frames);
    const { plot, rows } = own.engine.getRowLayout()!;
    const bounds = own.engine.getDataTimeBounds()!;
    const svg = (await settle(own.engine.exportAsSvg(), frames))!.markup;

    const host = new HostRow();
    const row = (await settle(host.draw(sampleObservation(), {
      // La flèche de l'axe du temps dépasse de 20 px.
      left: plot.left, right: plot.right - 20, startMs: +bounds.start, endMs: +bounds.end,
    }, 'c1'), frames))!;
    const mine = shapes(row.body);
    expect(mine.length).toBeGreaterThan(5);
    const theirs = shapes(svg);
    expect(mine.filter((shape) => !theirs.includes(shape))).toEqual([]);
    expect(row.rows).toEqual(rows);
    expect(row.bottom).toBe(plot.bottom);
    expect(measureHostRow(sampleObservation()).bottom).toBe(plot.bottom);
    host.destroy();
  });

  it('partage une échelle plus longue que la chronique et un alignement plus large que ses noms', async () => {
    const host = new HostRow();
    const own = measureHostRow(sampleObservation());
    const kit = createEngine({ interactive: false });
    await kit.ready();
    kit.engine.setData(sampleObservation());
    const { start, end } = kit.engine.getDataTimeBounds()!;
    const draw = (left: number, k: number) => settle(host.draw(sampleObservation(), {
      left, right: left + 500, startMs: +start, endMs: +start + (+end - +start) * k,
    }, 'c1'), frames);
    const max = (body: string) => Math.max(...[...body.matchAll(/ d="([^"]+)" fill="none"/g)]
      .flatMap((m) => [...m[1].matchAll(/[ML]([\d.]+) /g)].map((n) => Number(n[1]))));
    const full = (await draw(own.left + 60, 1))!;
    const half = (await draw(own.left + 60, 2))!;
    expect(max(full.body)).toBe(own.left + 60 + 500);
    expect(max(half.body)).toBe(own.left + 60 + 250);
    expect(full.body).not.toMatch(/ id="(?!c1-)/);
    host.destroy();
  });
});
