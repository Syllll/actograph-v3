import 'reflect-metadata';
import { ProjectsController } from '../../projects/projects.controller';
import { ProjectsService } from '../../projects/projects.service';
import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  analyzeProject,
  ConditionOperatorEnum,
  createReadingsExchange,
  ObservationModeEnum,
  ObservationType,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
} from '@actograph/core';
import { DataSource } from 'typeorm';
import request = require('supertest');
import { randomUUID } from 'node:crypto';
import { WebMigrations } from '../../../../migrations/postgres';
import { resolve } from 'node:path';
import { AllEntities } from '../../../database/all-entities';
import { User } from '../../users/entities/user.entity';
import { JwtAuthGuard } from '../../users/guards/jwt-auth.guard';
import { UserService } from '../../users/services/user.service';
import { ExchangeController } from '../controllers/exchange.controller';
import { ObservationController } from '../controllers/observation.controller';
import { ProtocolController } from '../controllers/protocol.controller';
import { ReadingController } from '../controllers/reading.controller';
import { StatisticsController } from '../controllers/statistics.controller';
import { ActivityGraph } from '../entities/activity-graph.entity';
import { Observation } from '../entities/observation.entity';
import { Protocol } from '../entities/protocol.entity';
import { Reading } from '../entities/reading.entity';
import { ActivityGraphRepository } from '../repositories/activity-graph.repository';
import { ObservationRepository } from '../repositories/obsavation.repository';
import { ProtocolRepository } from '../repositories/protocol.repository';
import { ReadingRepository } from '../repositories/reading.repository';
import { ActivityGraphService } from './activity-graph.service';
import { ExchangeService } from './exchange.service';
import { ObservationService } from './observation/index.service';
import { ProtocolService } from './protocol/index.service';
import { ReadingService } from './reading.service';
import { StatisticsService } from './statistics.service';

const legacyFixture = resolve(
  __dirname,
  '../../../../../packages/core/src/__tests__/import/fixtures/sample-v3-with-readings.chronic',
);
const reading = {
  name: 'Saisie privée',
  type: ReadingTypeEnum.DATA,
  dateTime: new Date('2026-12-17T09:00:00.123Z'),
};

const postgres = process.env.ACTOGRAPH_PG_TEST === '1';

describe(`web observations with two accounts (${
  postgres ? 'PostgreSQL' : 'SQLite'
})`, () => {
  let schema: string;
  let db: DataSource;
  let app: INestApplication;
  let alice: User;
  let bob: User;
  let observations: ObservationService;
  let exchange: ExchangeService;
  let http: request.SuperTest<request.Test>;
  const originalEnv = process.env;

  beforeEach(async () => {
    process.env = { ...originalEnv };
    delete process.env.DEV_ELECTRON;
    delete process.env.WEB_MAX_OBSERVATIONS_PER_USER;
    if (postgres) {
      if (
        process.env.DB_NAME !== 'actograph_ci' ||
        process.env.DB_HOST !== '127.0.0.1'
      ) {
        throw new Error('Tests require the local actograph_ci database');
      }
      schema = 'observations_' + randomUUID().replace(/-/g, '');
      db = await new DataSource({
        type: 'postgres',
        database: process.env.DB_NAME,
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT),
        username: process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD,
        extra: { options: `-c search_path=${schema}` },
        entities: AllEntities,
        migrations: WebMigrations,
      }).initialize();
      await db.query(`CREATE SCHEMA "${schema}"`);
      await db.runMigrations();
    } else {
      db = await new DataSource({
        type: 'better-sqlite3',
        database: ':memory:',
        synchronize: true,
        entities: AllEntities,
      }).initialize();
    }
    [alice, bob] = await db.manager.save([
      new User({ firstname: 'Alice' }),
      new User({ firstname: 'Bob' }),
    ]);

    const observationRepo = new ObservationRepository(Observation, db.manager);
    const readingRepo = new ReadingRepository(Reading, db.manager);
    const protocols = new ProtocolService(
      new ProtocolRepository(Protocol, db.manager),
    );
    const readings = new ReadingService(readingRepo, {} as ObservationService);
    const graphs = new ActivityGraphService(
      new ActivityGraphRepository(ActivityGraph, db.manager),
    );
    observations = new ObservationService(
      observationRepo,
      protocols,
      graphs,
      readings,
    );
    exchange = new ExchangeService(db);

    const module = await Test.createTestingModule({
      controllers: [
        ProjectsController,
        ExchangeController,
        ReadingController,
        ObservationController,
        ProtocolController,
        StatisticsController,
      ],
      providers: [
        { provide: ProjectsService, useValue: new ProjectsService(db) },
        { provide: UserService, useValue: {} },
        { provide: ObservationService, useValue: observations },
        { provide: ProtocolService, useValue: protocols },
        { provide: ActivityGraphService, useValue: graphs },
        { provide: ReadingService, useValue: readings },
        { provide: ExchangeService, useValue: exchange },
        {
          provide: StatisticsService,
          useValue: new StatisticsService(observationRepo, readingRepo),
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          req.user = { alice, bob }[
            req.headers['x-test-account'] as 'alice' | 'bob'
          ];
          return !!req.user;
        },
      })
      .compile();

    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.listen(0, '127.0.0.1');
    http = request(app.getHttpServer());
  });

  afterEach(async () => {
    process.env = originalEnv;
    jest.restoreAllMocks();
    await app?.close();
    if (db?.isInitialized) {
      try {
        if (postgres) await db.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        await db.destroy();
      }
    }
  });

  function chronicle(user: User, name = 'Chronique privée') {
    return observations.create({
      userId: user.id,
      name,
      protocol: {
        categories: [
          { name: 'Posture', observables: [{ name: reading.name }] },
        ],
      },
      readings: [reading],
      activityGraph: {},
    });
  }

  function count(user: User) {
    return db.manager.countBy(Observation, { user: { id: user.id } });
  }

  function upload(contents: Buffer, account = 'alice') {
    return http
      .post('/observations/import')
      .set('x-test-account', account)
      .attach('file', contents, 'copie.jchronic');
  }

  if (postgres) {
    it('seeds complete examples once across concurrent startups and copies them for two owners', async () => {
      const initialize = () =>
        observations.example.checkExampleAndRecreateItIfNeeded();
      await Promise.all([initialize(), initialize()]);
      expect(
        await db.manager.countBy(Observation, {
          type: ObservationType.Example,
        }),
      ).toBe(3);
      const copies = await Promise.all(
        [alice, bob].map((owner) =>
          observations.example.cloneExampleObservation(
            owner.id,
            'faire-le-cafe',
          ),
        ),
      );
      for (const [index, copy] of copies.entries()) {
        const saved = await db.manager.findOneOrFail(Observation, {
          where: { id: copy.id, user: { id: [alice, bob][index].id } },
          relations: ['readings', 'protocol', 'activityGraph'],
        });
        expect(saved.readings).toHaveLength(13);
        expect(JSON.parse(saved.protocol?.items ?? '[]')).toHaveLength(3);
        expect(saved.activityGraph).toBeDefined();
      }
    });

    it('lets another account write while one quota row is locked', async () => {
      const session = db.createQueryRunner();
      await session.startTransaction();
      try {
        await session.manager.findOneOrFail(User, {
          where: { id: alice.id },
          lock: { mode: 'pessimistic_write' },
        });
        const other = await chronicle(bob);
        expect(other.id).toBeDefined();
        expect(await count(alice)).toBe(0);
      } finally {
        await session.rollbackTransaction();
        await session.release();
      }
    });
  }

  it('isolates projects, rejects stale writes and keeps links through the trash', async () => {
    const a = await chronicle(alice),
      b = await chronicle(alice),
      foreign = await chronicle(bob);
    const post = (add: number[]) =>
      http
        .post('/projects')
        .set('x-test-account', 'alice')
        .send({ name: 'Étude', add });
    await post([a.id, foreign.id]).expect(404);
    await post([a.id, a.id]).expect(400);
    const { body: p } = await post([a.id, b.id]).expect(201);
    const path = '/projects/' + p.id;
    const get = (url: string, account = 'alice') =>
      http.get(url).set('x-test-account', account);
    for (const url of [
      path,
      path + '/analysis',
      path + '/export',
      '/projects/observation/' + a.id,
    ])
      await get(url, 'bob').expect(404);
    await get('/projects', 'bob').expect(200, []);
    expect(
      (await get('/projects/observation/' + a.id)).body[0].observationIds,
    ).toEqual([a.id, b.id]);
    const patch = (edit: object, revision = p.revision) =>
      http.patch(path).set('x-test-account', 'alice').send({ revision, edit });
    await patch({ add: [foreign.id] }).expect(404);
    await patch({
      assignments: [
        { observationId: b.id, secondOf: a.id },
        { observationId: a.id, secondOf: b.id },
      ],
    }).expect(400);
    await patch({ links: {} }).expect(400);
    await patch({ criteria: [null] }).expect(400);
    await http.get('/projects/candidates').expect(403);
    const candidates = async (account: string) =>
      (await get('/projects/candidates', account).expect(200)).body.map(
        (o: { id: number }) => o.id,
      );
    expect(await candidates('alice')).toEqual([a.id, b.id]);
    expect(await candidates('bob')).toEqual([foreign.id]);
    const edit = { assignments: [{ observationId: b.id, secondOf: a.id }] };
    const results = await Promise.all([patch(edit), patch(edit)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    await http
      .delete('/observations/' + a.id)
      .set('x-test-account', 'alice')
      .expect(200);
    const visible = (await get(path)).body.project;
    expect(visible.members).toMatchObject([
      { observationId: b.id, secondOf: null },
    ]);
    expect((await get('/projects')).body[0].observationIds).toEqual([b.id]);
    await patch({ name: 'Suite' }, visible.revision).expect(200);
    await db.manager.restore(Observation, a.id);
    await db.manager.restore(Protocol, { observation: { id: a.id } });
    const restored = (await get(path)).body.project;
    expect(restored.members[1].secondOf).toBe(a.id);
    const copy = (
      await http
        .post(path + '/copy')
        .set('x-test-account', 'alice')
        .send({ name: 'Copie', revision: restored.revision })
        .expect(201)
    ).body;
    expect(copy.members).toEqual(restored.members);
    await http
      .delete(path)
      .set('x-test-account', 'alice')
      .send({ revision: restored.revision })
      .expect(200);
    expect(await count(alice)).toBe(2);
    expect((await get('/projects')).body).toHaveLength(1);
  });

  it('follows renamed items and new readings, but never enrolls copies or merges', async () => {
    const session = (name: string, offset: number) =>
      observations.create({
        userId: alice.id,
        name,
        mode: ObservationModeEnum.Calendar,
        protocol: {
          categories: [
            { name: 'Posture', observables: [{ name: reading.name }] },
          ],
        },
        readings: [
          ReadingTypeEnum.START,
          ReadingTypeEnum.DATA,
          ReadingTypeEnum.STOP,
        ].map((type, i) => ({
          type,
          name: i === 1 ? reading.name : '',
          dateTime: new Date(+reading.dateTime + offset + i * 1000),
        })),
      });
    const first = await session('A', 0);
    const second = await session('B', 10000);
    const service = app.get(ProjectsService);
    const p = await service.run((m) =>
      service.create(m, alice.id, {
        name: 'Comparaison',
        add: [first.id, second.id],
      }),
    );
    const clone = await observations.clone(first.id, alice.id);
    const merged = await observations.merge({
      userId: alice.id,
      sourceObservationId1: first.id,
      sourceObservationId2: second.id,
      name: 'Fusion',
    });
    for (const id of [clone.id, merged.id])
      expect(await service.run((m) => service.list(m, alice.id, id))).toEqual(
        [],
      );
    const twice = await service.run((m) =>
      service.create(m, alice.id, { name: 'X', add: [first.id, merged.id] }),
    );
    const analysis = await service.run((m) =>
      service.analysis(m, alice.id, twice.id),
    );
    expect(analysis.duplicates).toEqual([
      { sourceId: first.id, mergedId: merged.id, kind: 'inside' },
    ]);
    // Same figures without reading everything, on this database too.
    const candidates = await service.run((m) =>
      service.candidates(m, alice.id),
    );
    for (const o of analysis.chronicles)
      expect(candidates.find((c) => c.id === o.id)).toMatchObject({
        startMs: o.startMs,
        elapsed: o.elapsed,
        timeZone: o.timeZone,
        items: o.items,
        empty: false,
        unreadable: false,
      });
    await service.run((m) =>
      service.remove(m, alice.id, twice.id, twice.revision),
    );

    const observation = { id: first.id };
    const protocol = await db.manager.findOneByOrFail(Protocol, {
      observation,
    });
    const items = JSON.parse(protocol.items);
    items[0].children[0].name = 'Assis';
    await db.manager.update(Protocol, protocol.id, {
      items: JSON.stringify(items),
    });
    await db.manager.update(Observation, first.id, { name: 'Matin' });
    await db.manager.update(
      Reading,
      { observation, type: ReadingTypeEnum.DATA },
      { name: 'Assis' },
    );
    await db.manager.update(
      Reading,
      { observation, type: ReadingTypeEnum.STOP },
      { dateTime: new Date(+reading.dateTime + 5000) },
    );
    const { project, chronicles } = await service.run((m) =>
      service.analysis(m, alice.id, p.id),
    );
    expect(project.revision).not.toEqual(p.revision);
    expect(project.members).toEqual(p.members);
    const view = analyzeProject(project, chronicles);
    expect(view.lines).toHaveLength(1);
    expect(view.rows[0].source.name).toBe('Matin');
    expect(view.rows[0].metrics[view.lines[0].code].onDuration).toBe(4000);
    expect(view.lines[0].shares[0].mean).toBe(65);
  });

  it('imports all chronicles with fresh identities, exact quota and identical statistics', async () => {
    const ids = [];
    for (const name of ['Un', 'Deux']) {
      const o = await observations.create({
        userId: alice.id,
        name,
        protocol: {
          categories: [
            { name: 'Posture', observables: [{ name: reading.name }] },
          ],
        },
        readings: [
          { ...reading, type: ReadingTypeEnum.START },
          reading,
          {
            ...reading,
            type: ReadingTypeEnum.STOP,
            dateTime: new Date(+reading.dateTime + 60000),
          },
        ],
      });
      ids.push(o.id);
    }
    const p = (
      await http
        .post('/projects')
        .set('x-test-account', 'alice')
        .send({
          name: 'Comparaison',
          add: ids,
          criteria: [
            {
              id: 'm',
              name: 'Moment',
              values: [
                { id: 'a', name: 'Avant' },
                { id: 'b', name: 'Après' },
              ],
            },
          ],
          groupBy: 'm',
          assignments: ids.map((observationId, i) => ({
            observationId,
            values: { m: i ? 'b' : 'a' },
          })),
        })
        .expect(201)
    ).body;
    const analysis = async (id: number, account: string) => {
      const { body } = await http
        .get('/projects/' + id + '/analysis')
        .set('x-test-account', account)
        .expect(200);
      return analyzeProject(body.project, body.chronicles);
    };
    const before = await analysis(p.id, 'alice');
    expect(before.rows[0].duration).toBe(60000);
    expect(before.lines[0].shares[0].mean).toBe(100);
    const file = (
      await http
        .get('/projects/' + p.id + '/export')
        .set('x-test-account', 'alice')
        .expect(200)
    ).body;
    const uploadProject = (data: unknown) =>
      http
        .post('/projects/import')
        .set('x-test-account', 'bob')
        .attach('file', Buffer.from(JSON.stringify(data)), 'test.jproject');
    process.env.WEB_MAX_OBSERVATIONS_PER_USER = '1';
    await uploadProject(file).expect(403);
    expect(await count(bob)).toBe(0);
    process.env.WEB_MAX_OBSERVATIONS_PER_USER = '2';
    await uploadProject({ ...file, version: 2 }).expect(400);
    // A failure on the second insert must roll back even the first protocol and readings.
    await db.query(
      postgres
        ? "ALTER TABLE observations ADD CONSTRAINT project_reject_second CHECK (name <> 'Deux') NOT VALID"
        : "CREATE TRIGGER project_reject_second BEFORE INSERT ON observations WHEN NEW.name='Deux' BEGIN SELECT RAISE(ABORT,'rollback'); END",
    );
    await uploadProject(file).expect(500);
    expect(await count(bob)).toBe(0);
    expect(await db.manager.count(Protocol)).toBe(2);
    expect(await db.manager.count(Reading)).toBe(6);
    await db.query(
      postgres
        ? 'ALTER TABLE observations DROP CONSTRAINT project_reject_second'
        : 'DROP TRIGGER project_reject_second',
    );
    const imported = (await uploadProject(file).expect(201)).body;
    expect(await count(bob)).toBe(2);
    expect(imported.members[0].observationId).not.toBe(ids[0]);
    expect(imported.members[0].bindings[0][0]).not.toBe(
      p.members[0].bindings[0][0],
    );
    const after = await analysis(imported.id, 'bob');
    expect(after.general).toEqual(before.general);
    expect(after.rows.map((o) => o.metrics)).toEqual(
      before.rows.map((o) => o.metrics),
    );
  });

  it('creates exactly the 300th chronicle when two requests compete for one slot', async () => {
    await db.manager.insert(
      Observation,
      Array.from({ length: 299 }, (_, i) => ({
        name: `Chronique ${i}`,
        user: { id: alice.id },
      })),
    );
    const create = (name: string, account = 'alice') =>
      http.post('/observations').set('x-test-account', account).send({ name });
    const results = await Promise.all([create('Une'), create('Deux')]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 403]);
    expect(results.find(({ status }) => status === 403)?.body).toMatchObject({
      statusCode: 403,
      code: 'OBSERVATION_QUOTA_EXCEEDED',
      limit: 300,
    });
    expect(await count(alice)).toBe(300);
    expect(await db.manager.count(Protocol)).toBe(1);
    expect(await db.manager.count(ActivityGraph)).toBe(1);

    await create('Libre', 'bob').expect(201);
    expect(await count(bob)).toBe(1);
    const created = results.find(({ status }) => status === 201)?.body;
    await http
      .delete(`/observations/${created.id}`)
      .set('x-test-account', 'alice')
      .expect(200);
    await create('Place libérée').expect(201);
    expect(await count(alice)).toBe(300);
  });

  it('treats punctuation in chronicle names literally when making copies', async () => {
    const first = await chronicle(alice, 'Travail [atelier');
    await chronicle(alice, 'Travail autre');
    const copy = await observations.clone(first.id, alice.id);
    expect(copy.name).toBe('Travail [atelier (2)');
  });

  it('enforces quota for copies, both example routes, merges and replacement backups', async () => {
    const first = await chronicle(alice);
    const second = await chronicle(alice, 'Source 2');
    const template = await db.manager.save(
      db.manager.create(Observation, {
        name: 'Exemple',
        type: ObservationType.Example,
        exampleKey: 'default',
      }),
    );
    const archive = await observations.export.exportObservation(
      first.id,
      alice.id,
    );
    process.env.WEB_MAX_OBSERVATIONS_PER_USER = '2';

    expect(
      (await upload(Buffer.from(JSON.stringify(archive))).expect(403)).body
        .code,
    ).toBe('OBSERVATION_QUOTA_EXCEEDED');
    await http
      .post('/observations/clone-example')
      .set('x-test-account', 'alice')
      .expect(403);
    await http
      .post('/observations/clone-example/default')
      .set('x-test-account', 'alice')
      .expect(403);
    await http
      .post('/observations/merge')
      .set('x-test-account', 'alice')
      .send({
        sourceObservationId1: first.id,
        sourceObservationId2: second.id,
        name: 'Fusion',
      })
      .expect(403);

    const exchangeRoute = `/observations/${first.id}/exchange`;
    const before = await exchange.snapshot(first.id, alice.id);
    const replacement = {
      kind: 'readings',
      mode: 'replace',
      document: createReadingsExchange(
        [{ ...reading, type: ReadingTypeEnum.START, name: '' }],
        ObservationModeEnum.Calendar,
      ),
      revision: before.revision,
      confirmReplace: true,
    };
    expect(
      (
        await http
          .post(`${exchangeRoute}/apply`)
          .set('x-test-account', 'alice')
          .send(replacement)
          .expect(403)
      ).body.code,
    ).toBe('OBSERVATION_QUOTA_EXCEEDED');
    expect(await exchange.snapshot(first.id, alice.id)).toEqual(before);
    expect(await count(alice)).toBe(2);

    const clone = await http
      .post('/observations/clone-example')
      .set('x-test-account', 'bob')
      .expect(201);
    expect(clone.body).toMatchObject({
      name: 'Exemple',
      type: ObservationType.Normal,
      exampleKey: null,
    });
    expect(clone.body.id).not.toBe(template.id);

    process.env.WEB_MAX_OBSERVATIONS_PER_USER = '3';
    await http
      .post(`${exchangeRoute}/apply`)
      .set('x-test-account', 'alice')
      .send(replacement)
      .expect(201);
    expect(await count(alice)).toBe(3);
  });

  it('rolls back a file import after persisting the observation and protocol', async () => {
    const first = await chronicle(alice);
    const content = await observations.export.exportObservation(
      first.id,
      alice.id,
    );
    const archive = Buffer.from(JSON.stringify(content));
    await db.query(
      postgres
        ? 'ALTER TABLE readings ADD CONSTRAINT reject_import_reading CHECK (false) NOT VALID'
        : `
      CREATE TRIGGER reject_import_reading
      BEFORE INSERT ON readings
      BEGIN
        SELECT RAISE(ABORT, 'test import failure');
      END
    `,
    );

    await upload(archive, 'bob').expect(500);
    await db.query(
      postgres
        ? 'ALTER TABLE readings DROP CONSTRAINT reject_import_reading'
        : 'DROP TRIGGER reject_import_reading',
    );
    expect(await count(bob)).toBe(0);
    expect(await db.manager.count(Protocol)).toBe(1);
    expect(await db.manager.count(Reading)).toBe(1);

    const imported = await upload(archive, 'bob').expect(201);
    expect(imported.body.name).toBe(first.name);
    const exportedCopy = await observations.export.exportObservation(
      imported.body.id,
      bob.id,
    );
    expect(exportedCopy.protocol).toEqual(content.protocol);
    expect(exportedCopy.readings).toEqual(content.readings);

    const legacy = await http
      .post('/observations/import')
      .set('x-test-account', 'bob')
      .query({ timeZone: 'Europe/Paris' })
      .attach('file', legacyFixture)
      .expect(201);
    expect(legacy.body.meta).toMatchObject({ timeZone: 'Europe/Paris' });
    expect(
      await db.manager.findOneBy(Observation, {
        id: legacy.body.id,
        user: { id: bob.id },
      }),
    ).not.toBeNull();
    expect(
      await db.manager.countBy(Reading, {
        observation: { id: legacy.body.id },
      }),
    ).toBeGreaterThan(0);
    // 11 h 12 à l'horloge de Paris, même lu par un serveur en UTC.
    const [firstReading] = await db.manager.find(Reading, {
      where: { observation: { id: legacy.body.id } },
      order: { dateTime: 'ASC' },
      take: 1,
    });
    expect(firstReading.dateTime.toISOString()).toBe(
      '2019-09-25T09:12:28.718Z',
    );
  });

  it('rejects overlarge uploads and multiple files before processing an import', async () => {
    await upload(Buffer.alloc(25 * 1024 * 1024 + 1)).expect(413);
    await upload(Buffer.from('{}'))
      .attach('file', Buffer.from('{}'), 'second.jchronic')
      .expect(400);
    expect(await count(alice)).toBe(0);
  });

  it('isolates private IDs, lists, protocol, readings, exchange and statistics', async () => {
    const first = await chronicle(alice);
    const second = await chronicle(bob, 'Autre chronique');
    const detail = `/observations/${first.id}`;
    const readingsRoute = '/observations/readings';
    const protocolsRoute = '/observations/protocols';
    const protocol = await db.manager.findOneByOrFail(Protocol, {
      observation: { id: first.id },
    });
    const categoryId = JSON.parse(protocol.items)[0].id;
    const privateReading = await db.manager.findOneByOrFail(Reading, {
      observation: { id: first.id },
    });
    const submittedReading = {
      ...reading,
      id: privateReading.id,
      name: 'Modifié',
    };

    for (const [user, own] of [
      ['alice', first],
      ['bob', second],
    ] as const) {
      const each = (route: string) =>
        http.get(route).set('x-test-account', user).expect(200);
      expect(
        (await each('/observations')).body.map(({ id }: Observation) => id),
      ).toEqual([own.id]);
      expect(
        (await each('/observations/paginate')).body.results.map(
          ({ id }: Observation) => id,
        ),
      ).toEqual([own.id]);
      expect(
        (await each(`${protocolsRoute}/paginate`)).body.results.map(
          ({ observation }: { observation: Observation }) => observation.id,
        ),
      ).toEqual([own.id]);
      await each(`/observations/${own.id}/export`);
      await each(`/observations/${own.id}/statistics/general`);
      await each(`${readingsRoute}/paginate?observationId=${own.id}`);
      await each(`${protocolsRoute}/from-observation/${own.id}`);
    }

    for (const route of ['/observations', protocolsRoute, readingsRoute]) {
      await http
        .get(`${route}/paginate`)
        .set('x-test-account', 'alice')
        .query({ observationId: first.id, orderBy: 'unknownField' })
        .expect(400);
    }

    const exchangeInput = {
      kind: 'readings',
      mode: 'add',
      document: createReadingsExchange([reading], ObservationModeEnum.Calendar),
    };
    const denied = [
      http.get(detail),
      http.get(`${detail}/export`),
      http.patch(detail).send({ name: 'Modifiée' }),
      http.delete(detail),
      http.get(`${detail}/statistics/general`),
      http.get(`${detail}/statistics/category/${categoryId}`),
      http.post(`${detail}/statistics/conditional`).send({
        conditionGroups: [],
        groupOperator: ConditionOperatorEnum.AND,
        targetCategoryId: categoryId,
      }),
      http.get(`${readingsRoute}/paginate?observationId=${first.id}`),
      http.get(`${protocolsRoute}/from-observation/${first.id}`),
      http.get(
        `${protocolsRoute}/item/${protocol.id}/${categoryId}/graph-preferences`,
      ),
      http
        .patch(
          `${protocolsRoute}/item/${protocol.id}/${categoryId}/graph-preferences`,
        )
        .send({ visible: false }),
      http.delete(`${protocolsRoute}/item/${protocol.id}/${categoryId}`),
      http.patch(`${protocolsRoute}/item/${categoryId}`).send({
        id: categoryId,
        protocolId: protocol.id,
        type: ProtocolItemTypeEnum.Category,
        name: 'Modifié',
      }),
      http.post(`${protocolsRoute}/item`).send({
        protocolId: protocol.id,
        type: ProtocolItemTypeEnum.Category,
        name: 'Ajout',
      }),
      http.post(`${protocolsRoute}/clone`).send({
        sourceObservationId: first.id,
        targetObservationId: second.id,
      }),
      http.post(`${protocolsRoute}/clone`).send({
        sourceObservationId: second.id,
        targetObservationId: first.id,
      }),
      http
        .post(readingsRoute)
        .send({ observationId: first.id, readings: [reading] }),
      http
        .patch(readingsRoute)
        .send({ observationId: first.id, readings: [submittedReading] }),
      http
        .patch(readingsRoute)
        .send({ observationId: second.id, readings: [submittedReading] }),
      http
        .post(`${readingsRoute}/delete`)
        .send({ observationId: first.id, ids: [privateReading.id] }),
      http
        .post(`${readingsRoute}/delete`)
        .send({ observationId: second.id, ids: [privateReading.id] }),
      http.get(`${detail}/exchange`),
      http.post(`${detail}/exchange/preview`).send(exchangeInput),
      http
        .post(`${detail}/exchange/apply`)
        .send({ ...exchangeInput, revision: '0'.repeat(64) }),
      http
        .post(`${detail}/exchange/legacy-protocol`)
        .attach('file', legacyFixture),
      http.post('/observations/merge').send({
        sourceObservationId1: first.id,
        sourceObservationId2: second.id,
        name: 'Fusion',
      }),
    ];
    for (const attempt of denied) {
      const response = await attempt.set('x-test-account', 'bob');
      expect({
        path: attempt.url,
        status: response.status,
      }).toEqual({ path: attempt.url, status: 404 });
    }
    await expect(observations.clone(first.id, bob.id)).rejects.toMatchObject({
      status: 404,
    });
    expect(await count(alice)).toBe(1);
    expect(await count(bob)).toBe(1);
    expect(
      await db.manager.findOneBy(Observation, { id: first.id }),
    ).toMatchObject({ name: first.name });
    expect(
      await db.manager.findOneBy(Protocol, { id: protocol.id }),
    ).toMatchObject({ items: protocol.items });
    expect(
      await db.manager.findOneBy(Reading, { id: privateReading.id }),
    ).toMatchObject({ name: reading.name });
  });

  it('rechecks ownership for standalone protocol copies, even when called outside HTTP', async () => {
    const source = await chronicle(alice);
    const target = await chronicle(alice);
    const other = await chronicle(bob);
    const protocol = await db.manager.findOneByOrFail(Protocol, {
      observation: { id: source.id },
    });
    const copy = (user: User, destination: Observation) =>
      app.get(ProtocolService).clone({
        protocolId: protocol.id,
        observationIdToCopyTo: destination.id,
        newUserId: user.id,
      });
    await expect(copy(bob, other)).rejects.toMatchObject({ status: 404 });
    await expect(copy(alice, other)).rejects.toMatchObject({ status: 404 });
    await expect(copy(alice, target)).resolves.toMatchObject({
      items: protocol.items,
    });
  });

  it('paginates tied readings and preserves large numeric positions across HTTP', async () => {
    const { id } = await chronicle(alice);
    await chronicle(bob);
    const route = '/observations/readings';
    const rows = [
      { ...reading, name: 'Dernier', sortOrder: 3000000000, tempId: 'last' },
      { ...reading, name: 'Premier', sortOrder: 0, tempId: 'first' },
    ];
    const send = () =>
      http
        .post(route)
        .set('x-test-account', 'alice')
        .send({ observationId: id, readings: rows })
        .expect(201);
    const [first, retry] = await Promise.all([send(), send()]);
    expect(first.body.map((row: Reading) => row.id)).toEqual(
      retry.body.map((row: Reading) => row.id),
    );
    const results = [];
    for (const offset of [0, 1, 2]) {
      const page = await http
        .get(route + '/paginate')
        .set('x-test-account', 'alice')
        .query({
          observationId: id,
          orderBy: 'dateTime',
          order: 'ASC',
          limit: 1,
          offset,
        })
        .expect(200);
      expect(page.body.count).toBe(3);
      results.push(page.body.results[0]);
    }
    expect(results.map(({ name, sortOrder }) => [name, sortOrder])).toEqual([
      ['Premier', 0],
      [reading.name, null],
      ['Dernier', 3000000000],
    ]);
    const copied = await observations.clone(id, alice.id);
    const archive = await observations.export.exportObservation(
      copied.id,
      alice.id,
    );
    expect(archive.readings?.map(({ name }) => name)).toEqual(
      results.map((row) => row.name),
    );
  });

  it('rolls back a multi-chunk deletion when a later row belongs to another account', async () => {
    const owner = await chronicle(alice);
    const other = await chronicle(bob);
    const foreign = await db.manager.findOneByOrFail(Reading, {
      observation: { id: other.id },
    });
    const batch = await app.get(ReadingService).createMany(
      Array.from({ length: 501 }, (_, i) => ({
        ...reading,
        observationId: owner.id,
        tempId: String(i),
      })),
    );
    const ids = batch.map(({ id }) => id);
    const remove = (ids: number[]) =>
      http
        .post('/observations/readings/delete')
        .set('x-test-account', 'alice')
        .send({ observationId: owner.id, ids });
    await remove([...ids, foreign.id]).expect(404);
    expect(await db.manager.count(Reading)).toBe(503);
    await remove(ids).expect(201);
    expect(await db.manager.count(Reading)).toBe(2);
  });

  it('rejects out-of-range and fractional IDs in request bodies before a query', async () => {
    for (const id of [-1, 1.5, 2147483648]) {
      await http
        .post('/observations/readings')
        .set('x-test-account', 'alice')
        .send({ observationId: id, readings: [reading] })
        .expect(400);
      await http
        .post('/observations/merge')
        .set('x-test-account', 'alice')
        .send({
          sourceObservationId1: id,
          sourceObservationId2: 1,
          name: 'Fusion',
        })
        .expect(400);
      await http
        .post('/observations/protocols/clone')
        .set('x-test-account', 'alice')
        .send({ sourceObservationId: id, targetObservationId: 1 })
        .expect(400);
    }
  });

  it('filters by owner and literal name without treating a relation as a sort column', async () => {
    const first = await chronicle(alice, 'Atelier_1');
    await chronicle(alice, 'Atelier 1');
    await chronicle(bob, 'Atelier_1');
    const page = () =>
      http.get('/observations/paginate').set('x-test-account', 'alice');
    const result = await page()
      .query({ searchString: 'atelier_1', orderBy: 'name' })
      .expect(200);
    expect(result.body.count).toBe(1);
    expect(result.body.results[0].id).toBe(first.id);
    await page().query({ orderBy: 'user' }).expect(400);
  });

  it('merges concurrent metadata patches against the latest observation state', async () => {
    const { id } = await chronicle(alice);
    const route = `/observations/${id}`;
    const patch = (meta: Record<string, unknown>) =>
      http
        .patch(route)
        .set('x-test-account', 'alice')
        .send({ meta })
        .expect(200);
    await patch({ entryMode: 'manual' });

    // Make both requests reach the service before either can write to SQLite.
    const update = observations.update.bind(observations);
    let arrived = 0;
    let proceed: () => void = () => undefined;
    const bothArrived = new Promise<void>((resolve) => {
      proceed = resolve;
    });
    jest.spyOn(observations, 'update').mockImplementation(async (...args) => {
      if (++arrived === 2) proceed();
      await bothArrived;
      return update(...args);
    });

    try {
      await Promise.all([
        patch({ uiScale: 1.2 }),
        patch({ xAxisFontSize: 18 }),
      ]);
    } finally {
      proceed();
    }
    const current = await db.manager.findOneByOrFail(Observation, { id });
    expect(current.meta).toEqual({
      entryMode: 'manual',
      uiScale: 1.2,
      xAxisFontSize: 18,
    });
  });

  it('retains the desktop behavior when the web quota is configured', async () => {
    process.env.DEV_ELECTRON = 'true';
    process.env.WEB_MAX_OBSERVATIONS_PER_USER = '1';
    await chronicle(alice, 'Bureau 1');
    await chronicle(alice, 'Bureau 2');
    expect(await count(alice)).toBe(2);
  });
});
