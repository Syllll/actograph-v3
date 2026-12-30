import 'reflect-metadata';
import {
  ObservationModeEnum,
  prepareProjectChronicle,
  ProjectError,
  ReadingTypeEnum as R,
  reconcileProject,
} from '@actograph/core';
import * as projectFiles from '@actograph/core/projects/file';
import { DataSource } from 'typeorm';
import { AllEntities } from '../../database/all-entities';
import { Observation } from '../observations/entities/observation.entity';
import { Protocol } from '../observations/entities/protocol.entity';
import { Reading } from '../observations/entities/reading.entity';
import { User } from '../users/entities/user.entity';
import { ProjectsService } from './projects.service';

const START = Date.parse('2026-03-02T08:00:00Z');
const cat = (names: [string, string][]) => [
  {
    id: 'c',
    type: 'category',
    name: 'Activité',
    action: 'continuous',
    children: names.map(([id, name]) => ({ id, type: 'observable', name })),
  },
];
const BASE = cat([
  ['a', 'Lire'],
  ['b', 'Écrire'],
]);

describe('projects service', () => {
  const env = process.env;
  let db: DataSource;
  let service: ProjectsService;
  let user: User;
  beforeEach(async () => {
    process.env = { ...env };
    delete process.env.DEV_ELECTRON;
    db = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      synchronize: true,
      entities: AllEntities,
    }).initialize();
    user = await db.manager.save(new User({ firstname: 'Alice' }));
    service = new ProjectsService(db);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await db.destroy();
    process.env = env;
  });
  const chronicle = async (name: string, items: unknown = BASE, count = 4) => {
    const o = await db.manager.save(
      Observation,
      db.manager.create(Observation, { name, user: { id: user.id } }),
    );
    await db.manager.insert(Protocol, {
      observation: { id: o.id },
      name: 'P',
      items: typeof items === 'string' ? items : JSON.stringify(items),
    });
    const rows = [
      { type: 'start', name: '', t: 0 },
      { type: 'data', name: 'Lire', t: 0 },
      { type: 'data', name: 'Écrire', t: 5 },
      { type: 'stop', name: '', t: 10 },
    ];
    for (let i = 0; i < count; i += 500)
      await db.manager.insert(
        Reading,
        Array.from({ length: Math.min(500, count - i) }, (_, k) => {
          const r = rows[Math.min(i + k, 3) % 4];
          return {
            observation: { id: o.id },
            type: r.type,
            name: r.name,
            dateTime: new Date(START + (r.t + i + k) * 1000),
          };
        }) as never,
      );
    return o.id;
  };

  it('counts only visible pairs and restores a dormant pair after a rename', async () => {
    const a = await chronicle('A');
    const b = await chronicle('B');
    const p = await service.run((m) =>
      service.create(m, user.id, {
        name: 'P',
        add: [b, a],
        assignments: [{ observationId: b, secondOf: a }],
      }),
    );
    const summary = async () => (await service.list(db.manager, user.id, b))[0];
    expect(await summary()).toMatchObject({
      observationIds: [b, a],
      secondCodings: 1,
    });
    await db.manager.softDelete(Observation, a);
    expect(await summary()).toMatchObject({
      observationIds: [b],
      secondCodings: 0,
    });
    const read = () => service.run((m) => service.read(m, user.id, p.id));
    const { project } = await read();
    expect(project.members[0].secondOf).toBeNull();
    await service.run((m) =>
      service.update(m, user.id, p.id, project.revision, { name: 'Renommé' }),
    );
    await db.manager.restore(Observation, a);
    expect((await read()).project.members[0].secondOf).toBe(a);
    expect((await summary()).secondCodings).toBe(1);
  });

  it('keeps a new pair when its reference had a dormant reference of its own', async () => {
    const a = await chronicle('A');
    const b = await chronicle('B');
    const c = await chronicle('C');
    const p = await service.run((m) =>
      service.create(m, user.id, {
        name: 'P',
        add: [a, b, c],
        assignments: [{ observationId: b, secondOf: a }],
      }),
    );
    const read = () => service.run((m) => service.read(m, user.id, p.id));
    await db.manager.softDelete(Observation, a);
    const { project } = await read();
    await service.run((m) =>
      service.update(m, user.id, p.id, project.revision, {
        assignments: [{ observationId: c, secondOf: b }],
      }),
    );
    await db.manager.restore(Observation, a);
    // The former reference is one more coding of the same session.
    expect((await read()).project.members.map((x) => x.secondOf)).toEqual([
      b,
      null,
      b,
    ]);
    expect((await service.list(db.manager, user.id))[0].secondCodings).toBe(2);
  });

  it('counts a session once while its reference is in the trash, then restores it', async () => {
    const ids: number[] = [];
    for (const name of ['A', 'B', 'C', 'D']) ids.push(await chronicle(name));
    const [a, b, c, d] = ids;
    const p = await service.run((m) =>
      service.create(m, user.id, {
        name: 'P',
        add: ids,
        criteria: [
          { id: 'm', name: 'Moment', values: [{ id: 'x', name: 'Avant' }] },
        ],
        assignments: [{ observationId: a, values: { m: 'x' } }],
        session: { reference: a, others: [b, c] },
        separate: [a, d],
      }),
    );
    const analysis = () =>
      service.run((m) => service.analysis(m, user.id, p.id));
    const references = async () =>
      (await analysis()).project.members.map((x) => x.secondOf);
    const edit = async (change: object) => {
      const { project } = await analysis();
      return service.run((m) =>
        service.update(m, user.id, p.id, project.revision, change),
      );
    };
    expect(await references()).toEqual([null, a, a, null]);
    expect((await analysis()).duplicates).toEqual([]);

    await db.manager.softDelete(Observation, a);
    const { project, duplicates } = await analysis();
    expect(project.members.map((x) => x.secondOf)).toEqual([null, b, null]);
    expect(project.members[0].values).toEqual({ m: 'x' });
    expect(duplicates).toEqual([]);
    expect((await service.list(db.manager, user.id))[0].secondCodings).toBe(1);
    await edit({ name: 'Renommé' });
    await db.manager.restore(Observation, a);
    expect(await references()).toEqual([null, a, a, null]);

    // A coding in the trash follows the reference chosen meanwhile.
    await db.manager.softDelete(Observation, c);
    await edit({ session: { reference: b, others: [a] } });
    await db.manager.restore(Observation, c);
    expect(await references()).toEqual([b, null, b, null]);
    await db.manager.softDelete(Observation, c);
    await edit({ remove: [b] });
    await db.manager.restore(Observation, c);
    expect(await references()).toEqual([null, a, null]);

    // A choice made while the reference was away wins over its return.
    await db.manager.softDelete(Observation, a);
    await edit({ separate: [c, d], ungrouped: 'none' });
    await db.manager.restore(Observation, a);
    const { project: last } = await analysis();
    expect(last.members.map((x) => x.secondOf)).toEqual([c, null, null]);
    const copy = await service.run((m) =>
      service.copy(m, user.id, p.id, last.revision, 'Copie'),
    );
    expect(copy.separate).toEqual(last.separate);
    expect(copy.ungrouped).toBe('none');
  });

  it('never counts a session twice after its chronicles come back from the trash', async () => {
    const ids: number[] = [];
    for (const name of ['A', 'B', 'C']) ids.push(await chronicle(name));
    const [a, b, c] = ids;
    const value = (observationId: number, id: string) => ({
      assignments: [{ observationId, values: { m: id } }],
    });
    const p = await service.run((m) =>
      service.create(m, user.id, {
        name: 'P',
        add: ids,
        criteria: [
          {
            id: 'm',
            name: 'Moment',
            values: [
              { id: 'x', name: 'Avant' },
              { id: 'y', name: 'Après' },
            ],
          },
        ],
        ...value(a, 'x'),
        session: { reference: a, others: [b, c] },
      }),
    );
    const read = async () =>
      (await service.run((m) => service.read(m, user.id, p.id))).project;
    const edit = async (change: object) => {
      const { revision } = await read();
      return service.run((m) =>
        service.update(m, user.id, p.id, revision, change),
      );
    };
    const members = async () =>
      (await read()).members.map((x) => [x.secondOf, x.values.m]);

    await db.manager.softDelete(Observation, a);
    await edit({ session: { reference: c, others: [b] } });
    await db.manager.restore(Observation, a);
    expect((await members()).map((x) => x[0])).toEqual([c, c, null]);

    // The value given to the replacement stays, even an empty one.
    await db.manager.softDelete(Observation, c);
    await edit(value(a, 'y'));
    await db.manager.restore(Observation, c);
    expect(await members()).toEqual([
      [null, 'y'],
      [a, 'x'],
      [a, 'x'],
    ]);
    await db.manager.softDelete(Observation, a);
    await edit({ assignments: [{ observationId: b, values: {} }] });
    expect((await members())[0]).toEqual([null, undefined]);
    await db.manager.restore(Observation, a);

    // The reference leaves the project while the others are in the trash.
    await db.manager.softDelete(Observation, [a, c]);
    await edit({ ...value(b, 'y'), name: 'Q' });
    await edit({ remove: [b] });
    await db.manager.restore(Observation, [a, c]);
    expect(await members()).toEqual([
      [null, 'y'],
      [a, 'x'],
    ]);
  });

  it('keeps a match together when its name goes while another chronicle is in the trash', async () => {
    const named = (name: string) => [{ ...BASE[0], name }];
    const a = await chronicle('A', named('Lieu'));
    const b = await chronicle('B', named('Endroit'));
    const c = await chronicle('C', named('Place'));
    const d = await chronicle('D', named('Site'));
    const p = await service.run((m) =>
      service.create(m, user.id, { name: 'P', add: [a, b, c, d] }),
    );
    const read = () => service.run((m) => service.read(m, user.id, p.id));
    const save = async (edit: object) => {
      const { project } = await read();
      await service.run((m) =>
        service.update(m, user.id, p.id, project.revision, edit),
      );
    };
    const lines = async () => {
      const { project, sources } = await read();
      return reconcileProject(project, sources).categories.map((x) => [
        x.name,
        x.ids,
      ]);
    };
    const keyOf = async (name: string) => {
      const { project, sources } = await read();
      return (
        reconcileProject(project, sources).categories.find(
          (x) => x.name === name,
        )?.key ?? ''
      );
    };
    const [lieu, endroit, place, site] = [
      await keyOf('Lieu'),
      await keyOf('Endroit'),
      await keyOf('Place'),
      await keyOf('Site'),
    ];
    await save({
      link: [endroit, place, site].map((from) => ({ from, to: lieu })),
    });
    expect(await lines()).toEqual([['Lieu', [a, b, c, d]]]);
    // One member of the match is in the trash when the one that names it is removed.
    await db.manager.softDelete(Observation, d);
    await save({ remove: [a] });
    expect(await lines()).toEqual([['Endroit', [b, c]]]);
    await save({ name: 'Q' });
    await db.manager.restore(Observation, d);
    expect(await lines()).toEqual([['Endroit', [b, c, d]]]);
    // The one that names it is in the trash: the others are joined again without it.
    await db.manager.softDelete(Observation, b);
    expect(await lines()).toHaveLength(2);
    await save({ link: { from: site, to: place } });
    expect(await lines()).toEqual([['Place', [c, d]]]);
    await db.manager.restore(Observation, b);
    expect(await lines()).toEqual([
      ['Place', expect.arrayContaining([b, c, d])],
    ]);
  });

  it('keeps the order chosen by the user everywhere, around chronicles in the trash', async () => {
    const all: number[] = [];
    for (const name of ['A', 'B', 'C', 'D', 'E'])
      all.push(await chronicle(name));
    const [a, b, c, d, e] = all;
    const p = await service.run((m) =>
      service.create(m, user.id, {
        name: 'P',
        add: [a, b, c, d],
        order: [b, a, c, d],
        session: { reference: a, others: [b] },
      }),
    );
    const ids = (x: { members: { observationId: number }[] }) =>
      x.members.map((r) => r.observationId);
    const read = () => service.run((m) => service.read(m, user.id, p.id));
    /** The order as each way of reading the project gives it. */
    const order = async () => {
      const { project, sources } = await read();
      expect(sources.map((o) => o.id)).toEqual(ids(project));
      const analysis = await service.run((m) =>
        service.analysis(m, user.id, p.id, true),
      );
      expect(ids(analysis.project)).toEqual(ids(project));
      expect(analysis.chronicles.map((o) => o.id)).toEqual(ids(project));
      const listed = await service.list(db.manager, user.id);
      expect(listed.find((x) => x.id === p.id)?.observationIds).toEqual(
        ids(project),
      );
      return ids(project);
    };
    const edit = async (change: object) => {
      const { project } = await read();
      const saved = await service.run((m) =>
        service.update(m, user.id, p.id, project.revision, change),
      );
      // The answer can be edited again without reading the project first.
      expect((await read()).project.revision).toBe(saved.revision);
      return ids(saved);
    };
    expect((await read()).project.revision).toBe(p.revision);
    expect(await order()).toEqual([b, a, c, d]);
    expect(await edit({ order: [d, a, b, c] })).toEqual([d, a, b, c]);
    expect(await order()).toEqual([d, a, b, c]);
    await edit({ name: 'Q' });
    expect(await order()).toEqual([d, a, b, c]);

    await db.manager.softDelete(Observation, a);
    expect(await edit({ order: [c, b, d] })).toEqual([c, b, d]);
    expect(await order()).toEqual([c, b, d]);
    expect(await edit({ add: [e], order: [e, d, c, b] })).toEqual([e, d, c, b]);
    expect(await order()).toEqual([e, d, c, b]);
    await db.manager.restore(Observation, a);
    // Second place, as before.
    expect(await order()).toEqual([e, a, d, c, b]);
    const { project } = await read();
    expect(project.members.map((x) => x.secondOf)).toEqual([
      null,
      null,
      null,
      null,
      a,
    ]);

    const copy = await service.run((m) =>
      service.copy(m, user.id, p.id, project.revision, 'Copie'),
    );
    expect(ids(copy)).toEqual([e, a, d, c, b]);
    const copied = await service.run((m) => service.read(m, user.id, copy.id));
    expect(ids(copied.project)).toEqual([e, a, d, c, b]);

    const text = await service.run((m) => service.exportFile(m, user.id, p.id));
    const names = ['E', 'A', 'D', 'C', 'B'];
    const file = projectFiles.readProjectFile(text);
    expect(file.project.members.map((x) => x.name)).toEqual(names);
    const imported = await service.run((m) =>
      service.importFile(m, user.id, file),
    );
    const back = await service.run((m) =>
      service.read(m, user.id, imported.id),
    );
    expect(back.sources.map((o) => o.name)).toEqual(
      names.map((name) => name + ' (2)'),
    );
    await expect(edit({ order: [a, b] })).rejects.toThrow('PROJECT_INVALID');
    expect(await order()).toEqual([e, a, d, c, b]);
  });

  it('never changes which chronicle counts when the order changes', async () => {
    const ids: number[] = [];
    for (const name of ['A', 'B', 'C']) ids.push(await chronicle(name));
    const [a, b, c] = ids;
    const p = await service.run((m) =>
      service.create(m, user.id, {
        name: 'P',
        add: ids,
        session: { reference: a, others: [b, c] },
      }),
    );
    const members = async () => {
      const { project } = await service.run((m) =>
        service.read(m, user.id, p.id),
      );
      return project.members.map((x) => [x.observationId, x.secondOf]);
    };
    const edit = async (change: object) => {
      const { project } = await service.run((m) =>
        service.read(m, user.id, p.id),
      );
      await service.run((m) =>
        service.update(m, user.id, p.id, project.revision, change),
      );
    };
    await edit({ order: [b, a, c] });
    expect(await members()).toEqual([
      [b, a],
      [a, null],
      [c, a],
    ]);
    await db.manager.softDelete(Observation, a);
    // The replacement stays first: the reference comes back as before.
    await edit({ order: [b, c] });
    await db.manager.restore(Observation, a);
    expect((await members()).map((x) => x[1])).toEqual([a, null, a]);
    // Another coding is placed before it: the replacement keeps counting.
    await db.manager.softDelete(Observation, a);
    await edit({ order: [c, b] });
    expect(await members()).toEqual([
      [c, b],
      [b, null],
    ]);
    await db.manager.restore(Observation, a);
    expect(await members()).toEqual([
      [c, b],
      [a, b],
      [b, null],
    ]);
  });

  it('stores the height of the graphs only when it is not the full one', async () => {
    const a = await chronicle('A');
    const p = await service.run((m) =>
      service.create(m, user.id, { name: 'P', add: [a] }),
    );
    const save = async (scale: number) => {
      const read = () => service.run((m) => service.read(m, user.id, p.id));
      const { project } = await read();
      const display = { ...project.display, scale };
      await service.run((m) =>
        service.update(m, user.id, p.id, project.revision, { display }),
      );
      return (await read()).project.display;
    };
    expect((await save(60)).scale).toBe(60);
    expect(await save(100)).toEqual(p.display);
  });

  it('checks the web export size including project settings and bindings', async () => {
    const a = await chronicle('A');
    const p = await service.run((m) =>
      service.create(m, user.id, { name: 'Étude', add: [a] }),
    );
    const write = () => service.exportFile(db.manager, user.id, p.id);
    const file = await write();
    jest
      .spyOn(projectFiles, 'projectFileMaxBytes')
      .mockReturnValue(Buffer.byteLength(file) - 1);
    await expect(write()).rejects.toEqual(
      new ProjectError('PROJECT_TOO_LARGE'),
    );
  });

  it('names the chronicle when a project cannot be exported', async () => {
    const a = await chronicle('Bonne');
    const b = await chronicle('Cassée');
    const p = await service.run((m) =>
      service.create(m, user.id, { name: 'P', add: [a, b] }),
    );
    await db.manager.update(
      Protocol,
      { observation: { id: b } } as never,
      { items: '{' } as never,
    );
    const error = await service
      .run((m) => service.exportFile(m, user.id, p.id))
      .catch((e) => e);
    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toMatchObject({
      message: 'PROJECT_EXPORT_CHRONICLE',
      chronicle: 'Cassée',
    });
  });

  it('opens a project with an unreadable protocol, flags it and lets it be removed', async () => {
    const a = await chronicle('Bonne');
    const b = await chronicle('Cassée');
    const p = await service.run((m) =>
      service.create(m, user.id, { name: 'P', add: [a, b] }),
    );
    await db.manager.update(
      Protocol,
      { observation: { id: b } } as never,
      { items: '{' } as never,
    );
    const read = await service.run((m) => service.read(m, user.id, p.id));
    expect(read.unreadable).toEqual([b]);
    const analysis = await service.run((m) =>
      service.analysis(m, user.id, p.id, true),
    );
    expect(analysis.unreadable).toEqual([b]);
    expect(analysis.chronicles).toHaveLength(2);
    const after = await service.run((m) =>
      service.update(m, user.id, p.id, read.project.revision, { remove: [b] }),
    );
    expect(after.members.map((x) => x.observationId)).toEqual([a]);
  });

  it('does not count opening a project as an edit', async () => {
    const a = await chronicle('A');
    const b = await chronicle('B');
    const p = await service.run((m) =>
      service.create(m, user.id, { name: 'P', add: [a, b] }),
    );
    await new Promise((r) => setTimeout(r, 5));
    await db.manager.update(
      Protocol,
      { observation: { id: a } } as never,
      {
        items: JSON.stringify(
          cat([
            ['a', 'Lire'],
            ['b', 'Écrire'],
            ['n', 'Ranger'],
          ]),
        ),
      } as never,
    );
    const first = await service.run((m) => service.read(m, user.id, p.id));
    expect(first.project.updatedAt).toBe(p.updatedAt);
    const stored = await service.list(db.manager, user.id);
    expect(stored[0].updatedAt).toBe(p.updatedAt);
  });

  it('lists every chronicle of the account with the same period as in a project', async () => {
    const add = async (
      name: string,
      rows: [R, number, string?, number?][],
      change: Partial<Observation> = {},
    ) => {
      const id = await chronicle(name, BASE, 0);
      await db.manager.update(Observation, id, change as never);
      if (rows.length)
        await db.manager.insert(
          Reading,
          rows.map(([type, t, label = '', sortOrder]) => ({
            observation: { id },
            type,
            name: label,
            sortOrder,
            dateTime: new Date(START + t),
          })) as never,
        );
      return id;
    };
    const { START: go, STOP: end, DATA: data } = R;
    const once: [R, number, string?][] = [
      [go, 0],
      [data, 1, 'Lire'],
      [end, 9000],
    ];
    const ids = [
      await add('Ordinaire', once, { meta: { timeZone: 'America/Montreal' } }),
      await add('Pauses', [
        [go, 0],
        [R.PAUSE_START, 500],
        [R.PAUSE_END, 900],
        [data, 1000, 'Lire'],
        [end, 2000],
      ]),
      await add('Sans début', [
        [data, 250, 'Lire'],
        [data, 750, 'Écrire'],
      ]),
      await add('Hors séance', [
        [data, -500, 'Lire'],
        [go, 0],
        [data, 10, 'Lire'],
        [end, 800],
        [data, 5000, 'Écrire'],
      ]),
      await add('Séances', [
        [go, 0],
        [data, 10, 'Lire'],
        [end, 800],
        [go, 86400000],
        [end, 86400123],
      ]),
      await add('Reprise ouverte', [
        [go, 0],
        [end, 800],
        [go, 900],
        [data, 4000, 'Lire'],
      ]),
      // Same instant: only the position says that the recording goes on.
      await add('Reprise au même instant', [
        [go, 800, '', 3],
        [data, 4000, 'Lire', 4],
        [end, 800, '', 2],
        [go, 0, '', 1],
      ]),
      await add('Chronomètre', once, { mode: ObservationModeEnum.Chronometer }),
      await add('Parcours', once, {
        meta: { chronicleType: 'parcours', entryMode: 'manual' },
      }),
    ];
    const empty = [
      await add('Aucun relevé', []),
      await add('Commentaires', [
        [go, 0],
        [data, 10, '# Pluie'],
        [end, 20],
      ]),
      await add('Tout après la fin', [
        [go, 0],
        [end, 20],
        [data, 30, 'Lire'],
      ]),
    ];
    const broken = await chronicle('Cassée', '{');
    const erased = await add('Relevé effacé', once);
    await db.manager.softDelete(Reading, {
      observation: { id: erased },
      type: end,
    });
    await db.manager.softDelete(Observation, await add('Corbeille', once));
    const other = await db.manager.save(new User({ firstname: 'Bob' }));
    const foreign = await add('Autre compte', once);
    await db.manager.update(Observation, foreign, { user: other } as never);
    const borrowed = await add('Protocole d’un autre compte', once);
    await db.manager.update(
      Protocol,
      { observation: { id: borrowed } } as never,
      { user: other } as never,
    );

    const found = await service.run((m) => service.candidates(m, user.id));
    expect(found.map((o) => o.id)).toEqual([...ids, ...empty, broken, erased]);
    for (const o of found) {
      const row = await db.manager.findOneOrFail(Observation, {
        where: { id: o.id },
        relations: { protocol: true, readings: true },
      });
      const items = o.unreadable ? [] : JSON.parse(row.protocol?.items ?? '[]');
      const full = prepareProjectChronicle(
        { ...row, items },
        row.readings ?? [],
      );
      const { id, name, parcours, startMs, timeZone, elapsed } = full;
      expect(o).toEqual({
        id,
        name,
        parcours,
        startMs,
        timeZone,
        elapsed,
        items: full.items,
        empty: empty.includes(id),
        unreadable: id === broken,
      });
    }
    const named = (name: string) => found.find((o) => o.name === name);
    expect(named('Reprise au même instant')?.elapsed).toBe(4000);
    expect(named('Chronomètre')?.timeZone).toBeNull();
    expect(named('Parcours')?.parcours).toBe(true);
    expect(
      (await service.run((m) => service.candidates(m, other.id))).map(
        (o) => o.id,
      ),
    ).toEqual([foreign]);
    // Choosing never loads the readings themselves.
    expect(JSON.stringify(found)).not.toContain('readings');
  });

  it('refuses a project over the web reading cap, whichever way it is read', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 4; i++) ids.push(await chronicle('C' + i, BASE, 75001));
    const p = await service.run((m) =>
      service.create(m, user.id, { name: 'P', add: ids }),
    );
    for (const read of [
      () => service.analysis(db.manager, user.id, p.id, true),
      () => service.exportFile(db.manager, user.id, p.id),
    ])
      await expect(read()).rejects.toEqual(
        new ProjectError('PROJECT_TOO_MANY_READINGS'),
      );
  }, 60000);
});
