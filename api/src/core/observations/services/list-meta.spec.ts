import 'reflect-metadata';
import { ProtocolItemTypeEnum, ReadingTypeEnum } from '@actograph/core';
import { DataSource } from 'typeorm';
import { AllEntities } from '../../../database/all-entities';
import { User } from '../../users/entities/user.entity';
import { Observation } from '../entities/observation.entity';
import { Protocol } from '../entities/protocol.entity';
import { Reading } from '../entities/reading.entity';
import { ObservationRepository } from '../repositories/obsavation.repository';
import { ProtocolRepository } from '../repositories/protocol.repository';
import { ReadingRepository } from '../repositories/reading.repository';
import { ObservationService } from './observation/index.service';
import { ProtocolService } from './protocol/index.service';
import { ReadingService } from './reading.service';

describe('chronicle lists without the original readings', () => {
  let db: DataSource;
  let observations: ObservationService;
  let protocols: ProtocolService;
  let readings: ReadingService;
  let userId: number;
  let observationId: number;

  const light = { annotations: { v: 1, visible: true, items: [] } };
  const meta = { ...light, originalReadings: { v: 1, readings: '{}' } };
  const page = { limit: 10, offset: 0 };

  beforeEach(async () => {
    db = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: AllEntities,
      synchronize: true,
    });
    await db.initialize();
    observations = new ObservationService(
      new ObservationRepository(Observation, db.manager),
      {} as any,
      {} as any,
      {} as any,
    );
    protocols = new ProtocolService(
      new ProtocolRepository(Protocol, db.manager),
    );
    readings = new ReadingService(
      new ReadingRepository(Reading, db.manager),
      observations,
    );

    userId = (await db.manager.save(new User({ firstname: 'Owner' }))).id;
    observationId = (
      await db.manager.save(
        db.manager.create(Observation, {
          name: 'Chronique',
          user: { id: userId },
          meta,
        }),
      )
    ).id;
    await db.manager.save(
      db.manager.create(Protocol, {
        observation: { id: observationId },
        items: JSON.stringify([
          { id: 'c', name: 'C', type: ProtocolItemTypeEnum.Category },
        ]),
      }),
    );
    await db.manager.save(
      db.manager.create(Reading, {
        observation: { id: observationId },
        type: ReadingTypeEnum.START,
        name: 'Début',
        dateTime: new Date('2026-10-21T08:00:00.000Z'),
      }),
    );
  });

  afterEach(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  it('strips them from every list', async () => {
    const [listed] = await observations.find.findAllForUser(userId);
    expect(listed).toBeInstanceOf(Observation);
    expect(listed.meta).toEqual(light);
    expect(listed.protocol).toBeDefined();

    const paginated = await observations.find.findAndPaginateWithOptions(page, {
      userId,
    });
    expect(paginated.results.map((item) => item.meta)).toEqual([light]);

    const protocolPage = await protocols.find.findAndPaginateWithOptions(
      { ...page, relations: ['observation'] },
      { observationId },
    );
    expect(protocolPage.results[0].observation?.meta).toEqual(light);

    const readingPage = await readings.findAndPaginateWithOptions(page, {
      observationId,
    });
    expect(readingPage.results[0].observation?.meta).toEqual(light);
  });

  it('refuses to save a list item: its meta is incomplete', async () => {
    const [listed] = await observations.find.findAllForUser(userId);
    const save = (observation: Observation) => observation;
    // @ts-expect-error `meta` d'un élément de liste ne s'enregistre pas.
    save(listed);
    // @ts-expect-error idem pour l'enregistrement TypeORM.
    db.getRepository(Observation).create(listed);
  });

  it('keeps them when a chronicle is opened and in the database', async () => {
    await observations.find.findAllForUser(userId);
    const opened = await observations.findOne(observationId);
    expect(opened?.meta).toEqual(meta);
  });
});
