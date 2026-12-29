import { chronicleContentHash } from '../../domain/read/chronicle-view';
import { ERAS, McpHarness, startMcpHarness } from '../../test/mcp-harness';
import {
  caller,
  category,
  CHRONOMETER,
  HOSTILE,
  HOSTILE_SEED,
  LARGE,
  LARGE_COUNT,
  TYPICAL,
} from './fixtures';

// Les grandes chroniques d'essai dépassent 5 s sur une machine chargée.
jest.setTimeout(30_000);

describe('get_chronicle', () => {
  let h: McpHarness;
  let get: ReturnType<typeof caller>;
  beforeAll(async () => {
    h = await startMcpHarness();
    get = caller(h, 'get_chronicle');
  });
  afterAll(() => h?.stop());
  const add = async (seed: Parameters<McpHarness['addChronicle']>[1]) =>
    `desk-${await h.addChronicle('alice', seed)}`;

  it.each(ERAS)('describes a typical chronicle (%s)', async (era) => {
    const id = await add(TYPICAL);
    const { structuredContent, isError } = await h.callTool(
      h.context('alice'),
      'get_chronicle',
      { id },
      { era },
    );
    expect(isError).toBeFalsy();
    expect(structuredContent).toMatchObject({
      id,
      name: 'Poste 3',
      description: 'Matin',
      type: 'direct',
      mode: 'calendar',
      timeZone: 'Europe/Paris',
      timeZoneSource: 'stored',
      recording: { state: 'finished' },
      session: {
        start: {
          local: '2026-12-14 09:00:00',
          instant: '2026-12-14T08:00:00.000Z',
        },
        end: { local: '2026-12-14 11:00:00' },
        startMarked: true,
        endMarked: true,
        sessionCount: 1,
        duration: '02:00:00',
      },
      readings: {
        dataReadings: 9,
        markers: 4,
        comments: 1,
        last: { local: '2026-12-14 11:30:00' },
        excludedFromAnalysis: { count: 1, reasons: { after_end: 1 } },
      },
      annotations: {
        total: 2,
        items: [
          {
            id: 'a_2',
            kind: 'zone',
            to: { local: '2026-12-14 09:20:00' },
            shape: 'band',
            color: 'yellow',
          },
          { id: 'a_1', category: 'Posture', observable: 'Debout' },
        ],
      },
      contentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      now: { instant: expect.stringMatching(/Z$/), local: expect.any(String) },
    });
    const [posture, , events] = structuredContent.protocol.categories;
    expect(posture).toMatchObject({
      id: 'cat-Posture',
      kind: 'state',
      order: 0,
      color: '#ff0000',
      observables: [
        { id: 'obs-Debout', order: 0, color: '#ff0000', readingCount: 1 },
        { name: 'Assis', readingCount: 2 },
        { name: 'Penché', readingCount: 1 },
      ],
    });
    expect(events).toMatchObject({
      kind: 'event',
      observables: [{ name: 'Appel', readingCount: 2 }],
    });
    expect(structuredContent.readings).not.toHaveProperty('unknownObservables');
  });

  it('lists the groups of categories in the order of the graph', async () => {
    const none = await get({ id: await add(TYPICAL) });
    expect(none.protocol).not.toHaveProperty('groups');
    const grouped = (name: string, group?: string) =>
      category(name, 'continuous', [`${name} 1`], {
        ...(group && { meta: { group } }),
      });
    const { protocol } = await get({
      id: await add({
        ...TYPICAL,
        readings: [],
        meta: {
          categoryGroups: [
            { name: 'Vide', showTitle: true },
            { name: 'B', showTitle: false },
            { name: 'A' },
          ],
        },
        items: [
          grouped('Un', 'A'),
          grouped('Deux', 'B'),
          grouped('Trois'),
          grouped('Quatre', 'A'),
          grouped('Cinq', 'C'),
        ],
      }),
    });
    expect(protocol.groups).toEqual([
      { name: 'B', showTitle: false, categories: ['Deux'] },
      { name: 'A', showTitle: true, categories: ['Un', 'Quatre'] },
      { name: 'C', showTitle: true, categories: ['Cinq'] },
    ]);
    expect(protocol.categories.map(({ group }: any) => group)).toEqual([
      'A',
      'B',
      undefined,
      'A',
      'C',
    ]);
  });

  it('gives the drawing settings that setDisplay writes', async () => {
    const plain = await get({ id: await add(TYPICAL) });
    expect(plain).not.toHaveProperty('graph');
    expect(plain.protocol.categories[0]).not.toHaveProperty('strokeWidth');
    const drawn = (name: string, graphPreferences: object) =>
      category(name, 'continuous', [`${name} 1`], { graphPreferences });
    const post = drawn('Poste', {
      strokeWidth: 3,
      backgroundPattern: 'horizontal',
      showLabel: false,
      supportCategoryId: 'cat-Tri',
    });
    Object.assign(post.children[0], {
      graphPreferences: { strokeWidth: 6, showLabel: true },
    });
    const seed = {
      ...TYPICAL,
      readings: [],
      meta: { graphFriezeHeight: 500, graphFriezeLabels: 'x' },
      items: [
        post,
        drawn('Tri', {}),
        drawn('Scan', {
          displayMode: 'background',
          supportCategoryId: 'cat-Tri',
        }),
        drawn('Pause', { displayMode: 'background', supportGroupName: 'G' }),
      ],
    };
    const { protocol, graph } = await get({ id: await add(seed) });
    // Une valeur impossible est rendue comme le graphe la dessine.
    expect(graph).toEqual({ friezeHeight: 80 });
    const [first, , behind, group] = protocol.categories;
    expect(first).toMatchObject({
      strokeWidth: 3,
      backgroundPattern: 'horizontal',
      showLabel: false,
      observables: [{ strokeWidth: 6, showLabel: true }],
    });
    expect(first).not.toHaveProperty('targetCategory');
    expect(first.observables[0]).not.toHaveProperty('backgroundPattern');
    expect(behind).toMatchObject({ targetCategory: 'Tri' });
    expect(group).toMatchObject({ targetGroup: 'G' });
  });

  it('says where an unstored time zone comes from', async () => {
    const number = await h.addChronicle('alice', { name: 'Sans fuseau' });
    expect(await get({ id: `desk-${number}` })).toMatchObject({
      timeZoneSource: 'computer',
      timeZoneNote: expect.any(String),
      session: null,
      recording: { state: 'not_started' },
      readings: {
        dataReadings: 0,
        markers: 0,
        first: null,
        excludedFromAnalysis: { count: 0 },
      },
      annotations: { total: 0, items: [] },
    });
    expect(await get({ id: `web-${number}` }, 'web')).toMatchObject({
      timeZone: 'UTC',
      timeZoneSource: 'utc',
    });
  });

  it('gives elapsed times in chronometer mode, never a 1989 date', async () => {
    const result = await get({ id: await add(CHRONOMETER) });
    expect(result).toMatchObject({
      type: 'chronometer',
      mode: 'chronometer',
      session: {
        start: { elapsed: '00:00:00', elapsedMs: 0 },
        end: { elapsed: '01:01:30.250', elapsedMs: 3_690_250 },
      },
    });
    expect(result).not.toHaveProperty('timeZone');
    expect(JSON.stringify(result)).not.toContain('1989');
  });

  it('tells a live recording from a manual chronicle without end', async () => {
    const readings = TYPICAL.readings?.slice(0, 7);
    expect(
      (await get({ id: await add({ ...TYPICAL, readings }) })).recording,
    ).toMatchObject({ state: 'paused' });
    const meta = { entryMode: 'manual', timeZone: 'Europe/Paris' };
    const manual = await get({ id: await add({ ...TYPICAL, readings, meta }) });
    expect(manual).toMatchObject({
      type: 'manual',
      recording: { state: 'end_missing' },
      session: { endMarked: false },
    });
  });

  it('reports names missing from the protocol, without the comments', async () => {
    const id = await add({
      ...TYPICAL,
      items: [category('Posture', 'continuous', ['Debout', 'Assis'])],
    });
    expect((await get({ id })).readings.unknownObservables).toMatchObject({
      count: 5,
      names: expect.arrayContaining([{ name: 'Appel', count: 2 }]),
    });
  });

  it('never gives the path of the video nor the original readings', async () => {
    const id = await h.addChronicle('alice', {
      ...CHRONOMETER,
      meta: { originalReadings: { v: 1, readings: 'ORIGINAL' } },
    });
    await h.db.query(
      `UPDATE observations SET "videoPath" = '/home/alice/film.mp4' WHERE id = ${id}`,
    );
    const result = await get({ id: `desk-${id}` });
    expect(result).toMatchObject({
      type: 'video',
      hasVideo: true,
      hasOriginalReadings: true,
    });
    expect(JSON.stringify(result)).not.toMatch(/film|ORIGINAL/);
  });

  it('stays under the size limit', async () => {
    expect((await get({ id: await add(LARGE) })).readings).toMatchObject({
      dataReadings: LARGE_COUNT - 2,
      markers: 2,
    });
    const items = Array.from({ length: 400 }, (_, index) => ({
      id: `a_${index}`,
      kind: 'note',
      at: index,
      text: 'é'.repeat(400),
    }));
    const annotated = await get({
      id: await add({
        ...TYPICAL,
        meta: { ...TYPICAL.meta, annotations: { v: 1, items } },
      }),
    });
    expect(annotated.annotations.total).toBe(400);
    expect(annotated.annotations.items.length).toBeGreaterThan(20);
    expect(annotated.annotations.items.length).toBeLessThan(400);
    expect(annotated.annotations.note).toBeDefined();

    // La synthèse compte dans la taille : moins d'annotations tiennent.
    const summed = await get({
      id: await add({
        ...TYPICAL,
        meta: {
          ...TYPICAL.meta,
          annotations: { v: 1, items, summary: 'é'.repeat(5_000) },
        },
      }),
    });
    expect(summed.annotations.summary).toHaveLength(5_000);
    expect(summed.annotations.items.length).toBeLessThan(
      annotated.annotations.items.length,
    );

    const names = Array.from({ length: 300 }, (_, index) => `Obs ${index}`);
    const wide = category('Large', 'continuous', names);
    wide.children.forEach((child) =>
      Object.assign(child, { description: 'd'.repeat(300) }),
    );
    const { protocol } = await get({
      id: await add({ name: 'Large', items: [wide] }),
    });
    expect(protocol.descriptionsOmitted).toBe(true);
    expect(protocol.categories[0].observables).toHaveLength(300);

    const huge = category('Énorme', 'continuous', names.concat(names, names));
    const refused = await get({
      id: await add({ name: 'Énorme', items: [huge] }),
    });
    expect(refused.error.code).toBe('TOO_LARGE');
  });

  it('survives a damaged protocol', async () => {
    const id = await h.addChronicle('alice', TYPICAL);
    await h.db.query(
      `UPDATE protocols SET items = '{oops' WHERE "observationId" = ${id}`,
    );
    expect(await get({ id: `desk-${id}` })).toMatchObject({
      protocol: { unreadable: true },
      readings: { dataReadings: 9, markers: 4 },
    });
  });

  it('returns hostile text as plain data', async () => {
    const result = await get({ id: await add(HOSTILE_SEED) });
    expect(result.name).toBe(HOSTILE);
    expect(result.description).toBe(HOSTILE);
    expect(result.protocol.categories[0]).toMatchObject({
      name: HOSTILE,
      description: HOSTILE,
    });
  });

  it('changes contentHash with the content only', async () => {
    const chronicle = {
      name: 'x',
      description: null,
      mode: 'calendar',
      meta: { timeZone: 'Europe/Paris' },
      protocol: null,
      readings: [],
    };
    const hash = (changes: object) =>
      chronicleContentHash({ ...chronicle, ...changes } as any);
    expect(
      hash({ meta: { timeZone: 'Europe/Paris', graphAxisUnit: 'day' } }),
    ).toBe(hash({}));
    expect(hash({ name: 'y' })).not.toBe(hash({}));
  });

  it('refuses the other door, a bad id and a deleted chronicle', async () => {
    const id = await h.addChronicle('alice', { name: 'Supprimée' });
    expect((await get({ id: `web-${id}` })).error.code).toBe('WRONG_DOOR');
    expect((await get({ id: String(id) })).error.code).toBe('INVALID_ID');
    await h.db.query(
      `UPDATE observations SET "deletedAt" = CURRENT_TIMESTAMP WHERE id = ${id}`,
    );
    expect((await get({ id: `desk-${id}` })).error.code).toBe('NOT_FOUND');
  });
});
