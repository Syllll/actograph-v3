import 'reflect-metadata';
import { ProjectError } from '@actograph/core';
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
