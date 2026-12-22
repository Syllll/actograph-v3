import 'reflect-metadata';
import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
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
        ExchangeController,
        ReadingController,
        ObservationController,
        ProtocolController,
        StatisticsController,
      ],
      providers: [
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

  it('creates exactly the 50th chronicle when two requests compete for one slot', async () => {
    await db.manager.insert(
      Observation,
      Array.from({ length: 49 }, (_, i) => ({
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
      limit: 50,
    });
    expect(await count(alice)).toBe(50);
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
    expect(await count(alice)).toBe(50);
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
      .attach('file', legacyFixture)
      .expect(201);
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
