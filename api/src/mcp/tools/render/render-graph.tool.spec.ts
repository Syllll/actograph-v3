import { ReadingTypeEnum } from '@actograph/core';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import {
  MAX_PNG_BYTES,
  RENDER_LIMITS,
  RenderLimits,
} from '../../domain/render/limits';
import { RenderWorkerHost } from '../../domain/render/worker-host';
import {
  ChronicleSeed,
  McpHarness,
  startMcpHarness,
  ToolResult,
} from '../../test/mcp-harness';
import { category, TYPICAL } from '../read/fixtures';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { buildRender } = require('../../../../scripts/build-render.js');

/** Largeur et hauteur lues dans l'en-tête, après contrôle de la signature. */
function pngSize(base64: string): { width: number; height: number } {
  const png = Buffer.from(base64, 'base64');
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(png.subarray(-8, -4).toString()).toBe('IEND');
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** Pixels RGBA d'un PNG 8 bits non entrelacé, tel que resvg l'écrit. */
function decodePng(base64: string) {
  const png = Buffer.from(base64, 'base64');
  const { width, height } = pngSize(base64);
  expect([png[24], png[25], png[28]]).toEqual([8, 6, 0]);
  const chunks: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') {
      chunks.push(png.subarray(at + 8, at + 8 + length));
    }
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  const data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x;
      const left = x >= 4 ? data[at - 4] : 0;
      const up = y ? data[at - stride] : 0;
      const corner = y && x >= 4 ? data[at - stride - 4] : 0;
      const p = left + up - corner;
      const [a, b, c] = [left, up, corner].map((v) => Math.abs(p - v));
      const paeth = a <= b && a <= c ? left : b <= c ? up : corner;
      const add = [0, left, up, (left + up) >> 1, paeth][filter];
      data[at] = raw[y * (stride + 1) + 1 + x] + add;
    }
  }
  return { width, height, data };
}

/** Balises équilibrées, aucune balise ni entité inattendue. */
function expectWellFormed(svg: string): void {
  const open: string[] = [];
  const rest = svg.replace(
    /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z:-]+="[^"<]*")*)\s*(\/?)>/g,
    (_tag, close, name, _attributes, single) => {
      if (close) expect(open.pop()).toBe(name);
      else if (!single) open.push(name);
      return '';
    },
  );
  expect(open).toEqual([]);
  expect(rest).not.toMatch(/[<>]/);
  expect(rest).not.toMatch(/&(?!(?:amp|lt|gt|quot|apos);)/);
}

/**
 * Rendu factice retenu jusqu'à `release()` : l'ordre d'arrivée dans la file ne
 * dépend plus de la vitesse de la base (30 ms ne suffisaient pas sur PostgreSQL).
 */
function heldRender() {
  let open = false;
  const held: Array<() => void> = [];
  return {
    wait: (): Promise<void> =>
      open ? Promise.resolve() : new Promise((resolve) => held.push(resolve)),
    release(): void {
      open = true;
      held.splice(0).forEach((resolve) => resolve());
    },
  };
}

/** Attend qu'un des appels soit refusé, pendant que les rendus sont retenus. */
function firstRefusal(calls: Array<Promise<{ isError?: boolean }>>) {
  return Promise.race(
    calls.map((call) =>
      call.then((result) =>
        result.isError ? result : new Promise<never>(() => undefined),
      ),
    ),
  );
}

const long = (count: number): ChronicleSeed => ({
  name: `${count} relevés`,
  meta: { timeZone: 'Europe/Paris' },
  items: [category('Posture', 'continuous', ['Debout', 'Assis'])],
  readings: Array.from({ length: count }, (_, index) => ({
    name: index % 2 ? 'Assis' : 'Debout',
    dateTime: new Date(
      Date.parse('2026-12-14T08:00:00Z') + index * 7_000,
    ).toISOString(),
  })),
});

/**
 * Le moteur vient de `packages/graph/dist-cjs`, absent d'un clone neuf. L'essai
 * se saute alors en le disant, sauf en intégration continue, où l'absence
 * passerait inaperçue.
 */
const engine = join(
  __dirname,
  '../../../../../packages/graph/dist-cjs/headless/index.js',
);
const built = existsSync(engine);
if (!built && process.env.ACTOGRAPH_REQUIRE_GRAPH === '1') {
  throw new Error(`Missing ${engine}: run "yarn build:cjs" in packages/graph`);
}

(built ? describe : describe.skip)(
  built
    ? 'render_graph'
    : 'render_graph (SKIPPED: run "yarn build:cjs" in packages/graph)',
  () => {
    let h: McpHarness;
    let host: RenderWorkerHost;
    let folder: string;
    let id: string;
    const now = jest.spyOn(Date, 'now');
    let clock = Date.now();

    const add = async (seed: ChronicleSeed) =>
      `desk-${await h.addChronicle('alice', seed)}`;
    const draw = (
      args: Record<string, unknown>,
      door?: 'web',
    ): Promise<ToolResult> =>
      h.callTool(h.context('alice', door && { door }), 'render_graph', args);
    const image = (result: ToolResult) =>
      result.content.find(({ type }) => type === 'image')?.data ?? '';

    beforeAll(async () => {
      folder = mkdtempSync(join(tmpdir(), 'mcp-render-'));
      await buildRender(folder);
      h = await startMcpHarness();
      host = h.module.get(RenderWorkerHost);
      host.findFolder = () => folder;
      id = await add(TYPICAL);
    });
    beforeEach(() => {
      // Le débit par compte ne doit pas gêner les autres essais.
      clock += 120_000;
      now.mockImplementation(() => clock);
    });
    afterAll(async () => {
      now.mockRestore();
      await h?.stop();
      rmSync(folder, { recursive: true, force: true });
    });

    const failure = async (result: Promise<ToolResult>) => {
      const { isError, structuredContent } = await result;
      expect(isError).toBe(true);
      return structuredContent.error;
    };
    const quiet = async <T>(run: () => Promise<T>): Promise<T> => {
      const log = jest.spyOn(console, 'error').mockImplementation();
      try {
        return await run();
      } finally {
        log.mockRestore();
      }
    };

    it('returns an image and describes what it shows', async () => {
      const result = await draw({ id });
      expect(result.isError).toBeFalsy();
      const size = pngSize(image(result));
      const { structuredContent } = result;
      expect(structuredContent).toMatchObject({
        id,
        name: 'Poste 3',
        mode: 'calendar',
        timeZone: 'Europe/Paris',
        period: {
          from: '2026-12-14 09:00:00',
          to: '2026-12-14 11:00:00',
          wholeSession: true,
        },
        readings: { shown: 7, inSession: 7 },
        categories: ['Posture', 'Alarme', 'Événements'],
        annotations: { count: 2, shown: true },
        legend: true,
        image: size,
      });
      expect(structuredContent).not.toHaveProperty('svg');
      // Zone de 1200 px, moins les marges, plus la légende.
      expect(size.width).toBeGreaterThan(1200);
      expect(size.width).toBeLessThan(1500);
    });

    it('says how many annotations the user hid', async () => {
      const id = await h.addChronicle('alice', {
        ...TYPICAL,
        meta: {
          timeZone: 'Europe/Paris',
          annotations: {
            v: 1,
            items: [
              {
                id: 'a_1',
                kind: 'note',
                at: Date.parse('2026-12-14T08:30:00Z'),
                text: 'Masquée',
                hidden: true,
              },
            ],
          },
        },
      });
      const { structuredContent } = await draw({
        id: `desk-${id}`,
        format: 'svg',
      });
      expect(structuredContent.annotations).toEqual({
        count: 1,
        shown: true,
        hidden: 1,
      });
      expect(structuredContent.svg.content).not.toContain('Masquée');
    });

    const student = (args: Record<string, unknown>) =>
      h.callTool(
        h.context('alice', { access: 'student' }),
        'render_graph',
        args,
      );
    const MARK = /<text [^<>]*fill-opacity="0.14">ACCÈS ÉTUDIANT<\/text>/;

    it.each([true, false])(
      'marks every student graph, and no other (legend: %s)',
      async (legend) => {
        for (const extra of [
          {},
          { width: 400, height: 1200 },
          { width: 2400, height: 300 },
          { from: '2026-12-14 09:20', to: '2026-12-14 09:50' },
          { deliver: 'file' as const, format: 'both' },
        ]) {
          const args = { id, legend, format: 'svg', ...extra };
          clock += 120_000;
          const marked = await student(args);
          const plain = await draw(args);
          expect(marked.structuredContent).toMatchObject({
            studentAccess: true,
            studentAccessNote: expect.stringContaining('professional'),
          });
          expect(plain.structuredContent).not.toHaveProperty('studentAccess');
          if (!plain.structuredContent.svg.content) continue;
          const svg: string = marked.structuredContent.svg.content;
          expectWellFormed(svg);
          expect(svg).toMatch(MARK);
          expect(plain.structuredContent.svg.content).not.toContain('ACCÈS');
          // Sans la mention, le dessin professionnel à l'octet près.
          expect(svg.replace(MARK, '')).toBe(
            plain.structuredContent.svg.content,
          );
        }
      },
    );

    it('draws the mention into the PNG, over the plot', async () => {
      const marked = decodePng(image(await student({ id })));
      const plain = decodePng(image(await draw({ id })));
      expect([marked.width, marked.height]).toEqual([
        plain.width,
        plain.height,
      ]);
      const changed: Array<[number, number]> = [];
      for (let y = 0; y < plain.height; y++) {
        for (let x = 0; x < plain.width; x++) {
          const at = (y * plain.width + x) * 4;
          if (plain.data[at] !== marked.data[at]) changed.push([x, y]);
        }
      }
      expect(changed.length).toBeGreaterThan(1000);
      const xs = changed.map(([x]) => x);
      // La zone de dessin fait 1200 px : la légende, à droite, est intacte.
      expect(Math.max(...xs)).toBeLessThan(1216);
      expect(Math.min(...xs)).toBeLessThan(400);
      expect(Math.max(...xs)).toBeGreaterThan(800);
      // La demande de l'IA ne change rien au niveau du compte.
      const forced = await student({ id, studentAccess: false });
      expect(forced.isError).toBe(true);
      expect(image(forced)).toBe('');
    });

    it('keeps the mention on the plot when a few rows leave a blank above', async () => {
      const flat = await add(long(6));
      const [marked, plain] = [
        await student({ id: flat, format: 'svg' }),
        await draw({ id: flat, format: 'svg' }),
      ].map(({ structuredContent }) => structuredContent.svg.content as string);
      const [mark] = MARK.exec(marked) ?? [''];
      const [, cx, cy] = /rotate\(\S+ (\S+) (\S+)\)/.exec(mark) ?? [];
      const height = Number(/height="([\d.]+)"/.exec(plain)?.[1]);
      // Tracé : 1000 px de large environ, tout en bas de l'image.
      expect(Number(cx)).toBeGreaterThan(600);
      expect(Number(cx)).toBeLessThan(700);
      expect(Number(cy)).toBeGreaterThan(height * 0.65);
      expect(Number(/font-size="([\d.]+)"/.exec(mark)?.[1])).toBeGreaterThan(
        30,
      );
    });

    it('draws in the requested area', async () => {
      const sizes = [];
      for (const [width, height] of [
        [600, 400],
        [2400, 1200],
      ]) {
        const result = await draw({ id, width, height, legend: false });
        sizes.push(pngSize(image(result)));
        expect(sizes[sizes.length - 1].width).toBeLessThanOrEqual(width);
        expect(sizes[sizes.length - 1].width).toBeGreaterThan(width * 0.8);
      }
    });

    it('returns well-formed SVG with the names of the chronicle', async () => {
      const result = await draw({ id, format: 'both' });
      const { svg, legend } = result.structuredContent;
      expect(legend).toBe(true);
      expect(svg.mimeType).toBe('image/svg+xml');
      expectWellFormed(svg.content);
      for (const name of [
        'Penché',
        'Alarme éteinte',
        'Appel',
        'Regarder ici',
      ]) {
        expect(svg.content).toContain(name);
      }
      expect(image(result)).not.toBe('');

      const alone = await draw({ id, format: 'svg', legend: false });
      expect(image(alone)).toBe('');
      expect(alone.structuredContent.svg.bytes).toBeLessThan(svg.bytes);
    });

    it('follows the period, and refuses one outside the session', async () => {
      const result = await draw({
        id,
        from: '2026-12-14 09:20',
        to: '2026-12-14 09:50',
        format: 'svg',
      });
      expect(result.structuredContent).toMatchObject({
        period: {
          from: '2026-12-14 09:20:00',
          to: '2026-12-14 09:50:00',
          wholeSession: false,
        },
        session: { from: '2026-12-14 09:00:00', to: '2026-12-14 11:00:00' },
        readings: { shown: 2, inSession: 7 },
      });
      expect(result.structuredContent).not.toHaveProperty('periodNote');
      expect(
        await failure(draw({ id, from: '2026-12-15', to: '2026-12-16' })),
      ).toMatchObject({ code: 'PERIOD_OUTSIDE_SESSION' });
      expect(
        await failure(
          draw({ id, from: '2026-12-14 10:00', to: '2026-12-14 09:30' }),
        ),
      ).toMatchObject({ code: 'INVALID_PERIOD' });
    });

    it('honours the display saved by the user', async () => {
      const saved = await add({
        ...TYPICAL,
        items: [
          category('Posture', 'continuous', ['Debout', 'Assis'], {
            graphPreferences: { color: '#12ab34' },
          }),
          category('Secrète', 'continuous', ['Alarme active'], {
            graphPreferences: { visible: false },
          }),
        ],
        meta: {
          ...TYPICAL.meta,
          graphTimeRange: {
            start: '2026-12-14T08:20:00Z',
            end: '2026-12-14T08:50:00Z',
          },
          annotations: {
            ...(TYPICAL.meta?.annotations as object),
            visible: false,
          },
        },
      });
      const { structuredContent } = await draw({ id: saved, format: 'svg' });
      expect(structuredContent).toMatchObject({
        period: { from: '2026-12-14 09:20:00', to: '2026-12-14 09:50:00' },
        periodNote: expect.stringContaining('zoom'),
        categories: ['Posture'],
        hiddenCategories: ['Secrète'],
        annotations: { shown: false },
      });
      const { content } = structuredContent.svg;
      expect(content.toLowerCase()).toContain('#12ab34');
      expect(content).not.toContain('Secrète');
      expect(content).not.toContain('Regarder ici');
    });

    it('draws the saved friezes, and a zone from its first to its last row', async () => {
      const frieze = (friezeHeight?: number) =>
        add({
          ...TYPICAL,
          items: [
            category('Posture', 'continuous', ['Debout', 'Assis', 'Penché'], {
              graphPreferences: { displayMode: 'frieze' },
            }),
          ],
          meta: {
            timeZone: 'Europe/Paris',
            ...(friezeHeight && {
              graphFriezeHeight: friezeHeight,
              graphFriezeLabels: 'inside',
            }),
          },
        });
      const names = async (id: string) =>
        (
          await draw({ id, format: 'svg', legend: false })
        ).structuredContent.svg.content.match(/>Assis</g)?.length ?? 0;
      expect(await names(await frieze())).toBe(0);
      const low = await frieze(12);
      const high = await frieze(80);
      expect(await names(high)).toBeGreaterThan(0);
      const [short, tall] = [
        await draw({ id: low, format: 'svg' }),
        await draw({ id: high, format: 'svg' }),
      ].map(({ structuredContent }) => structuredContent.svg.content);
      expect(short).not.toBe(tall);

      // La zone couvre deux catégories : plus haute que sur une seule.
      const zone = (rows: object[]) =>
        add({
          ...TYPICAL,
          meta: {
            timeZone: 'Europe/Paris',
            annotations: {
              v: 1,
              visible: true,
              items: [
                {
                  id: 'a_1',
                  kind: 'zone',
                  at: Date.parse('2026-12-14T08:10:00Z'),
                  to: Date.parse('2026-12-14T08:40:00Z'),
                  row: rows[0],
                  rows,
                  text: 'Tri',
                },
              ],
            },
          },
        });
      const svg = async (rows: object[]) =>
        (await draw({ id: await zone(rows), format: 'svg' })).structuredContent
          .svg.content as string;
      const one = await svg([{ category: 'Posture' }]);
      const two = await svg([
        { category: 'Posture' },
        { category: 'Événements' },
      ]);
      expect(two).toContain('Tri');
      expect(two).not.toBe(one);
    });

    it('keeps hostile names as text', async () => {
      const names = [
        '</svg><script>alert(1)</script>',
        '"/><image href="http://127.0.0.1/x"/>',
        '&lt;!ENTITY x SYSTEM "file:///etc/passwd">]]>',
        'url(#clip-1)',
        '😀 日本語 \u202e\u0007 \ud800',
      ];
      const hostile = await add({
        ...TYPICAL,
        name: names[0],
        items: [category(names[1], 'continuous', names)],
        readings: names.map((name, index) => ({
          name,
          dateTime: `2026-12-14T08:0${index}:00Z`,
        })),
        meta: {
          timeZone: 'Europe/Paris',
          annotations: {
            v: 1,
            visible: true,
            items: [
              {
                id: 'a_1',
                kind: 'note',
                at: Date.parse('2026-12-14T08:01:00Z'),
                text: names[0],
              },
            ],
          },
        },
      });
      const result = await draw({ id: hostile, format: 'both' });
      expect(result.isError).toBeFalsy();
      const { content } = result.structuredContent.svg;
      expectWellFormed(content);
      expect(content).not.toMatch(/<(script|image|a|foreignObject|style)\b/i);
      expect(content).toContain('&lt;script&gt;');
      pngSize(image(result));
    });

    it('survives very long names', async () => {
      const huge = 'Très long nom '.repeat(400);
      const seed = await add({
        ...TYPICAL,
        items: [category(huge, 'continuous', [huge, 'Assis'])],
        readings: [huge, 'Assis', huge].map((name, index) => ({
          name,
          dateTime: `2026-12-14T08:0${index}:00Z`,
        })),
      });
      const result = await draw({ id: seed });
      expect(result.isError).toBeFalsy();
      const { width, height } = pngSize(image(result));
      expect(width * height).toBeLessThan(
        RENDER_LIMITS.desktop.maxPixels * 1.01,
      );
      expect(JSON.stringify(result.structuredContent).length).toBeLessThan(
        2000,
      );
    });

    it('gives a file when the SVG is too large, or when asked', async () => {
      const big = await add({ ...long(3000), name: 'Équipe 3' });
      const exports = mkdtempSync(join(tmpdir(), 'mcp-exports-'));
      process.env.ACTOGRAPH_MCP_EXPORT_DIR = exports;
      try {
        const { svg } = (await draw({ id: big, format: 'svg' }))
          .structuredContent;
        expect(svg).toMatchObject({
          delivery: 'file',
          fileName: expect.stringMatching(/^Équipe 3_[\d_-]+_graph\.svg$/),
          instruction: expect.any(String),
        });
        expectWellFormed(readFileSync(svg.path, 'utf8'));

        const kept = await draw({ id, deliver: 'file' });
        const { png } = kept.structuredContent;
        expect(png).toMatchObject({ delivery: 'file', mimeType: 'image/png' });
        expect(readFileSync(png.path).toString('base64')).toBe(image(kept));
        expect(kept.structuredContent).not.toHaveProperty('svg');
      } finally {
        delete process.env.ACTOGRAPH_MCP_EXPORT_DIR;
        rmSync(exports, { recursive: true, force: true });
      }
    });

    it('says that no file can be saved, rather than that the graph is too large', async () => {
      const kept = await draw({ id, deliver: 'file' });
      expect(kept.structuredContent.png).toEqual({
        delivery: 'none',
        reason: expect.stringContaining('could not save a file'),
      });
      expect(kept.structuredContent.png.reason).not.toContain('too large');
      pngSize(image(kept));
      expect(
        await failure(draw({ id, format: 'svg', deliver: 'file' })),
      ).toMatchObject({ code: 'FILE_UNAVAILABLE' });
    });

    it('explains when no file can be given, and keeps the image', async () => {
      const big = await add(long(3000));
      const both = await draw({ id: big, format: 'both' });
      expect(both.structuredContent.svg).toMatchObject({
        delivery: 'none',
        reason: expect.stringContaining('shorter period'),
      });
      const png = image(both);
      pngSize(png);
      expect(Buffer.from(png, 'base64').length).toBeLessThan(MAX_PNG_BYTES);
      expect(await failure(draw({ id: big, format: 'svg' }))).toMatchObject({
        code: 'TOO_LARGE',
      });
      // Le conseil donné doit marcher.
      const short = await draw({
        id: big,
        format: 'svg',
        from: '2026-12-14 09:00',
        to: '2026-12-14 09:05',
      });
      expect(short.isError).toBeFalsy();
    });

    it('refuses what the caps forbid', async () => {
      expect(
        await failure(
          h.callTool(h.context('alice', { door: 'web' }), 'render_graph', {
            id: id.replace('desk', 'web'),
            width: 1601,
          }),
        ),
      ).toMatchObject({
        code: 'LIMIT_REACHED',
        message: expect.stringContaining('1600'),
      });
      expect((await draw({ id, width: 2401 })).isError).toBe(true);

      const { web } = RENDER_LIMITS;
      const saved = web.maxReadings;
      web.maxReadings = 12;
      try {
        expect(
          await failure(
            h.callTool(h.context('alice', { door: 'web' }), 'render_graph', {
              id: id.replace('desk', 'web'),
            }),
          ),
        ).toMatchObject({ code: 'LIMIT_REACHED' });
      } finally {
        web.maxReadings = saved;
      }
      const empty = await add({ name: 'Vide' });
      expect(await failure(draw({ id: empty }))).toMatchObject({
        code: 'NOTHING_TO_DRAW',
      });
    });

    it('draws one graph at a time, with a short queue and a rate', async () => {
      const render = jest.spyOn(host, 'render');
      let running = 0;
      let most = 0;
      const gate = heldRender();
      render.mockImplementation(async () => {
        most = Math.max(most, ++running);
        await gate.wait();
        running--;
        return { svg: '<svg/>', width: 1, height: 1, period: null };
      });
      try {
        const calls = [1, 2, 3].map(() => draw({ id }));
        await firstRefusal(calls);
        gate.release();
        const results = await Promise.all(calls);
        expect(most).toBe(1);
        const errors = results.filter(({ isError }) => isError);
        expect(errors).toHaveLength(1);
        expect(errors[0].structuredContent.error.code).toBe('RENDER_BUSY');

        const limit = RENDER_LIMITS.desktop.rendersPerMinute;
        clock += 120_000;
        for (let index = 0; index < limit; index++) {
          expect((await draw({ id })).isError).toBeFalsy();
        }
        expect(await failure(draw({ id }))).toMatchObject({
          code: 'RENDER_RATE_LIMITED',
          message: expect.stringContaining('60 seconds'),
        });
        clock += 60_000;
        expect((await draw({ id })).isError).toBeFalsy();
      } finally {
        render.mockRestore();
      }
    });

    it('leaves room for the other accounts on the website', async () => {
      const render = jest.spyOn(host, 'render');
      const gate = heldRender();
      render.mockImplementation(async () => {
        await gate.wait();
        return { svg: '<svg/>', width: 1, height: 1, period: null };
      });
      try {
        const theirs = await h.addChronicle('bob', TYPICAL);
        const door = 'web' as const;
        const webId = id.replace('desk', 'web');
        const mine = [draw({ id: webId }, door), draw({ id: webId }, door)];
        const others = h.callTool(h.context('bob', { door }), 'render_graph', {
          id: `web-${theirs}`,
        });
        await firstRefusal(mine);
        gate.release();
        const [first, second, other] = await Promise.all([...mine, others]);
        expect([first.isError, second.isError].filter(Boolean)).toHaveLength(1);
        expect(other.isError).toBeFalsy();
        // La place se libère à la fin du rendu.
        expect((await draw({ id: webId }, door)).isError).toBeFalsy();
      } finally {
        render.mockRestore();
      }
    });

    it('ships the licences of what it contains', () => {
      const notice = readFileSync(join(folder, 'NOTICE.txt'), 'utf8');
      for (const text of [
        'Mozilla Public License 2.0',
        'pixi.js 8.',
        'Mathew Groves',
        'opentype.js 2.',
        'Frederik De Bleser',
      ]) {
        expect(notice).toContain(text);
      }
      expect(
        notice.match(/Permission is hereby granted/gi)?.length,
      ).toBeGreaterThan(1);
    });

    it('stops a render that takes too long or too much memory', async () => {
      const { desktop } = RENDER_LIMITS;
      const saved: RenderLimits = { ...desktop };
      const hungry = mkdtempSync(join(tmpdir(), 'mcp-render-'));
      writeFileSync(
        join(hungry, 'render-worker.js'),
        'const all = []; for (;;) all.push({ x: [1, 2, 3] });',
      );
      try {
        await quiet(async () => {
          desktop.timeoutMs = 1;
          expect(await failure(draw({ id }))).toMatchObject({
            code: 'RENDER_TOO_HEAVY',
          });
          Object.assign(desktop, saved, { maxHeapMb: 30, maxGrowthMb: 200 });
          host.findFolder = () => hungry;
          expect(await failure(draw({ id }))).toMatchObject({
            code: 'RENDER_TOO_HEAVY',
          });
        });
      } finally {
        Object.assign(desktop, saved);
        host.findFolder = () => folder;
        rmSync(hungry, { recursive: true, force: true });
      }
      expect((await draw({ id })).isError).toBeFalsy();
    });

    it('fails alone when its files are missing or broken', async () => {
      const broken = mkdtempSync(join(tmpdir(), 'mcp-render-'));
      try {
        await quiet(async () => {
          host.findFolder = () => null;
          expect(await failure(draw({ id }))).toMatchObject({
            code: 'RENDER_UNAVAILABLE',
          });
          host.findFolder = () => broken;
          for (const source of ['throw new Error("x")', 'syntax error', '']) {
            writeFileSync(join(broken, 'render-worker.js'), source);
            expect(await failure(draw({ id }))).toMatchObject({
              code: 'RENDER_UNAVAILABLE',
            });
          }
        });
        expect(
          (await h.callTool(h.context('alice'), 'list_chronicles')).isError,
        ).toBeFalsy();
      } finally {
        host.findFolder = () => folder;
        rmSync(broken, { recursive: true, force: true });
      }
    });

    it('never loads the engine in the API itself', async () => {
      expect((await draw({ id })).isError).toBeFalsy();
      expect(
        Object.keys(require.cache).filter((path) =>
          /pixi|opentype|resvg|render-worker|packages[\\/]graph/.test(path),
        ),
      ).toEqual([]);
      expect(existsSync(join(folder, 'render-worker.js'))).toBe(true);
    });

    it('draws elapsed times in chronometer mode', async () => {
      const chrono = await add({
        name: 'Chrono',
        mode: 'chronometer' as any,
        items: [category('Posture', 'continuous', ['Debout', 'Assis'])],
        readings: [
          { type: ReadingTypeEnum.START, dateTime: '1989-02-09T08:00:00Z' },
          { name: 'Debout', dateTime: '1989-02-09T08:00:05Z' },
          { name: 'Assis', dateTime: '1989-02-09T08:10:00Z' },
          { type: ReadingTypeEnum.STOP, dateTime: '1989-02-09T08:20:00Z' },
        ],
      });
      const { structuredContent } = await draw({ id: chrono });
      expect(structuredContent.mode).toBe('chronometer');
      expect(structuredContent.period.wholeSession).toBe(true);
    });
  },
);
