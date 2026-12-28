import type { McpContext } from '../../contracts/context';
import { guideText } from '../../domain/guide';
import { McpHarness, startMcpHarness } from '../../test/mcp-harness';
import { caller, EVENTS, GIVEN, POSTURE } from './fixtures';

/** Objets JSON écrits dans un texte, accolades équilibrées. */
function jsonIn(text: string): any[] {
  const found: any[] = [];
  for (let start = 0; start < text.length; start += 1) {
    if (text[start] !== '{') continue;
    for (
      let end = text.indexOf('}', start);
      end >= 0;
      end = text.indexOf('}', end + 1)
    ) {
      try {
        found.push(JSON.parse(text.slice(start, end + 1)));
        start = end;
        break;
      } catch {
        // Accolade d'un objet intérieur : aller plus loin.
      }
    }
  }
  return found;
}

/** Un exemple faux enverrait l'IA dans le mur : ils sont tous exécutés. */
describe('examples of the guide', () => {
  let h: McpHarness;
  let alice: McpContext;
  beforeEach(async () => {
    h = await startMcpHarness();
    alice = h.context('alice', { epoch: await h.enable('alice') });
  });
  afterEach(() => h.stop());

  const section = (title: string) => {
    const [, text] = guideText('recipes').split(`### ${title}`);
    return text.split('\n### ')[0];
  };

  it('are accepted by the tools', async () => {
    const call = caller(h, () => alice);
    const create = async (extra = {}) => {
      const answer = await call('create_chronicle', {
        name: 'Poste 3',
        mode: 'calendar',
        timeZone: 'Europe/Paris',
        session: { start: '2026-12-14 09:00', end: '2026-12-14 12:00' },
        protocol: [POSTURE, EVENTS],
        protocolBasis: GIVEN,
        readings: [
          ['09:05', 'Debout'],
          ['09:10', 'Marche'],
          ['09:20', 'Assis'],
          ['09:40', 'Debout'],
          ['10:10', 'Assis'],
          ['11:00', 'Alarme'],
          ['11:10', 'Appel'],
          ['11:20', 'Appel'],
          ['11:20', 'Appel'],
        ].map(([time, observable]) => ({
          time: `2026-12-14 ${time}`,
          observable,
        })),
        ...extra,
      });
      expect(answer.error).toBeUndefined();
      return answer.id as string;
    };

    const [creation] = jsonIn(section('Messy notes to a new chronicle'));
    expect((await call('create_chronicle', creation)).status).toBe('done');
    const additions = jsonIn(
      section('Add readings to an existing chronicle'),
    ).filter(({ chronicleId }) => chronicleId);
    expect(additions).toHaveLength(2);
    for (const addition of additions) {
      const added = await call('add_readings', {
        ...addition,
        chronicleId: await create(),
      });
      expect(added.status).toBe('done');
    }
    // Celui du sujet « protocol » : la déclaration d'un protocole construit.
    const [built] = jsonIn(guideText('protocol'));
    expect(built.source).toBe('built_with_user');
    await create({ protocolBasis: built });

    let run = 0;
    const accepted = async (tool: string, args: Record<string, unknown>) => {
      const answer = await call(tool, args);
      expect({ args, error: answer.error }).toEqual({ args, error: undefined });
      expect(answer.status).toBe('done');
      run += 1;
    };
    for (const [title, tool] of [
      ['Correct readings: edit_readings', 'edit_readings'],
      ['Change the protocol: edit_protocol', 'edit_protocol'],
      ['Change the chronicle itself: edit_chronicle', 'edit_chronicle'],
    ]) {
      for (const example of jsonIn(section(title))) {
        if (!example.op && !example.chronicleId) continue;
        const chronicleId = await create();
        const { readings } = await call('get_readings', { id: chronicleId });
        const ids = readings
          .filter(({ type }: { type: string }) => type === 'data')
          .map(({ id }: { id: number }) => id);
        const operation =
          example.op === 'update'
            ? {
                ...example,
                readings: example.readings.map(
                  (row: object, index: number) => ({
                    ...row,
                    id: ids[index],
                  }),
                ),
              }
            : example;
        // L'exemple modifie une annotation déjà posée : on la pose, et on prend son identifiant.
        if (example.annotations?.update) {
          await call('edit_chronicle', {
            chronicleId,
            annotations: {
              add: [
                { kind: 'note', at: '2026-12-14 09:30', text: 'Livraison' },
              ],
            },
          });
          const { annotations } = await call('get_chronicle', {
            id: chronicleId,
          });
          example.annotations.update[0].id = annotations.items[0].id;
        }
        await accepted(
          tool,
          example.op
            ? { chronicleId, operations: [operation] }
            : tool === 'edit_chronicle' && example.closeRecording
            ? { ...example, chronicleId: await open(h) }
            : { ...example, chronicleId },
        );
      }
    }
    expect(run).toBeGreaterThan(18);
  }, 60_000);
});

/** Enregistrée le 14 décembre et jamais arrêtée. */
async function open(h: McpHarness): Promise<string> {
  const id = await h.addChronicle('alice', {
    name: 'Ouverte',
    meta: { timeZone: 'Europe/Paris' },
    readings: [
      { type: 'start' as any, dateTime: '2026-12-14T08:00:00Z' },
      { name: '# note', dateTime: '2026-12-14T09:00:00Z' },
    ],
  });
  return `desk-${id}`;
}
