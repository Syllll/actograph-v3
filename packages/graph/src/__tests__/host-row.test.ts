import {
  createEngine, installFrames, mockTextMetrics, sampleObservation, settle, MINUTE, T0,
} from './test-helpers/real-pixi-app';
import type { IObservation } from '@actograph/core';
import { HostRow, measureHostRow } from '../export/host-row';

jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({
  __esModule: true, default: () => [],
}));

jest.mock('../gpu/pattern-canvas', () => ({
  ...jest.requireActual('../gpu/pattern-canvas'), createPatternCanvas: () => ({}),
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

  describe('à une hauteur réduite', () => {
    const LINE_HEIGHT = 1.2;
    type Meta = Record<string, unknown>;
    const chronicle = (meta: Meta = {}): IObservation => {
      const observation = sampleObservation() as IObservation & { meta: Meta };
      observation.meta = meta;
      return observation;
    };
    const frame = { left: 200, right: 700, startMs: T0, endMs: T0 + 60 * MINUTE };
    const draw = (host: HostRow, observation: IObservation, scale?: number) =>
      settle(host.draw(observation, frame, 'c1', scale), frames).then((row) => row!);
    /** Noms de lignes, dans l'ordre, avec leur ordonnée à l'écran et leur taille. */
    const names = (svg: string) =>
      [...svg.matchAll(/<g transform="matrix\(1 0 0 1 ([\d.-]+) ([\d.-]+)\)"[^>]*><text[^>]*font-size="([\d.]+)"[^>]*><tspan[^>]*>([^<]*)</g)]
        .map(([, , y, size, text]) => ({ text, y: Number(y), size: Number(size) }))
        .sort((a, b) => a.y - b.y);
    const colors = (svg: string) => [...svg.matchAll(/(?:stroke|fill)="(#[0-9a-f]+)"/g)].map((m) => m[1]);
    const count = (svg: string) => shapes(svg).length;

    it('ne change rien à 1, même après une chronique réduite', async () => {
      const host = new HostRow();
      const before = await draw(host, chronicle());
      await draw(host, chronicle({ graphYCompact: 0.5 }), 0.3);
      expect(await draw(host, chronicle(), 1)).toEqual(before);
      expect(measureHostRow(chronicle(), 1)).toEqual(measureHostRow(chronicle()));
      host.destroy();
    });

    it.each([0.8, 0.5, 0.3])('réduit tout le tracé dans la même proportion (%s)', async (scale) => {
      const host = new HostRow();
      for (const meta of [{}, { graphYCompact: 0.25 }, { graphYCompact: 2, graphYAxisFontSize: 20 }]) {
        const full = await draw(host, chronicle(meta));
        const small = await draw(host, chronicle(meta), scale);
        expect(small.bottom).toBeCloseTo(full.bottom * scale, 6);
        expect(measureHostRow(chronicle(meta), scale).bottom).toBeCloseTo(small.bottom, 6);
        expect(small.rows.map((row) => row.categoryId)).toEqual(full.rows.map((row) => row.categoryId));
        small.rows.forEach((row, i) => {
          expect(row.top).toBeCloseTo(full.rows[i]!.top * scale, 6);
          expect(row.height).toBeCloseTo(full.rows[i]!.height * scale, 6);
          expect(row.displayMode).toBe(full.rows[i]!.displayMode);
        });
        expect(names(small.body).map((name) => name.text)).toEqual(names(full.body).map((name) => name.text));
        expect(count(small.body)).toBe(count(full.body));
        expect(colors(small.body)).toEqual(colors(full.body));
      }
      host.destroy();
    });

    it('garde des noms lisibles qui ne se chevauchent pas', async () => {
      const host = new HostRow();
      for (const graphFriezeHeight of [12, 40]) {
        for (const scale of [1, 0.7, 0.5, 0.4, 0.3]) {
          const found = names((await draw(host, chronicle({ graphFriezeHeight }), scale)).body);
          expect(found.map((name) => name.text)).toEqual(['t1', 't2', 't3', 'frise']);
          for (const [i, { y, size }] of found.entries()) {
            expect(size).toBeGreaterThanOrEqual(7);
            expect(size).toBeLessThanOrEqual(12);
            // Frise au plancher : l'encre des lettres (la taille du texte) reste séparée.
            const line = graphFriezeHeight === 12 && scale < 0.4 ? size : size * LINE_HEIGHT;
            if (i) expect(y - found[i - 1]!.y).toBeGreaterThanOrEqual(line - 1e-6);
          }
        }
      }
      host.destroy();
    });

    it('laisse visibles une frise très basse et un trait fin', async () => {
      const host = new HostRow();
      const { rows, body } = await draw(host, chronicle({ graphFriezeHeight: 12 }), 0.3);
      expect(rows.find((row) => row.categoryId === 'frise')!.height).toBeCloseTo(6, 6);
      // L'épaisseur est écrite avant l'étirement vertical de 0,3 : 2 px à l'écran.
      const widths = [...body.matchAll(/ d="M[\d.]+ ([\d.]+)L[\d.]+ \1" fill="none" stroke="#ff0000" stroke-width="([\d.]+)"/g)]
        .map((m) => Number(m[2]));
      expect(widths).toHaveLength(1);
      for (const width of widths) expect(width * 0.3).toBeCloseTo(2, 3);
      host.destroy();
    });

    it.each([1, 0.5])('fait place à une flèche et à une bulle posées sous le tracé (%s)', async (scale) => {
      const host = new HostRow();
      const item = { at: T0 + 10 * MINUTE, y: 1, text: 'Dessous', color: 'green' };
      const arrow = { ...item, id: 'z', kind: 'zone', to: T0 + 50 * MINUTE, shape: 'arrow', offset: { dx: 0, dy: 300 } };
      const note = { ...item, id: 'n', kind: 'note', offset: { dx: 0, dy: 300 } };
      const plain = measureHostRow(chronicle(), scale);
      for (const found of [arrow, note]) {
        const { bottom } = measureHostRow(chronicle({ annotations: { items: [found] } }), scale);
        // Dessinée à sa vraie hauteur, que la taille du canevas ne borne pas.
        const { body } = await draw(host, chronicle({ annotations: { items: [found] } }), scale);
        const text = names(body).find((name) => name.text === 'Dessous')!;
        expect(Math.abs(text.y - (plain.bottom + 300 * scale))).toBeLessThan(12);
        expect(bottom).toBeGreaterThan(text.y);
        expect(bottom - text.y).toBeLessThan(40);
      }
      // Masquée une par une ou toutes ensemble : aucune place perdue.
      expect(measureHostRow(chronicle({ annotations: { items: [{ ...arrow, hidden: true }] } }), scale)).toEqual(plain);
      expect(measureHostRow(chronicle({ annotations: { visible: false, items: [arrow] } }), scale)).toEqual(plain);
      host.destroy();
    });

    it('garde les motifs et rapproche les bulles de leur pointe', async () => {
      const host = new HostRow();
      const at = T0 + 10 * MINUTE;
      const observation = () => {
        const found = chronicle({
          annotations: { items: [{ id: 'n', kind: 'note', at, text: 'Note', yRatio: 0.5, offset: { dx: 0, dy: 80 }, show: 'always' }] },
        });
        const protocol = found.protocol as unknown as { _items: { children: { graphPreferences?: object }[] }[] };
        protocol._items[1]!.children[0]!.graphPreferences = { color: '#ff0000', backgroundPattern: 'dots' };
        return found;
      };
      const pattern = (svg: string) =>
        svg.match(/patternTransform="matrix\(([^)]*)\)"/)![1]!.split(' ').map(Number);
      const full = await draw(host, observation());
      const small = await draw(host, observation(), 0.5);
      // Le motif compense l'étirement vertical de l'hôte.
      expect(pattern(small.body)[0]).toBe(pattern(full.body)[0]);
      expect(pattern(small.body)[3]! * 0.5).toBeCloseTo(pattern(full.body)[3]!, 4);
      expect(small.body).toContain('Note');
      host.destroy();
    });
  });
});
