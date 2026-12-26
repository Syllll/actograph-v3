import {
  ConditionOperatorEnum,
  isStateEndObservable,
  ObservableStateEnum,
  ReadingTypeEnum,
} from '@actograph/core';
import { Observation } from '../../../core/observations/entities/observation.entity';
import { StatisticsService } from '../../../core/observations/services/statistics.service';
import { ERAS, McpHarness, startMcpHarness } from '../../test/mcp-harness';
import {
  caller,
  category,
  CHRONOMETER,
  CLOCK_CHANGE,
  HOSTILE,
  HOSTILE_SEED,
  LARGE,
  TYPICAL,
} from './fixtures';

const MINUTE = 60_000;

// Les grandes chroniques d'essai dépassent 5 s sur une machine chargée.
jest.setTimeout(30_000);

describe('get_statistics', () => {
  let h: McpHarness;
  let get: ReturnType<typeof caller>;
  let service: StatisticsService;
  const add = (seed: Parameters<McpHarness['addChronicle']>[1]) =>
    h.addChronicle('alice', seed);
  /** Lignes en objets, avec les noms de colonnes de la réponse. */
  const table = ({ columns, rows }: any): any[] =>
    rows.map((row: unknown[]) =>
      Object.fromEntries(row.map((value, index) => [columns[index], value])),
    );

  beforeAll(async () => {
    h = await startMcpHarness();
    get = caller(h, 'get_statistics');
    // Le vrai service de l'application, sur la même base.
    const repository = {
      findOneFromId: (id: number, options: object) =>
        h.db.getRepository(Observation).findOne({ where: { id }, ...options }),
    };
    service = new StatisticsService(repository as any, undefined as any);
  });
  afterAll(() => h?.stop());

  it.each([
    { kind: 'general' },
    { kind: 'category', from: '2026-12-14 09:20', to: '2026-12-14 09:50' },
    {
      kind: 'conditional',
      target: 'Posture',
      conditions: [{ observable: 'Alarme active' }],
    },
  ])('adds the student notice, and only for a student (%j)', async (kind) => {
    const ids = [`desk-${await add(TYPICAL)}`, `desk-${await add(TYPICAL)}`];
    const args = { ids, ...kind };
    const read = async (access: 'student' | 'professional') =>
      (await h.callTool(h.context('alice', { access }), 'get_statistics', args))
        .structuredContent;
    const professional = await read('professional');
    const student = await read('student');
    expect(professional.rows.length).toBeGreaterThan(0);
    expect(professional).not.toHaveProperty('studentAccess');
    expect(professional).not.toHaveProperty('notice');
    expect(student).toEqual({
      ...professional,
      studentAccess: true,
      notice:
        'Statistics produced with student access. A professional licence removes this notice.',
      noticeInstruction: expect.stringContaining('pass "notice" on'),
    });
  });

  it.each(ERAS)('computes the time per observable (%s)', async (era) => {
    const id = `desk-${await add(TYPICAL)}`;
    const { structuredContent } = await h.callTool(
      h.context('alice'),
      'get_statistics',
      { ids: [id], kind: 'category', categories: ['posture', 'EVENEMENTS'] },
      { era },
    );
    expect(table(structuredContent)).toEqual([
      {
        chronicle: id,
        category: 'Posture',
        observable: 'Debout',
        kind: 'state',
        durationMs: 30 * MINUTE,
        duration: '00:30:00',
        percent: 25,
        count: 1,
      },
      expect.objectContaining({ observable: 'Assis', percent: 50, count: 1 }),
      expect.objectContaining({ observable: 'Penché', percent: 25 }),
      expect.objectContaining({
        observable: 'Appel',
        kind: 'event',
        durationMs: null,
        percent: null,
        count: 2,
      }),
    ]);
    expect(structuredContent.chronicles[0]).toMatchObject({
      id,
      observationDuration: '02:00:00',
      pauses: 'counted',
      provisional: false,
      excludedOutsideSession: 1,
    });
    expect(structuredContent.warnings.join()).toContain('outside the session');
    expect(structuredContent).not.toHaveProperty('totals');
  });

  const withEnd = category('Lieu', 'continuous', ['Atelier', 'Fin · Lieu'], {
    meta: { explicitEnd: true, group: 'Contexte' },
  });
  Object.assign(withEnd.children[1], { meta: { role: 'stateEnd' } });
  const parity = {
    typical: TYPICAL,
    chronometer: CHRONOMETER,
    night: CLOCK_CHANGE,
    large: LARGE,
    'pauses excluded': {
      ...TYPICAL,
      meta: { ...TYPICAL.meta, pausesInStatistics: 'excluded' },
    },
    'no end': { ...TYPICAL, readings: TYPICAL.readings?.slice(0, 10) },
    'explicit end and groups': {
      ...TYPICAL,
      items: [...(TYPICAL.items ?? []), withEnd],
      readings: [
        ...(TYPICAL.readings ?? []),
        { name: 'Atelier', dateTime: '2026-12-14T08:05:00Z' },
        { name: 'Fin · Lieu', dateTime: '2026-12-14T08:25:00Z' },
      ],
    },
    'only a start': { ...TYPICAL, readings: TYPICAL.readings?.slice(0, 1) },
  };
  it.each(Object.entries(parity))(
    'gives the numbers of the application: %s',
    async (_name, seed) => {
      const number = await add(seed);
      const ids = [`desk-${number}`];
      const expected = await service.getGeneralStatistics(number);
      const general = await get({ ids, kind: 'general' });
      expect(general.chronicles[0]).toMatchObject({
        observationDurationMs: expected.observationDuration,
        pauseCount: expected.pauseCount,
        pauseDurationMs: expected.pauseDuration,
      });
      expect(
        table(general).map((row) => [
          row.category,
          row.durationMs ?? 0,
          row.observablesUsed,
        ]),
      ).toEqual(
        expected.categories.map((row) => [
          row.categoryName,
          row.totalDuration,
          row.activeObservablesCount,
        ]),
      );
      expect(
        general.chronicles[0].groups?.map((group: any) => group.durationMs),
      ).toEqual(expected.groups?.map((group) => group.coveredDuration));

      const rows = table(await get({ ids, kind: 'category' }));
      for (const item of seed.items as any[]) {
        const statistics = await service.getCategoryStatistics(number, item.id);
        expect(
          rows
            .filter((row) => row.category === item.name)
            .map((row) => [row.observable, row.durationMs ?? 0, row.count]),
        ).toEqual(
          statistics.observables.map((row) => [
            row.observableName,
            row.onDuration,
            row.onCount,
          ]),
        );
        expect(statistics.observables).toHaveLength(
          item.children.filter((child: any) => !isStateEndObservable(child))
            .length,
        );
      }
    },
  );

  it.each([
    [[['Alarme active', 'on']], 'and', undefined],
    [[['Alarme active', 'off']], 'and', undefined],
    [
      [
        ['Alarme active', 'on'],
        ['Alarme éteinte', 'on'],
      ],
      'or',
      undefined,
    ],
    [[['Alarme active', 'on']], 'and', ['09:50', '10:40']],
  ] as const)(
    'gives the conditional numbers of the application: %j %s %j',
    async (conditions, operator, period) => {
      for (const pauses of ['counted', 'excluded'] as const) {
        const number = await add(TYPICAL);
        const result = await get({
          ids: [`desk-${number}`],
          kind: 'conditional',
          target: 'Posture',
          conditions: conditions.map(([observable, state]) => ({
            observable,
            state,
          })),
          operator,
          pauses,
          ...(period && {
            from: `2026-12-14 ${period[0]}`,
            to: `2026-12-14 ${period[1]}`,
          }),
        });
        const expected = await service.getConditionalStatistics(
          number,
          {
            targetCategoryId: 'cat-Posture',
            groupOperator: ConditionOperatorEnum.AND,
            conditionGroups: [
              {
                operator: operator as ConditionOperatorEnum,
                observables: conditions.map(([observableName, state]) => ({
                  observableName,
                  state: state as ObservableStateEnum,
                })),
                ...(period && {
                  timeRange: {
                    startTime: new Date(`2026-12-14T${period[0]}:00+01:00`),
                    endTime: new Date(`2026-12-14T${period[1]}:00+01:00`),
                  },
                }),
              },
            ],
          },
          pauses === 'counted',
        );
        expect(expected.filteredDuration).toBeGreaterThan(0);
        expect(result.chronicles[0].matchingDurationMs).toBe(
          expected.filteredDuration,
        );
        expect(
          table(result).map((row) => [row.durationMs, row.count, row.percent]),
        ).toEqual(
          expected.targetCategory.observables.map((row) => [
            row.onDuration,
            row.onCount,
            Math.round(row.onPercentage * 100) / 100,
          ]),
        );
      }
    },
  );

  it('measures a group created through edit_protocol', async () => {
    const number = await add(TYPICAL);
    const alice = h.context('alice', { epoch: await h.enable('alice') });
    const { structuredContent } = await h.callTool(alice, 'edit_protocol', {
      chronicleId: `desk-${number}`,
      operations: [
        { op: 'setGroup', category: 'Posture', group: 'Corps' },
        { op: 'setGroup', category: 'Événements', group: 'Milieu' },
      ],
    });
    expect(structuredContent.status).toBe('done');
    const general = await get({ ids: [`desk-${number}`], kind: 'general' });
    const posture = table(general).find(
      ({ category }) => category === 'Posture',
    );
    const { groups } = general.chronicles[0];
    expect(groups).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          group: 'Corps',
          durationMs: posture?.durationMs,
        }),
        expect.objectContaining({ group: 'Milieu', durationMs: 0, count: 2 }),
      ]),
    );
  });

  it('counts nine real hours in the night of the clock change', async () => {
    const result = await get({
      ids: [`desk-${await add(CLOCK_CHANGE)}`],
      kind: 'category',
    });
    expect(result.chronicles[0].observationDuration).toBe('09:00:00');
    expect(table(result).map(({ duration }) => duration)).toEqual([
      '08:00:00',
      '01:00:00',
    ]);
  });

  it('measures a period, and the whole session as if there were none', async () => {
    const ids = [`desk-${await add(TYPICAL)}`];
    const kind = 'category';
    const part = await get({
      ids,
      kind,
      categories: ['Posture'],
      from: '2026-12-14 09:15',
      to: '2026-12-14 09:45',
    });
    expect(table(part).map((row) => [row.duration, row.percent])).toEqual([
      ['00:15:00', 50],
      ['00:15:00', 50],
      ['00:00:00', 0],
    ]);
    expect(part.chronicles[0]).toMatchObject({
      periodDuration: '00:30:00',
      period: { from: '2026-12-14 09:15:00', to: '2026-12-14 09:45:00' },
    });
    const whole = await get({ ids, kind, from: '2026-12-14' });
    expect(whole.rows).toEqual((await get({ ids, kind })).rows);
    expect((await get({ ids, kind, from: '2026-12-15' })).error).toMatchObject({
      code: 'PERIOD_OUTSIDE_SESSION',
      message: expect.stringContaining('2026-12-14 09:00:00'),
    });
    expect(
      (await get({ ids, kind, from: '2026-12-15', to: '2026-12-14' })).error
        .code,
    ).toBe('INVALID_PERIOD');
  });

  it('compares 12 chronicles in one call, with totals', async () => {
    const ids = [];
    for (let index = 0; index < 12; index++) {
      ids.push(`desk-${await add({ ...TYPICAL, name: `Jour ${index}` })}`);
    }
    const other = `desk-${await add({
      ...TYPICAL,
      name: 'Autre protocole',
      items: [category('POSTURE', 'continuous', ['debout'])],
    })}`;
    const result = await get({
      ids: [...ids, other],
      kind: 'general',
      categories: ['Posture', 'Alarme'],
    });
    expect(result.rows).toHaveLength(25);
    expect(result.missingCategories).toEqual([
      { id: other, category: 'Alarme', suggestions: [] },
    ]);
    expect(result.totals).toEqual([
      expect.objectContaining({
        category: 'Posture',
        chronicles: 13,
        durationMs: 12 * 120 * MINUTE,
        percent: 92.31,
        meanPercent: 92.31,
      }),
      expect.objectContaining({
        category: 'Alarme',
        chronicles: 12,
        duration: '24:00:00',
        percent: 100,
      }),
    ]);
    // « debout » n'est pas « Debout » pour ActoGraph : les relevés sont signalés.
    expect(result.chronicles[12].unknownObservableReadings).toBeGreaterThan(0);
  });

  it('keeps going when one chronicle cannot answer, and says which', async () => {
    const good = `desk-${await add(TYPICAL)}`;
    const other = `desk-${await add(CHRONOMETER)}`;
    const result = await get({
      ids: [good, other],
      kind: 'conditional',
      target: 'Posture',
      conditions: [{ observable: 'Alarme active' }],
    });
    expect(result.rows).toHaveLength(3);
    expect(result.skipped).toEqual([
      {
        id: other,
        code: 'UNKNOWN_NAME',
        message: expect.stringContaining('Alarme active'),
      },
    ]);
  });

  describe('refuses what would give a wrong number', () => {
    let id: string;
    beforeAll(async () => {
      id = `desk-${await add(TYPICAL)}`;
    });
    const base = { kind: 'conditional', target: 'Posture' };
    it.each([
      [
        'a misspelt condition',
        { ...base, conditions: [{ observable: 'Alarme activ', state: 'off' }] },
        'UNKNOWN_NAME',
        ['Alarme active'],
      ],
      [
        'an event as a condition',
        { ...base, conditions: [{ observable: 'Appel' }] },
        'EVENT_AS_CONDITION',
        undefined,
      ],
      [
        'a category as a condition',
        { ...base, conditions: [{ observable: 'alarme' }] },
        'CATEGORY_AS_CONDITION',
        ['Alarme active', 'Alarme éteinte'],
      ],
      [
        'a condition inside the target',
        { ...base, conditions: [{ observable: 'Assis' }] },
        'CONDITION_IN_TARGET',
        undefined,
      ],
      [
        'the same observable on and off',
        {
          ...base,
          conditions: [
            { observable: 'Alarme active' },
            { observable: 'alarme active', state: 'off' },
          ],
        },
        'CONTRADICTORY_CONDITIONS',
        undefined,
      ],
      [
        'a period alone',
        { ...base, from: '2026-12-14 09:30' },
        'MISSING_CONDITIONS',
        undefined,
      ],
      ['no condition', base, 'MISSING_CONDITIONS', undefined],
      [
        'no target',
        { kind: 'conditional', conditions: [{ observable: 'Assis' }] },
        'MISSING_TARGET',
        undefined,
      ],
      [
        'a misspelt category',
        { kind: 'category', categories: ['Posture', 'Alarmes'] },
        'UNKNOWN_NAME',
        ['Alarme'],
      ],
      [
        'conditions with another kind',
        { kind: 'category', conditions: [{ observable: 'Assis' }] },
        'INVALID_ARGUMENTS',
        undefined,
      ],
    ])('%s', async (_name, args, code, suggestions) => {
      const { error } = await get({ ids: [id], ...args });
      expect(error.code).toBe(code);
      if (suggestions) expect(error.details.suggestions).toEqual(suggestions);
    });

    it('two observables with the same name', async () => {
      const twice = `desk-${await add({
        ...TYPICAL,
        items: [
          category('Posture', 'continuous', ['Debout']),
          category('A', 'continuous', ['Autre']),
          category('B', 'continuous', ['Autre']),
        ],
      })}`;
      const { error } = await get({
        ids: [twice],
        ...base,
        conditions: [{ observable: 'Autre' }],
      });
      expect(error.code).toBe('AMBIGUOUS_NAME');
    });
  });

  it('measures one observable as the target', async () => {
    const result = await get({
      ids: [`desk-${await add(TYPICAL)}`],
      kind: 'conditional',
      target: 'penche',
      conditions: [{ observable: 'Alarme active' }],
    });
    expect(table(result)).toEqual([
      expect.objectContaining({ observable: 'Penché', duration: '00:30:00' }),
    ]);
  });

  it('warns about empty and provisional chronicles', async () => {
    const empty = `desk-${await add({ ...TYPICAL, readings: [] })}`;
    const open = `desk-${await add({
      ...TYPICAL,
      readings: TYPICAL.readings?.slice(0, 5),
    })}`;
    const result = await get({ ids: [empty, open], kind: 'general' });
    expect(result.warnings).toEqual([
      expect.stringContaining(`nothing to compute: ${empty}`),
      expect.stringContaining(`no end reading in ${open}`),
    ]);
    expect(result.rows.every(([id]: string[]) => id === open)).toBe(true);
  });

  it('refuses a table too large, with the way out', async () => {
    const names = Array.from({ length: 60 }, (_, index) => `Obs ${index}`);
    const seed = {
      ...TYPICAL,
      items: [category('Large', 'continuous', names)],
    };
    const ids = [];
    for (let index = 0; index < 20; index++) {
      ids.push(`desk-${await add(seed)}`);
    }
    const { error } = await get({ ids, kind: 'category' });
    expect(error).toMatchObject({
      code: 'TOO_LARGE',
      message: expect.stringContaining('general'),
    });
    expect((await get({ ids, kind: 'general' })).rows).toHaveLength(20);
  });

  it('returns hostile names as plain data', async () => {
    const result = await get({
      ids: [`desk-${await add(HOSTILE_SEED)}`],
      kind: 'category',
      categories: [HOSTILE],
    });
    expect(table(result)).toEqual([
      expect.objectContaining({ category: HOSTILE, percent: 100 }),
    ]);
  });

  it('fails as a whole on an id it must not compute', async () => {
    const mine = await add(TYPICAL);
    const bob = await h.addChronicle('bob', { ...TYPICAL, name: 'SECRET' });
    const gone = await add(TYPICAL);
    await h.db.query(
      `UPDATE observations SET "deletedAt" = CURRENT_TIMESTAMP WHERE id = ${gone}`,
    );
    for (const [id, code] of [
      [`desk-${bob}`, 'NOT_FOUND'],
      [`desk-${gone}`, 'NOT_FOUND'],
      [`web-${mine}`, 'WRONG_DOOR'],
    ]) {
      const result = await get({ ids: [`desk-${mine}`, id], kind: 'general' });
      expect(result.error.code).toBe(code);
      expect(JSON.stringify(result)).not.toContain('SECRET');
    }
  });

  it('leaves a reading at the very end of the period to the next one, and says so', async () => {
    const ids = [`desk-${await add(TYPICAL)}`];
    const categories = ['Événements'];
    // Appels à 9 h 10 et 10 h 40, séance de 9 h à 11 h.
    const count = async (args: object) => {
      const result = await get({ ids, kind: 'category', categories, ...args });
      return {
        calls: table(result)[0].count,
        atEnd: result.chronicles[0].readingsExactlyAtEnd,
        warned: result.warnings.join().includes('exactly at the end'),
      };
    };
    const day = '2026-12-14';
    expect(await count({ to: `${day} 10:40` })).toEqual({
      calls: 1,
      atEnd: 1,
      warned: true,
    });
    expect(await count({ to: `${day} 10:41` })).toEqual({
      calls: 2,
      atEnd: undefined,
      warned: false,
    });
    // Deux périodes qui se suivent ne le comptent qu'une fois.
    expect((await count({ from: `${day} 10:40` })).calls).toBe(1);

    const conditional = await get({
      ids,
      kind: 'conditional',
      target: 'Appel',
      conditions: [{ observable: 'Penché' }],
      to: `${day} 10:40`,
    });
    expect(conditional.chronicles[0].readingsExactlyAtEnd).toBe(1);
  });

  it('counts an event noted at the very end of the session', async () => {
    const id = `desk-${await add({
      ...TYPICAL,
      readings: [
        ...(TYPICAL.readings ?? []).slice(0, 11),
        { name: 'Appel', dateTime: '2026-12-14T10:00:00Z' },
        { type: ReadingTypeEnum.STOP, dateTime: '2026-12-14T10:00:00Z' },
      ],
    })}`;
    for (const from of [undefined, '2026-12-14 10:00']) {
      const result = await get({
        ids: [id],
        kind: 'category',
        categories: ['Événements'],
        ...(from && { from }),
      });
      expect(table(result)[0].count).toBe(from ? 2 : 3);
      expect(result.chronicles[0]).not.toHaveProperty('readingsExactlyAtEnd');
    }
  });

  it('counts it with the conditions too, up to the end of the session', async () => {
    const id = `desk-${await add({
      ...TYPICAL,
      readings: [
        ...(TYPICAL.readings ?? []).slice(0, 11),
        { name: 'Appel', dateTime: '2026-12-14T10:00:00Z' },
        { type: ReadingTypeEnum.STOP, dateTime: '2026-12-14T10:00:00Z' },
      ],
    })}`;
    const result = await get({
      ids: [id],
      kind: 'conditional',
      target: 'Appel',
      conditions: [{ observable: 'Alarme active' }],
      from: '2026-12-14 10:00',
    });
    expect(table(result)[0].count).toBe(2);
    expect(result.chronicles[0]).not.toHaveProperty('readingsExactlyAtEnd');
  });

  it('follows the setting of the chronicle for the time between sessions', async () => {
    const { START, STOP } = ReadingTypeEnum;
    // Deux séances d'une heure, séparées par deux heures.
    const seed = (sessionGapsInStatistics: string) => ({
      ...TYPICAL,
      meta: { ...TYPICAL.meta, sessionGapsInStatistics },
      readings: [
        { type: START, dateTime: '2026-12-14T08:00:00Z' },
        { name: 'Assis', dateTime: '2026-12-14T08:00:00Z' },
        { type: STOP, dateTime: '2026-12-14T09:00:00Z' },
        { type: START, dateTime: '2026-12-14T11:00:00Z' },
        { name: 'Debout', dateTime: '2026-12-14T11:00:00Z' },
        { type: STOP, dateTime: '2026-12-14T12:00:00Z' },
      ],
    });
    const counted = await add(seed('counted'));
    const excluded = await add(seed('excluded'));
    const conditions = [{ observable: 'Alarme active', state: 'off' }];
    for (const [id, percent, hours] of [
      [counted, 25, 4],
      [excluded, 50, 2],
    ]) {
      for (const request of [
        { kind: 'category', categories: ['Posture'] },
        { kind: 'conditional', target: 'Posture', conditions },
      ]) {
        const result = await get({ ids: [`desk-${id}`], ...request });
        const rows = table(result);
        const app =
          request.kind === 'category'
            ? await service.getCategoryStatistics(id, 'cat-Posture')
            : (
                await service.getConditionalStatistics(id, {
                  targetCategoryId: 'cat-Posture',
                  groupOperator: ConditionOperatorEnum.AND,
                  conditionGroups: [
                    {
                      operator: ConditionOperatorEnum.AND,
                      observables: [
                        {
                          observableName: 'Alarme active',
                          state: ObservableStateEnum.OFF,
                        },
                      ],
                    },
                  ],
                })
              ).targetCategory;
        expect(rows.map((row) => row.percent)).toEqual([percent, percent, 0]);
        expect(rows.map((row) => row.percent)).toEqual(
          app.observables.map(({ onPercentage }) => onPercentage),
        );
        expect(result.chronicles[0]).toMatchObject({
          observationDurationMs: hours * 60 * MINUTE,
          sessionGapDurationMs: 120 * MINUTE,
          sessionGaps: id === counted ? 'counted' : 'excluded',
        });
      }
    }
    const both = await get({
      ids: [`desk-${counted}`, `desk-${excluded}`],
      kind: 'general',
    });
    expect(both.warnings.join()).toContain('time between sessions');
  });

  it('counts what the user noted apart from the session markers', async () => {
    const ids = [`desk-${await add(TYPICAL)}`];
    const { chronicles } = await get({ ids, kind: 'general' });
    // Le relevé placé après la fin n'est pas dans la séance.
    expect(chronicles[0]).toMatchObject({ dataReadings: 8, markers: 4 });
  });
});
