import { startWebDoor, Session, WebDoorHarness } from './web-harness';

/**
 * Le journal des préférences numérote un changement de projet par un nombre
 * négatif. Sur le web, le contrôle commun des identifiants les refuse : cette
 * route a le sien.
 */
describe('MCP web door: undoing from the preferences', () => {
  let s: WebDoorHarness;
  let alice: Session;
  let bob: Session;
  let token: string;

  beforeAll(async () => {
    s = await startWebDoor();
    alice = await s.signIn(3101);
    bob = await s.signIn(3102);
    await s.enable(alice);
    await s.enable(bob);
    token = (await s.connect(alice)).access_token;
  }, 30_000);
  afterAll(() => s?.stop());

  const tool = async (name: string, args: Record<string, unknown>) => {
    const { result } = await s.json(s.mcp(token, name, args));
    expect(result.isError).toBeFalsy();
    return result.structuredContent;
  };
  const chronicle = async (name: string) =>
    (
      await tool('create_chronicle', {
        name,
        mode: 'calendar',
        timeZone: 'Europe/Paris',
        protocol: [
          { category: 'Poste', kind: 'state', observables: ['Tri', 'Scan'] },
        ],
        protocolBasis: { source: 'given_by_user' },
        session: { start: '2026-11-12 08:00', end: '2026-11-12 09:00' },
        readings: [{ time: '2026-11-12 08:00', observable: 'Tri' }],
      })
    ).id as string;
  const undo = (session: Session, entry: string | number) =>
    s.asUser(session, 'POST', `/mcp-admin/interventions/${entry}/undo`, {});
  const journal = (session: Session) =>
    s.json(s.asUser(session, 'GET', '/mcp-admin/interventions'));

  it('undoes a change to a project, for its owner only', async () => {
    const created = await tool('edit_project', {
      action: 'create',
      name: 'Avant',
      operations: [
        {
          add: [await chronicle('Un'), await chronicle('Deux')],
          groupBy: null,
          ungrouped: 'none',
        },
      ],
    });
    await tool('edit_project', {
      action: 'edit',
      projectId: created.projectId,
      revision: created.revision,
      operations: [{ name: 'Après' }],
    });
    const name = async () =>
      (await tool('get_project', { projectId: created.projectId })).name;
    const [entry] = await journal(alice);
    expect(entry).toMatchObject({ projectName: 'Après', canUndo: true });
    expect(entry.id).toBeLessThan(0);
    expect(await journal(bob)).toEqual([]);

    expect((await undo(bob, entry.id)).status).toBe(404);
    expect(await name()).toBe('Après');
    expect((await undo(alice, entry.id)).status).toBe(200);
    expect(await name()).toBe('Avant');
  });

  it.each(['0', '-0', '--1', '-abc', '1.5', '-1e3', '+1', '-99999999999'])(
    'refuses %s as a journal number',
    async (entry) => {
      expect((await undo(alice, entry)).status).toBe(400);
    },
  );
});
