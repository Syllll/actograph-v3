import 'reflect-metadata';
import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ProjectError } from '@actograph/core';
import { request as httpRequest } from 'node:http';
import { DataSource } from 'typeorm';
import request = require('supertest');
import { AllEntities } from '../../database/all-entities';
import { Observation } from '../observations/entities/observation.entity';
import { Protocol } from '../observations/entities/protocol.entity';
import { Reading } from '../observations/entities/reading.entity';
import { User } from '../users/entities/user.entity';
import { JwtAuthGuard } from '../users/guards/jwt-auth.guard';
import { UserService } from '../users/services/user.service';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { assertReadings, importGate } from './upload/project-upload';

const START = Date.parse('2026-03-02T08:00:00Z');
const items = [
  {
    id: 'c',
    type: 'category',
    name: 'Activité',
    action: 'continuous',
    children: [
      { id: 'a', type: 'observable', name: 'Lire' },
      { id: 'b', type: 'observable', name: 'Écrire' },
    ],
  },
];

describe('project import on the web', () => {
  const env = process.env;
  let db: DataSource;
  let app: INestApplication;
  let service: ProjectsService;
  let user: User;
  let file: Buffer;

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
    const ids: number[] = [];
    for (const name of ['Une', 'Deux']) {
      const o = await db.manager.save(
        Observation,
        db.manager.create(Observation, { name, user: { id: user.id } }),
      );
      await db.manager.insert(Protocol, {
        observation: { id: o.id },
        name: 'P',
        items: JSON.stringify(items),
      });
      await db.manager.insert(
        Reading,
        [
          [0, 'start', ''],
          [0, 'data', 'Lire'],
          [5, 'data', 'Écrire'],
          [10, 'stop', ''],
        ].map(([t, type, n]) => ({
          observation: { id: o.id },
          type,
          name: n,
          dateTime: new Date(START + Number(t) * 1000),
        })) as never,
      );
      ids.push(o.id);
    }
    const project = await service.run((m) =>
      service.create(m, user.id, { name: 'Projet', add: ids }),
    );
    file = Buffer.from(
      await service.run((m) => service.exportFile(m, user.id, project.id)),
    );
    const module = await Test.createTestingModule({
      controllers: [ProjectsController],
      providers: [
        { provide: ProjectsService, useValue: service },
        { provide: UserService, useValue: {} },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          context.switchToHttp().getRequest().user = user;
          return true;
        },
      })
      .compile();
    app = module.createNestApplication({ logger: false });
    await app.init();
    importGate.busy = false;
  });
  afterEach(async () => {
    await app.close();
    await db.destroy();
    process.env = env;
    jest.restoreAllMocks();
  });

  const upload = () =>
    request(app.getHttpServer())
      .post('/projects/import')
      .attach('file', file, 'p.jproject');

  it('accepts only one import at a time and frees the place afterwards', async () => {
    let finish!: () => void;
    const pause = new Promise<void>((resolve) => (finish = resolve));
    const original = service.importFile.bind(service);
    jest.spyOn(service, 'importFile').mockImplementation(async (...args) => {
      await pause;
      return original(...args);
    });
    const first = upload().then((r) => r);
    while (!importGate.busy) await new Promise((r) => setTimeout(r, 5));
    const second = await upload();
    expect(second.status).toBe(429);
    expect(second.body.message).toBe('PROJECT_IMPORT_BUSY');
    finish();
    const done = await first;
    expect(done.status).toBe(201);
    expect(done.body.chroniclesCreated).toBe(2);
    expect(importGate.busy).toBe(false);
    expect((await upload()).status).toBe(201);
  });

  it('frees the place after an error and after a cut connection', async () => {
    const bad = await request(app.getHttpServer())
      .post('/projects/import')
      .attach('file', Buffer.from('[{},{}]'), 'p.jproject');
    expect(bad.status).toBe(400);
    expect(importGate.busy).toBe(false);
    const wrongName = await request(app.getHttpServer())
      .post('/projects/import')
      .attach('file', file, 'p.txt');
    expect(wrongName.status).toBe(400);
    expect(importGate.busy).toBe(false);

    await app.listen(0);
    const { port } = app.getHttpServer().address();
    await new Promise<void>((resolve) => {
      const boundary = 'x';
      const req = httpRequest(
        {
          port,
          method: 'POST',
          path: '/projects/import',
          headers: {
            'content-type': 'multipart/form-data; boundary=' + boundary,
            'content-length': 100000,
          },
        },
        () => undefined,
      );
      req.on('error', () => undefined);
      req.write(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="p.jproject"\r\n\r\n{"format"`,
      );
      const wait = setInterval(() => {
        if (!importGate.busy) return;
        clearInterval(wait);
        req.destroy();
        resolve();
      }, 5);
    });
    for (let i = 0; i < 100 && importGate.busy; i++)
      await new Promise((r) => setTimeout(r, 10));
    expect(importGate.busy).toBe(false);
  });

  it('names the new project like the chronicles when it already exists', async () => {
    const first = (await upload()).body;
    const second = (await upload()).body;
    expect(first.name).toBe('Projet (2)');
    expect(second.name).toBe('Projet (3)');
    expect(second.chroniclesCreated).toBe(2);
    expect(
      (await db.manager.find(Observation)).map((o) => o.name).sort(),
    ).toEqual(['Deux', 'Deux (2)', 'Deux (3)', 'Une', 'Une (2)', 'Une (3)']);
  });

  it('refuses a file over the web limit and too many readings before any insertion', async () => {
    const big = Buffer.alloc(25 * 1024 * 1024 + 1, 0x20);
    const tooBig = await request(app.getHttpServer())
      .post('/projects/import')
      .attach('file', big, 'p.jproject');
    expect(tooBig.status).toBe(413);
    expect(importGate.busy).toBe(false);
    const crowd = {
      chronicles: [{ readings: new Array(300001) }],
    } as never;
    expect(() => assertReadings(crowd)).toThrow('PROJECT_TOO_MANY_READINGS');
    const before = await db.manager.count(Observation);
    await expect(
      db.transaction((m) => service.importFile(m, user.id, crowd)),
    ).rejects.toEqual(new ProjectError('PROJECT_TOO_MANY_READINGS'));
    expect(await db.manager.count(Observation)).toBe(before);
  });

  it('refuses a small file that would unfold into millions of objects', async () => {
    const crowd = Buffer.from(
      '{"chronicles":[' + new Array(3_100_000).fill('{}').join(',') + ']}',
    );
    const answer = await request(app.getHttpServer())
      .post('/projects/import')
      .attach('file', crowd, 'p.jproject');
    expect(answer.status).toBe(400);
    expect(answer.body.message).toBe('PROJECT_TOO_MANY_READINGS');
    expect(importGate.busy).toBe(false);
  });

  it('does not limit simultaneous imports on the desktop', async () => {
    process.env.DEV_ELECTRON = 'true';
    const [one, two] = await Promise.all([upload(), upload()]);
    expect([one.status, two.status]).toEqual([201, 201]);
  });
});
