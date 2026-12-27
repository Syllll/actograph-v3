import { analyzeProject, readProjectFile } from '@actograph/core';
import { ProjectsService } from '@core/projects/projects.service';
import { McpActivityService } from '../../settings/activity.service';
import { McpHarness, startMcpHarness } from '../../test/mcp-harness';
import { category, TYPICAL } from '../read/fixtures';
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
});
