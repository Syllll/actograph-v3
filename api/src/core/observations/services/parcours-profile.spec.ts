import 'reflect-metadata';
import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request = require('supertest');
import {
  ObservationModeEnum,
  ReadingTypeEnum,
  STATE_END_OBSERVABLE_ROLE,
} from '@actograph/core';
import { AllEntities } from '../../../database/all-entities';
import { User } from '../../users/entities/user.entity';
import { JwtAuthGuard } from '../../users/guards/jwt-auth.guard';
import { ProtocolController } from '../controllers/protocol.controller';
import { ActivityGraph } from '../entities/activity-graph.entity';
import { Observation } from '../entities/observation.entity';
import { Protocol, type ProtocolItem } from '../entities/protocol.entity';
import { Reading } from '../entities/reading.entity';
import { ActivityGraphRepository } from '../repositories/activity-graph.repository';
import { ObservationRepository } from '../repositories/obsavation.repository';
import { ProtocolRepository } from '../repositories/protocol.repository';
import { ReadingRepository } from '../repositories/reading.repository';
import { ActivityGraphService } from './activity-graph.service';
import { ObservationService } from './observation/index.service';
import { ProtocolService } from './protocol/index.service';
import { ReadingService } from './reading.service';

/** Profil Parcours : création de catégorie et application à une chronique existante. */
describe('profil Parcours (API)', () => {
  let db: DataSource;
  let app: INestApplication;
  let owner: User;
  let stranger: User;
  let observations: ObservationService;
  let http: request.SuperTest<request.Test>;

  beforeEach(async () => {
    db = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      synchronize: true,
      entities: AllEntities,
    }).initialize();
    [owner, stranger] = await db.manager.save([
      new User({ firstname: 'Owner' }),
      new User({ firstname: 'Stranger' }),
    ]);
    const protocols = new ProtocolService(
      new ProtocolRepository(Protocol, db.manager),
    );
    const readings = new ReadingService(
      new ReadingRepository(Reading, db.manager),
      {} as ObservationService,
    );
    const graphs = new ActivityGraphService(
      new ActivityGraphRepository(ActivityGraph, db.manager),
    );
    observations = new ObservationService(
      new ObservationRepository(Observation, db.manager),
      protocols,
      graphs,
      readings,
    );
    const module = await Test.createTestingModule({
      controllers: [ProtocolController],
      providers: [
        { provide: ObservationService, useValue: observations },
        { provide: ProtocolService, useValue: protocols },
        { provide: ActivityGraphService, useValue: graphs },
        { provide: ReadingService, useValue: readings },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          req.user = { owner, stranger }[
            req.headers['x-test-account'] as 'owner' | 'stranger'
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
    await app?.close();
    if (db?.isInitialized) await db.destroy();
  });

  /** Chronique inventée : un « Poste » avec un observable blanc qui servait de fin. */
  async function createChronicle(
    mode: ObservationModeEnum = ObservationModeEnum.Calendar,
  ) {
    const observation = await observations.create({
      userId: owner.id,
      name: 'Parcours inventé',
      mode,
      meta: {
        entryMode: 'manual',
        timeDisplayFormat: 'full',
        graphFriezeHeight: 60,
      },
      protocol: {
        name: 'Protocole',
        categories: [
          {
            name: 'Poste',
            observables: [{ name: 'Cheffe' }, { name: 'Blanc' }],
          },
          {
            name: 'Lieu',
            observables: [{ name: 'Lyon' }],
          },
          {
            name: 'Faits',
            action: 'discrete',
            observables: [{ name: 'Prix' }],
          },
        ],
      },
      activityGraph: {},
      readings: [
        {
          name: 'Cheffe',
          type: ReadingTypeEnum.DATA,
          dateTime: new Date('2010-01-01T11:00:00Z'),
        },
        {
          name: 'Blanc',
          type: ReadingTypeEnum.DATA,
          dateTime: new Date('2012-01-01T11:00:00Z'),
        },
        {
          name: 'Lyon',
          type: ReadingTypeEnum.DATA,
          dateTime: new Date('2011-01-01T11:00:00Z'),
        },
      ],
    } as never);
    const protocol = await db
      .getRepository(Protocol)
      .findOneByOrFail({ observation: { id: observation.id } });
    return { observation, protocol };
  }

  async function storedItems(protocolId: number): Promise<ProtocolItem[]> {
    const protocol = await db
      .getRepository(Protocol)
      .findOneByOrFail({ id: protocolId });
    return JSON.parse(protocol.items) as ProtocolItem[];
  }

  async function readingNames(observationId: number): Promise<string[]> {
    const rows = await db.getRepository(Reading).find({
      where: { observation: { id: observationId } },
      order: { dateTime: 'ASC' },
    });
    return rows.map((row) => row.name ?? '');
  }

  it('crée une catégorie avec ses préférences graphiques', async () => {
    const { protocol } = await createChronicle();
    const response = await http
      .post('/observations/protocols/item')
      .set('x-test-account', 'owner')
      .send({
        protocolId: protocol.id,
        type: 'category',
        name: 'Formation',
        action: 'continuous',
        order: 9,
        meta: { group: 'Études', explicitEnd: true },
        graphPreferences: { displayMode: 'frieze' },
      })
      .expect(201);
    expect(response.body).toMatchObject({
      name: 'Formation',
      meta: { group: 'Études', explicitEnd: true },
      graphPreferences: { displayMode: 'frieze' },
      children: [expect.objectContaining({ name: 'Fin · Formation' })],
    });
  });

  it('crée une catégorie avec les mêmes règles de cohérence que la mise à jour', async () => {
    const { protocol } = await createChronicle();
    const add = (body: Record<string, unknown>) =>
      http
        .post('/observations/protocols/item')
        .set('x-test-account', 'owner')
        .send({ protocolId: protocol.id, type: 'category', order: 9, ...body });
    // Fin explicite sur une catégorie ponctuelle : refusée.
    await add({
      name: 'Faits marquants',
      action: 'discrete',
      meta: { explicitEnd: true },
    }).expect(400);
    // Cible inexistante : nettoyée.
    const background = await add({
      name: 'Contexte',
      action: 'continuous',
      graphPreferences: {
        displayMode: 'background',
        supportCategoryId: 'nulle-part',
      },
    }).expect(201);
    expect(background.body.graphPreferences).toEqual({
      displayMode: 'background',
      supportCategoryId: null,
    });
    // Mode réservé à l'autre action : ramené au mode normal, cible retirée.
    const discrete = await add({
      name: 'Rencontres',
      action: 'discrete',
      graphPreferences: { displayMode: 'frieze', color: '#123456' },
    }).expect(201);
    expect(discrete.body.graphPreferences).toEqual({
      displayMode: 'normal',
      color: '#123456',
    });
    const continuous = await add({
      name: 'Logement',
      action: 'continuous',
      graphPreferences: { displayMode: 'verticalLine' },
    }).expect(201);
    expect(continuous.body.graphPreferences).toEqual({ displayMode: 'normal' });
    // Cible valide d'un trait vertical : gardée.
    const items = await storedItems(protocol.id);
    const vertical = await add({
      name: 'Événements',
      action: 'discrete',
      graphPreferences: {
        displayMode: 'verticalLine',
        supportCategoryId: items[0].id,
      },
    }).expect(201);
    expect(vertical.body.graphPreferences).toEqual({
      displayMode: 'verticalLine',
      supportCategoryId: items[0].id,
    });
  });

  it('applique le modèle : meta, frises, observable désigné comme fin avec ses relevés, fin créée', async () => {
    const { observation, protocol } = await createChronicle();
    const [poste, lieu] = await storedItems(protocol.id);
    const blanc = poste.children?.find((child) => child.name === 'Blanc');
    const response = await http
      .post('/observations/protocols/apply-profile')
      .set('x-test-account', 'owner')
      .send({
        protocolId: protocol.id,
        profile: 'parcours',
        stateEnds: [{ categoryId: poste.id, observableId: blanc?.id }],
        newStateEndCategoryIds: [lieu.id],
      })
      .expect(201);

    expect(response.body.meta).toMatchObject({
      entryMode: 'manual',
      profile: 'parcours',
      timeDisplayFormat: 'dateOnly',
      graphAxisUnit: 'year',
      graphFriezeLabels: 'auto',
      graphFriezeHeight: 26,
      readingsView: 'ranges',
    });
    const items = await storedItems(protocol.id);
    expect(items[0]).toMatchObject({
      meta: { explicitEnd: true },
      graphPreferences: { displayMode: 'frieze' },
    });
    expect(items[0].children).toEqual([
      expect.objectContaining({ name: 'Cheffe' }),
      expect.objectContaining({
        id: blanc?.id,
        name: 'Fin · Poste',
        meta: { role: STATE_END_OBSERVABLE_ROLE },
      }),
    ]);
    expect(items[1].meta).toEqual({ explicitEnd: true });
    expect(items[1].children?.map((child) => child.name)).toEqual([
      'Lyon',
      'Fin · Lieu',
    ]);
    // Catégorie discrète : rien ne change.
    expect(items[2].graphPreferences?.displayMode).not.toBe('frieze');
    expect(await readingNames(observation.id)).toEqual([
      'Cheffe',
      'Lyon',
      'Fin · Poste',
    ]);
    const saved = await db
      .getRepository(Observation)
      .findOneByOrFail({ id: observation.id });
    expect(saved.meta).toMatchObject({
      profile: 'parcours',
      graphFriezeHeight: 26,
    });
  });

  it('refuse un observable dont le nom est porté ailleurs, sans rien écrire', async () => {
    const { observation, protocol } = await createChronicle();
    const items = await storedItems(protocol.id);
    // Même nom « Blanc » dans une autre catégorie : relevés ambigus.
    items[1].children?.push({
      id: 'dup',
      name: 'Blanc',
      type: 'observable',
    } as ProtocolItem);
    await db
      .getRepository(Protocol)
      .update({ id: protocol.id }, { items: JSON.stringify(items) });
    const blanc = items[0].children?.find((child) => child.name === 'Blanc');
    await http
      .post('/observations/protocols/apply-profile')
      .set('x-test-account', 'owner')
      .send({
        protocolId: protocol.id,
        profile: 'parcours',
        stateEnds: [{ categoryId: items[0].id, observableId: blanc?.id }],
      })
      .expect(409);
    expect(await readingNames(observation.id)).toEqual([
      'Cheffe',
      'Lyon',
      'Blanc',
    ]);
    const saved = await db
      .getRepository(Observation)
      .findOneByOrFail({ id: observation.id });
    expect(saved.meta).not.toHaveProperty('profile');
  });

  it('refuse un profil inconnu, une catégorie discrète, un autre compte et le mode chronomètre', async () => {
    const { protocol } = await createChronicle();
    const items = await storedItems(protocol.id);
    const send = (body: Record<string, unknown>, account = 'owner') =>
      http
        .post('/observations/protocols/apply-profile')
        .set('x-test-account', account)
        .send({ protocolId: protocol.id, profile: 'parcours', ...body });
    await send({ profile: 'autre' }).expect(400);
    await send({ newStateEndCategoryIds: [items[2].id] }).expect(400);
    await send({ stateEnds: [{ categoryId: items[0].id }] }).expect(400);
    // Une chronique d'un autre compte n'existe pas pour lui.
    await send({}, 'stranger').expect(404);
    const chrono = await createChronicle(ObservationModeEnum.Chronometer);
    await http
      .post('/observations/protocols/apply-profile')
      .set('x-test-account', 'owner')
      .send({ protocolId: chrono.protocol.id, profile: 'parcours' })
      .expect(400);
  });

  it('garde les réglages écrasés et les rétablit au retrait, protocole compris inchangé', async () => {
    const { observation, protocol } = await createChronicle();
    await http
      .post('/observations/protocols/apply-profile')
      .set('x-test-account', 'owner')
      .send({ protocolId: protocol.id, profile: 'parcours' })
      .expect(201);
    const applied = await db
      .getRepository(Observation)
      .findOneByOrFail({ id: observation.id });
    expect(applied.meta).toMatchObject({
      profile: 'parcours',
      readingBounds: 'readings',
      profilePrevious: {
        profile: null,
        entryMode: 'manual',
        timeDisplayFormat: 'full',
        graphFriezeHeight: 60,
        graphAxisUnit: null,
        readingBounds: null,
      },
    });
    const itemsAfterApply = await storedItems(protocol.id);

    const response = await http
      .post('/observations/protocols/remove-profile')
      .set('x-test-account', 'owner')
      .send({ protocolId: protocol.id })
      .expect(201);
    expect(response.body.meta).toEqual({
      entryMode: 'manual',
      timeDisplayFormat: 'full',
      graphFriezeHeight: 60,
      profile: null,
    });
    const saved = await db
      .getRepository(Observation)
      .findOneByOrFail({ id: observation.id });
    expect(saved.meta).toEqual(response.body.meta);
    // Frises et observables de fin ne sont pas annulés par le retrait.
    expect(await storedItems(protocol.id)).toEqual(itemsAfterApply);
    await http
      .post('/observations/protocols/remove-profile')
      .set('x-test-account', 'stranger')
      .send({ protocolId: protocol.id })
      .expect(404);
  });

  it('ne remet que le profil à vide sans sauvegarde', async () => {
    const { observation, protocol } = await createChronicle();
    await db.getRepository(Observation).update(
      { id: observation.id },
      {
        meta: {
          profile: 'parcours',
          entryMode: 'manual',
          graphAxisUnit: 'year',
        } as Observation['meta'],
      },
    );
    const response = await http
      .post('/observations/protocols/remove-profile')
      .set('x-test-account', 'owner')
      .send({ protocolId: protocol.id })
      .expect(201);
    expect(response.body.meta).toEqual({
      profile: null,
      entryMode: 'manual',
      graphAxisUnit: 'year',
    });
  });

  it('refuse le modèle pendant un enregistrement en cours, sans rien écrire', async () => {
    const { observation, protocol } = await createChronicle();
    await db
      .getRepository(Observation)
      .update({ id: observation.id }, { meta: null });
    await db.getRepository(Reading).save(
      db.getRepository(Reading).create({
        name: 'Début',
        type: ReadingTypeEnum.START,
        dateTime: new Date('2013-01-01T11:00:00Z'),
        observation: { id: observation.id },
      }),
    );
    const before = await storedItems(protocol.id);
    await http
      .post('/observations/protocols/apply-profile')
      .set('x-test-account', 'owner')
      .send({ protocolId: protocol.id, profile: 'parcours' })
      .expect(409);
    const saved = await db
      .getRepository(Observation)
      .findOneByOrFail({ id: observation.id });
    expect(saved.meta).toBeNull();
    expect(await storedItems(protocol.id)).toEqual(before);
  });
});
