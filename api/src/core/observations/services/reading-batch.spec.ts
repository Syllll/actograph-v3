import 'reflect-metadata';
import { NotFoundException, ValidationPipe } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ReadingTypeEnum } from '@actograph/core';
import { AllEntities } from '../../../database/all-entities';
import { Observation } from '../entities/observation.entity';
import { Reading } from '../entities/reading.entity';
import { ReadingRepository } from '../repositories/reading.repository';
import { ObservationService } from './observation/index.service';
import { ReadingService } from './reading.service';
import {
  BatchReadingsDto,
  CreateReadingsDto,
  UpdateReadingsDto,
} from '../controllers/reading.controller';

/** Même configuration que `main.ts` : les champs inconnus sont refusés. */
const pipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

const at = (day: number) =>
  new Date(Date.parse('2020-01-01T12:00:00.000Z') + day * 86_400_000);

describe('lot de relevés transactionnel (édition de plages)', () => {
  let dataSource: DataSource;
  let readings: ReadingService;
  let observationId: number;

  beforeEach(async () => {
    dataSource = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: AllEntities,
      synchronize: true,
      logging: false,
    });
    await dataSource.initialize();
    readings = new ReadingService(
      new ReadingRepository(Reading, dataSource.manager),
      {} as ObservationService,
    );
    const observation = await dataSource.manager.save(
      dataSource.manager.create(Observation, { name: 'Parcours inventé' }),
    );
    observationId = observation.id;
  });

  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  const seed = () =>
    readings.createMany(
      [
        { name: 'Poste A', day: 1 },
        { name: 'Poste B', day: 5 },
        { name: 'Fin · Poste', day: 8 },
      ].map(({ name, day }) => ({
        observationId,
        name,
        type: ReadingTypeEnum.DATA,
        dateTime: at(day),
      })),
    );

  const activeNames = async () =>
    (
      await dataSource.getRepository(Reading).find({
        where: { observation: { id: observationId } },
        order: { dateTime: 'ASC' },
      })
    ).map((reading) => [reading.name, reading.dateTime.toISOString()]);

  it('supprime, met à jour et crée en une seule fois', async () => {
    const [a, b, end] = await seed();
    const result = await readings.applyBatch({
      observationId,
      deleteIds: [end.id],
      update: [
        {
          id: b.id,
          name: 'Poste C',
          type: ReadingTypeEnum.DATA,
          dateTime: at(4),
        },
      ],
      create: [
        {
          tempId: 'plage-1',
          name: 'Fin · Poste',
          type: ReadingTypeEnum.DATA,
          dateTime: at(9),
        },
      ],
    });
    expect(result.deletedIds).toEqual([end.id]);
    expect(result.updated.map((reading) => reading.name)).toEqual(['Poste C']);
    expect(result.created.map((reading) => reading.tempId)).toEqual([
      'plage-1',
    ]);
    expect(await activeNames()).toEqual([
      ['Poste A', at(1).toISOString()],
      ['Poste C', at(4).toISOString()],
      ['Fin · Poste', at(9).toISOString()],
    ]);
    expect(a.id).toBeDefined();
  });

  it('n’écrit rien si une opération échoue', async () => {
    const [, b] = await seed();
    const before = await activeNames();
    await expect(
      readings.applyBatch({
        observationId,
        deleteIds: [b.id],
        update: [
          {
            id: 99_999,
            name: 'Absent',
            type: ReadingTypeEnum.DATA,
            dateTime: at(2),
          },
        ],
        create: [
          { name: 'Poste D', type: ReadingTypeEnum.DATA, dateTime: at(3) },
        ],
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await activeNames()).toEqual(before);
  });

  it('refuse un identifiant supprimé deux fois', async () => {
    const [a] = await seed();
    await expect(
      readings.applyBatch({
        observationId,
        deleteIds: [a.id, a.id],
        update: [],
        create: [],
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await activeNames()).toHaveLength(3);
  });

  it('refuse comme PATCH une mise à jour par tempId seul et les identifiants en double', async () => {
    const [a, b] = await seed();
    const before = await activeNames();
    const update = (id: number | undefined, name: string) => ({
      ...(id != null ? { id } : { tempId: 'plage-1' }),
      name,
      type: ReadingTypeEnum.DATA,
      dateTime: at(2),
    });
    for (const batch of [
      { deleteIds: [], update: [update(undefined, 'Par tempId')] },
      { deleteIds: [], update: [update(a.id, 'X'), update(a.id, 'Y')] },
      { deleteIds: [b.id], update: [update(b.id, 'Z')] },
    ]) {
      await expect(
        readings.applyBatch({ observationId, create: [], ...batch }),
      ).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(await activeNames()).toEqual(before);
  });

  it('accepte Début, Fin et pauses sans nom, et exige celui d’un relevé de données', async () => {
    const bodyWith = (
      metatype: typeof BatchReadingsDto | typeof CreateReadingsDto,
      type: ReadingTypeEnum,
      name?: string | null,
    ) => {
      const reading = { name, type, dateTime: at(1).toISOString() };
      const rows =
        metatype === BatchReadingsDto
          ? { create: [reading], update: [{ ...reading, id: 2 }] }
          : { readings: [{ ...reading }] };
      return pipe.transform(
        { observationId, ...rows },
        { type: 'body', metatype },
      );
    };
    for (const metatype of [
      BatchReadingsDto,
      CreateReadingsDto,
      UpdateReadingsDto,
    ]) {
      for (const type of Object.values(ReadingTypeEnum)) {
        for (const name of ['', null, undefined]) {
          const result = expect(bodyWith(metatype, type, name));
          if (type === ReadingTypeEnum.DATA) await result.rejects.toBeDefined();
          else await result.resolves.toBeDefined();
        }
        await expect(bodyWith(metatype, type, 'Nom')).resolves.toBeDefined();
      }
    }
  });

  it('crée, modifie et écrit en lot une Fin sans nom', async () => {
    const stop = { type: ReadingTypeEnum.STOP, dateTime: at(9) };
    const [unnamed] = await readings.createMany([{ ...stop, observationId }]);
    const [updated] = await readings.updateMany(
      [{ ...stop, id: unnamed.id, name: '', dateTime: at(10) }],
      observationId,
    );
    expect(updated).toMatchObject({ name: '', dateTime: at(10) });
    const { created } = await readings.applyBatch({
      observationId,
      deleteIds: [unnamed.id],
      update: [],
      create: [{ ...stop, name: null }],
    });
    expect(created).toMatchObject([{ name: null }]);
    expect(await activeNames()).toEqual([[null, at(9).toISOString()]]);
  });

  it('valide le corps de la route et refuse les champs inconnus', async () => {
    const body = {
      observationId: 1,
      delete: [3],
      update: [
        {
          id: 2,
          name: 'Poste',
          type: ReadingTypeEnum.DATA,
          dateTime: at(1).toISOString(),
        },
      ],
      create: [
        {
          name: 'Poste',
          type: ReadingTypeEnum.DATA,
          dateTime: at(2).toISOString(),
        },
      ],
    };
    await expect(
      pipe.transform(body, { type: 'body', metatype: BatchReadingsDto }),
    ).resolves.toMatchObject({ observationId: 1, delete: [3] });
    await expect(
      pipe.transform(
        { ...body, operations: [] },
        { type: 'body', metatype: BatchReadingsDto },
      ),
    ).rejects.toBeDefined();
  });
});
