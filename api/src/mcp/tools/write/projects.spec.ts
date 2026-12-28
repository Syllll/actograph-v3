import {
  analyzeProject,
  projectGaps,
  readProjectFile,
  ReadingTypeEnum as R,
} from '@actograph/core';
import { ProjectsService } from '@core/projects/projects.service';
import { McpActivityService } from '../../settings/activity.service';
import { McpHarness, startMcpHarness } from '../../test/mcp-harness';
import { category, TYPICAL } from '../read/fixtures';
import { guideText } from '../../domain/guide';
import { MCP_TOOLS } from '..';

describe('projects through MCP', () => {
  let h: McpHarness;
  let a: string, b: string;
  beforeAll(async () => {
    h = await startMcpHarness();
    await h.enable('alice');
    a = 'desk-' + (await h.addChronicle('alice', TYPICAL));
    b =
      'desk-' +
      (await h.addChronicle('alice', {
        ...TYPICAL,
        name: 'B',
        items: [category('Posture', 'continuous', ['Debout', 'Autre'])],
      }));
  });
  afterAll(() => h?.stop());
  async function call(
    tool: string,
    args: Record<string, unknown>,
    fail = false,
  ) {
    const r = await h.callTool(
      h.context('alice', { access: 'student' }),
      tool,
      args,
    );
    const x = r.structuredContent;
    if (!fail && (!x || r.isError)) throw Error(JSON.stringify(r));
    if (fail) expect(r.isError).toBe(true);
    return x;
  }
  const create = () => ({
    action: 'create',
    name: 'Comparison',
    operations: [
      {
        add: [a, b],
        criteria: [
          {
            id: 'm',
            name: 'Moment',
            values: [
              { id: 'x', name: 'Before' },
              { id: 'y', name: 'After' },
            ],
          },
        ],
        groupBy: 'm',
        assignments: [
          { observationId: a, values: { m: 'x' } },
          { observationId: b, values: { m: 'y' } },
        ],
      },
    ],
  });
  const ref = ({ projectId, revision }: any) => ({ projectId, revision });
  const edit = (p: any, ...operations: object[]) =>
    call('edit_project', { action: 'edit', ...ref(p), operations });
  const get = ({ projectId }: any) => call('get_project', { projectId });
  const data = () =>
    Promise.all(
      ['observations', 'protocols', 'readings', 'activity-graphs'].map((t) =>
        h.db.query('SELECT * FROM "' + t + '" ORDER BY id'),
      ),
    );
  it('keeps the added schemas small', () => {
    const sizes = MCP_TOOLS.filter((t) => t.name.includes('project')).map(
      (t) => JSON.stringify(t.inputSchema).length,
    );
    expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThan(3500);
  });
  it('checks, edits, compares using core, copies and exports without altering any chronicle', async () => {
    const before = await data();
    const input = { ...create(), requestId: 'create-project' };
    const trial = await call('edit_project', { ...input, dryRun: true });
    expect(trial.status).toBe('dry_run');
    expect((await call('list_projects', {})).total).toBe(0);
    const p = await call('edit_project', input);
    expect(p.warnings).toEqual(trial.warnings);
    expect(await call('edit_project', input)).toMatchObject({
      ...ref(p),
      replayed: true,
    });
    const project = await get(p);
    expect(project.chronicles).toMatchObject([
      { id: a, status: 'ready', values: { m: 'x' } },
      { id: b, status: 'ready', values: { m: 'y' } },
    ]);
    const key = (name: string) =>
      project.nodes.find((n: any) => n.name === name).key;
    expect(project.pending).toContain(key('Autre'));
    const stats = await call('get_project_statistics', {
      projectId: p.projectId,
    });
    expect(stats).toMatchObject({
      smallSample: true,
      uneven: true,
      studentAccess: true,
    });
    expect(stats.warnings.join(' ')).toContain('Protocols differ');
    const service = h.module.get(ProjectsService);
    const raw = await service.run((m) =>
      service.analysis(m, h.users.alice, Number(p.projectId.slice(6))),
    );
    const expected = analyzeProject(raw.project, raw.chronicles);
    expect(
      stats.lines.map((l: any) => l.shares.map((s: any) => s.mean)),
    ).toEqual(expected.lines.map((l) => l.shares.map((s) => s.mean)));
    expect(stats.lines.find((l: any) => l.name === 'Autre')).toMatchObject({
      own: true,
      shares: [{ key: 'y', mean: 0, n: 1 }],
    });
    const obs = key('Autre');
    expect(stats.measurements.filter((x: any) => x.code === obs)).toMatchObject(
      [{ chronicleId: b, onCount: 0, onPercentage: 0 }],
    );
    for (const extra of [
      { after: key('Debout') },
      { cutBy: key('Assis'), tracked: [key('Debout')] },
      { condition: key('Alarme active') },
    ]) {
      const report = await call('get_project_statistics', {
        projectId: p.projectId,
        category: key('Posture'),
        ...extra,
      });
      expect(
        report.after ?? report.conditional ?? report.interruptions,
      ).toBeDefined();
    }
    const changed = await edit(
      p,
      {
        description: 'New',
        settings: { includePauses: false, includeSessionGaps: false },
      },
      { link: { from: key('Autre'), to: key('Assis') } },
      { split: { key: key('Debout'), observationIds: [b] } },
      { assignments: [{ observationId: b, secondOf: a }] },
    );
    expect(Object.values((await get(p)).links)).toEqual(
      expect.arrayContaining([key('Assis'), 'apart']),
    );
    const agreement = await call('get_project_statistics', {
      projectId: p.projectId,
      category: key('Posture'),
      second: b,
      tolerance: 1,
    });
    expect(agreement.agreement.n).toBeGreaterThan(0);
    expect(agreement.agreement).toMatchObject({
      alignment: expect.stringMatching(/^(clock|elapsed)$/),
      codedByBothMs: agreement.agreement.n * 1000,
      observedMs: expect.any(Number),
    });
    const copy = await call('edit_project', {
      action: 'copy',
      ...ref(changed),
      name: 'Copy',
    });
    expect(copy.projectId).not.toBe(p.projectId);
    expect((await get(copy)).chronicles[1].secondOf).toBe(a);
    const file = await call('export_project', { projectId: copy.projectId });
    expect(file.fileName).toMatch(/\.jproject$/);
    expect(readProjectFile(file.content).chronicles).toHaveLength(2);
    expect(await data()).toEqual(before);
  });
  it('rolls back the entire batch, reports errors together and refuses stale writes', async () => {
    const p = await call('edit_project', create());
    const bad = await call(
      'edit_project',
      {
        action: 'edit',
        ...ref(p),
        operations: [
          { name: 'Gone' },
          { groupBy: 'unknown' },
          { split: { key: 'missing', observationIds: [a] } },
        ],
      },
      true,
    );
    expect(bad.error.details.problems.map((x: any) => x.field)).toEqual([
      'operations[1]',
      'operations[2]',
    ]);
    expect(await get(p)).toMatchObject({ ...ref(p), name: p.name });
    await edit(p, { name: 'Edited' });
    expect(
      (
        await call(
          'edit_project',
          { action: 'edit', ...ref(p), operations: [{ remove: [a] }] },
          true,
        )
      ).error.code,
    ).toBe('PROJECT_CONFLICT');
  });
  it('guards deletion, restores links including dormant members, redoes and protects manual work', async () => {
    const p = await call('edit_project', create());
    const { projectId } = p;
    const ask = await call('delete_chronicles', { ids: [a] });
    expect(ask.sayToUser).toContain('Comparison');
    const gone = await call('delete_chronicles', {
      ids: [a],
      confirmationTicket: ask.confirmationTicket,
    });
    expect(gone.deleted[0].projects).toContainEqual({
      projectId,
      name: p.name,
    });
    const now = await get(p);
    expect(now.chronicles.map((x: any) => x.id)).toEqual([b]);
    const remove = {
      action: 'delete',
      ...ref(now),
      requestId: 'delete-project',
    };
    const confirm = await call('edit_project', remove);
    expect(confirm.status).toBe('confirmation_required');
    await call('edit_project', {
      ...remove,
      confirmationTicket: confirm.confirmationTicket,
    });
    expect(
      (await call('history', { projectId })).interventions[0],
    ).toMatchObject({ projectId, kind: 'delete', canUndo: true });
    const undo = { projectId, requestId: 'undo-delete' };
    await call('undo', undo);
    expect((await call('undo', undo)).replayed).toBe(true);
    await call('undo', { chronicleId: a });
    const restored = await get(p);
    expect(restored.chronicles).toMatchObject([
      { id: a, values: { m: 'x' } },
      { id: b },
    ]);
    await edit(restored, { description: 'One' });
    const service = h.module.get(ProjectsService);
    const id = Number(projectId.slice(6));
    const latest = await get(p);
    await service.run((m) =>
      service.update(m, h.users.alice, id, latest.revision, {
        description: 'Manual',
      }),
    );
    const admin = h.module.get(McpActivityService);
    const [entry] = await admin.interventions(h.users.alice, {});
    await expect(
      admin.undo(h.users.alice, entry.id, { includeLater: true }),
    ).rejects.toMatchObject({
      response: {
        code: 'PROJECT_CONFIRM',
        projectConfirmation: expect.any(String),
      },
    });
    const guard = await call('undo', { projectId });
    expect(guard.status).toBe('confirmation_required');
    expect((await get(p)).description).toBe('Manual');
    const undone = await call('undo', {
      projectId,
      confirmationTicket: guard.confirmationTicket,
    });
    expect((await get(p)).description).toBe('');
    await call('undo', { projectId, toInterventionId: undone.interventionId });
    expect((await get(p)).description).toBe('Manual');
  });
  it('binds confirmation to the revision and keeps project and chronicle requests distinct', async () => {
    const p = await call('edit_project', {
      ...create(),
      requestId: 'same-request',
    });
    const { projectId } = p;
    const duplicate = await call(
      'edit_chronicle',
      { chronicleId: a, set: { name: 'Wrong' }, requestId: 'same-request' },
      true,
    );
    expect(duplicate.error.code).toBe('REQUEST_ID_REUSED');
    expect((await call('undo', { projectId })).status).toBe(
      'confirmation_required',
    );
    const remove = { action: 'delete', ...ref(p) };
    const ticket = await call('edit_project', remove);
    const changed = await edit(p, { name: 'Another name' });
    const stale = await call(
      'edit_project',
      {
        ...remove,
        ...ref(changed),
        confirmationTicket: ticket.confirmationTicket,
      },
      true,
    );
    expect(stale.error.code).toBe('CONFIRMATION_INVALID');
    const first = await call('get_project', { projectId, limit: 1 });
    expect(first.nextOffset).toBe(1);
    expect(
      (
        await call('get_project', {
          projectId,
          offset: first.nextOffset,
          limit: 1,
        })
      ).chronicles[0].id,
    ).toBe(b);
    expect((await get(p)).name).toBe('Another name');
  });
  it('shows and undoes project edits in preferences and expires them after 30 days', async () => {
    const p = await call('edit_project', create());
    const changed = await edit(p, { name: 'With a change' });
    const admin = h.module.get(McpActivityService);
    const [entry] = await admin.interventions(h.users.alice, {});
    expect(entry).toMatchObject({
      canUndo: true,
      projectName: 'With a change',
    });
    await admin.undo(h.users.alice, entry.id, {});
    expect((await get(p)).name).toBe(p.name);
    await h.db.query('UPDATE mcp_project_interventions SET "createdAt"=1');
    expect(
      (await call('history', { projectId: p.projectId })).interventions,
    ).toEqual([]);
    expect(
      (
        await call(
          'undo',
          { projectId: p.projectId, toInterventionId: changed.interventionId },
          true,
        )
      ).error.code,
    ).toBe('NOT_FOUND');
  });
  it('saves a batch of operations with one write', async () => {
    const service = h.module.get(ProjectsService);
    const p = await call('edit_project', create());
    const replace = jest.spyOn(service, 'replace');
    const update = jest.spyOn(service, 'update');
    const batch = Array.from({ length: 20 }, (_, i) => ({
      description: 'd' + i,
    }));
    const done = await edit(p, ...batch);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
    jest.restoreAllMocks();
    expect(done.status).toBe('done');
    expect((await get(done)).description).toBe('d19');
    await edit(done, { assignments: [{ observationId: b, secondOf: a }] });
  });
  it('lets the user say what simultaneous chronicles are, without deciding for them', async () => {
    const p = await call('edit_project', create());
    const session = await edit(p, {
      session: { reference: b, others: [a] },
    });
    expect(
      (await get(session)).chronicles.find((x: any) => x.id === a).secondOf,
    ).toBe(b);
    const apart = await edit(session, { separate: [a, b] });
    const read = await get(apart);
    expect(read.separate).toEqual([expect.arrayContaining([a, b])]);
    expect(read.duplicates).toEqual([]);
    expect(read.chronicles.every((x: any) => x.secondOf === null)).toBe(true);
    const refused = await call(
      'edit_project',
      {
        action: 'edit',
        projectId: apart.projectId,
        revision: apart.revision,
        operations: [{ session: { reference: a, others: ['desk-99999'] } }],
      },
      true,
    );
    expect(refused.error).toBeDefined();
  });
  /** One hour, sitting for a share of it, with the other names of a protocol. */
  const seated = async (share: number, names = ['Assis', 'Debout']) => {
    const at = (s: number) => new Date(Date.UTC(2026, 11, 14, 8, 0, s));
    return (
      'desk-' +
      (await h.addChronicle('alice', {
        name: 'Accueil ' + share,
        items: [category('Posture', 'continuous', names)],
        readings: [
          { type: R.START, dateTime: at(0).toISOString() },
          { name: names[0], dateTime: at(0).toISOString() },
          { name: names[1], dateTime: at(share * 36).toISOString() },
          { type: R.STOP, dateTime: at(3600).toISOString() },
        ],
      }))
    );
  };
  it('runs the examples of the guide, changes the comparison and keeps the former one', async () => {
    const guide = guideText('projects');
    const example = (start: string) => {
      const line = guide.split('\n').find((x) => x.includes(start)) ?? '';
      const text = line.slice(line.indexOf(start));
      for (let end = text.length; end; end--)
        try {
          return JSON.parse(
            text
              .slice(0, end)
              .replace(/desk-3/g, a)
              .replace(/desk-7/g, b),
          );
        } catch {
          // Shorter: the sentence goes on after the example.
        }
      throw Error(start);
    };
    let p = await call('edit_project', example('{"action":"create"'));
    let read = await get(p);
    expect(read).toMatchObject({ comparison: 'avant', groupBy: 'avant' });
    const places = () => read.chronicles.map((x: any) => x.values);
    expect(places()).toEqual([{ avant: 'b1' }, { avant: 'b2' }]);

    // Another comparison, renamed and moved. The first one is still there.
    p = await edit(p, {
      criteria: [
        ...read.criteria,
        { id: 'gens', name: 'Personne', values: [{ id: 'g1', name: 'Ana' }] },
      ],
      groupBy: 'gens',
      assignments: [{ observationId: a, values: { avant: 'b1', gens: 'g1' } }],
    });
    read = await get(p);
    expect(read.comparison).toBe('gens');
    expect(places()).toEqual([{ avant: 'b1', gens: 'g1' }, { avant: 'b2' }]);
    expect(p.warnings.join(' ')).toContain('1 without a group');
    p = await edit(p, example('{"groupBy":"avant"}'));
    p = await edit(p, example('{"assignments"'));
    read = await get(p);
    expect(places()[1]).toEqual({ avant: 'b1' });
    const [before, after] = read.criteria[0].values;
    p = await edit(p, {
      criteria: [
        { ...read.criteria[0], values: [{ ...before, name: 'Ancien' }, after] },
      ],
    });
    read = await get(p);
    expect(read.criteria).toHaveLength(1);
    expect(read.criteria[0].values[0]).toEqual({ id: 'b1', name: 'Ancien' });
    expect(places()).toEqual([{ avant: 'b1' }, { avant: 'b1' }]);

    // Two observers: no groups, and the user said which one counts.
    p = await edit(p, { groupBy: null }, example('{"session"'));
    read = await get(p);
    expect(read.comparison).toBe('duo');
    expect(read.chronicles.map((x: any) => x.secondOf)).toEqual([null, a]);
    p = await edit(p, example('{"separate"'));
    expect((await get(p)).comparison).toBe('none');
  });
  it('gives the values of each group and the landmark of the application, in protocol order', async () => {
    const low = [await seated(4), await seated(5), await seated(6)];
    const high = [await seated(55), await seated(56), await seated(57)];
    const other = await seated(50, ['Assis au guichet', 'Debout']);
    const place = (ids: string[], g: string) =>
      ids.map((observationId) => ({ observationId, values: { avant: g } }));
    const p = await call('edit_project', {
      action: 'create',
      name: 'Landmarks',
      operations: [
        {
          add: [...low, ...high, other],
          criteria: [
            {
              id: 'avant',
              name: 'Change',
              values: [
                { id: 'b1', name: 'Before' },
                { id: 'b2', name: 'After' },
                { id: 'b3', name: 'Later' },
              ],
            },
          ],
          groupBy: 'avant',
          assignments: [
            ...place(low, 'b1'),
            ...place(high, 'b2'),
            ...place([other], 'b3'),
          ],
        },
      ],
    });
    const { projectId } = p;
    const stats = await call('get_project_statistics', { projectId });
    const service = h.module.get(ProjectsService);
    const raw = await service.run((m) =>
      service.analysis(m, h.users.alice, Number(projectId.slice(6))),
    );
    const gaps = projectGaps(analyzeProject(raw.project, raw.chronicles));
    expect(stats.lines.map((l: any) => l.code)).toEqual(
      gaps.map((g) => g.code),
    );
    expect(stats.lines.map((l: any) => l.landmark.status)).toEqual(
      gaps.map((g) => g.status),
    );
    const [seat] = stats.lines;
    expect(seat).toMatchObject({
      name: 'Assis',
      absentFrom: ['Later'],
      landmark: {
        status: 'clear',
        crossing: false,
        pairs: [
          {
            higher: 'After',
            lower: 'Before',
            distance: expect.closeTo(49, 6),
            exceptions: [],
          },
        ],
      },
    });
    expect(seat.shares).toMatchObject([
      { name: 'Before', min: 4, max: 6, n: 3 },
      { name: 'After', n: 3 },
    ]);
    expect(seat.shares[0].values[0]).toEqual({
      observationId: low[0],
      value: 4,
    });
    // Nothing says which observable matters most.
    expect(Object.keys(stats)).not.toEqual(
      expect.arrayContaining(['biggest', 'overview']),
    );

    // The names are asked about, never matched by ActoGraph.
    const read = await get(p);
    expect(read.links).toEqual({});
    const key = (name: string) =>
      read.nodes.find((n: any) => n.name === name).key;
    expect(read.nameQuestions).toEqual([
      {
        from: [key('Assis au guichet')],
        to: key('Assis'),
        finer: true,
        chronicleIds: [other],
      },
    ]);
    // All together: no groups, no landmark.
    const together = await call('get_project_statistics', {
      projectId,
      groupBy: null,
    });
    expect(together.comparison).toBe('none');
    expect(together.lines[0].landmark).toBeNull();
  });
  it('trims project snapshots like chronicle ones and says what can no longer be undone', async () => {
    let p = await call('edit_project', create());
    const first = p.interventionId;
    for (let i = 0; i < 34; i++) p = await edit(p, { description: 'e' + i });
    const rows = await h.db.query(
      'SELECT COUNT(*) AS n FROM mcp_project_interventions WHERE LENGTH(snapshot) = 0',
    );
    expect(Number(rows[0].n)).toBeGreaterThanOrEqual(3);
    const history = (
      await call('history', { projectId: p.projectId, limit: 100 })
    ).interventions;
    expect(history.filter((x: any) => x.canUndo).length).toBeLessThanOrEqual(
      32,
    );
    const oldest = history.find(
      (x: any) => x.id === 'desk-pi' + (Number(first.slice(7)) + 1),
    );
    expect(oldest.canUndo).toBe(false);
    expect(
      (
        await call(
          'undo',
          { projectId: p.projectId, toInterventionId: oldest.id },
          true,
        )
      ).error.code,
    ).toBe('UNDO_EXPIRED');
    expect(history[0].canUndo).toBe(true);
  });
  it('orders the chronicles and reduces the graphs, then undoes it', async () => {
    let p = await call('edit_project', create());
    const order = async () =>
      (await get(p)).chronicles.map((x: { id: string }) => x.id);
    const { display } = await get(p);
    expect(await order()).toEqual([a, b]);
    p = await edit(
      p,
      { order: [b, a] },
      { display: { ...display, scale: 50 } },
    );
    expect(await order()).toEqual([b, a]);
    expect((await get(p)).display.scale).toBe(50);
    for (const wrong of [[b], [b, b], [b, 'web-1'], [b, 7]])
      await call(
        'edit_project',
        { action: 'edit', ...ref(p), operations: [{ order: wrong }] },
        true,
      );
    await call('undo', { projectId: p.projectId });
    expect(await order()).toEqual([a, b]);
  });
  it('does not speak of groups in a project that only shows chronicles together', async () => {
    const few = 'few chronicles per group';
    const compared = await call('edit_project', create());
    expect(compared.warnings.join(' ')).toContain(few);
    const together = {
      action: 'create',
      name: 'Days',
      operations: [{ add: [a, b], groupBy: null, ungrouped: 'none' }],
    };
    const trial = await call('edit_project', { ...together, dryRun: true });
    const p = await call('edit_project', together);
    const read = await get(p);
    expect(read.comparison).toBe('none');
    for (const { warnings } of [trial, p, read])
      expect(warnings.join(' ')).not.toContain(few);
    // Demander une comparaison la ramène.
    const stats = await call('get_project_statistics', {
      projectId: compared.projectId,
    });
    expect(stats.warnings.join(' ')).toContain(few);
  });

  it('says why a change to a project is refused', async () => {
    const p = await call('edit_project', create());
    const read = await get(p);
    const refused = async (operation: object) => {
      const x = await call(
        'edit_project',
        { action: 'edit', ...ref(p), operations: [operation] },
        true,
      );
      expect(x.error.details.problems).toHaveLength(1);
      return x.error.details.problems[0].message;
    };
    const reasons: [object, string][] = [
      [{}, 'needs at least one field'],
      [{ hauteur: 50 }, 'Unknown field "hauteur". An operation takes: name,'],
      [{ display: { scale: 50 } }, 'display replaces the whole display'],
      [
        { display: { ...read.display, scale: 20 } },
        'display.scale is a whole number from 30 to 100',
      ],
      [
        { display: { ...read.display, zoom: 2 } },
        'Unknown field "zoom" in display',
      ],
      [{ order: [a] }, `exactly once, after add and remove: ${a}, ${b}.`],
      [{ add: [a] }, `${a} is already in the project.`],
      [{ groupBy: 'who' }, 'the id of a criterion of this project ("m")'],
      [
        { assignments: [{ observationId: a, values: { m: 'z' } }] },
        '"z" is not a group of "m". Its groups: "x", "y".',
      ],
      [
        { assignments: [{ observationId: a, values: { who: 'x' } }] },
        '"who" must be the id of a criterion of this project ("m")',
      ],
      [
        {
          criteria: [{ id: 'm', name: 'Moment', values: [{ name: 'Before' }] }],
        },
        'criteria[0]: a criterion is {"id", "name", "values"',
      ],
      [{ settings: { includePauses: false } }, 'settings replaces both values'],
      [{ ungrouped: 'solo' }, 'ungrouped is "duo", "none" or null.'],
      // Cause non retrouvée : renvoi au guide, pas le message d'un formulaire.
      [{ link: { from: 'oc999', to: 'apart' } }, 'actograph_guide'],
    ];
    for (const [operation, reason] of reasons)
      expect(await refused(operation)).toContain(reason);
    expect((await get(p)).revision).toBe(p.revision);
    // Le conseil donné marche.
    const after = await edit(p, { display: { ...read.display, scale: 50 } });
    expect((await get(after)).display.scale).toBe(50);
  });
});
