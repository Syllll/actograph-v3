import 'reflect-metadata';
import {
  ObservationModeEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  resolveChronicleType,
} from '@actograph/core';
import { ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AllEntities } from '../../../database/all-entities';
import { User } from '../../users/entities/user.entity';
import { Observation } from '../entities/observation.entity';
import { Protocol } from '../entities/protocol.entity';
import { Reading } from '../entities/reading.entity';
import { ObservationRepository } from '../repositories/obsavation.repository';
import { ObservationService } from './observation/index.service';
import { StatisticsService } from './statistics.service';

const HOUR = 3_600_000;
const { START, STOP, DATA } = ReadingTypeEnum;
type Row = [type: ReadingTypeEnum, hour: number, name?: string];

/** Le chronomètre compte à partir d'une date de référence commune. */
const CHRONOMETER_ZERO = Date.UTC(1989, 1, 9);
const DAY = Date.UTC(2026, 9, 21);

describe('fusion de chroniques par séances', () => {
  let db: DataSource;
  let service: ObservationService;
  let statistics: StatisticsService;
  let userId: number;

  const protocol = JSON.stringify([
    {
      id: 'posture',
      name: 'Posture',
      type: ProtocolItemTypeEnum.Category,
      action: 'continuous',
      children: ['Assis', 'Debout'].map((name) => ({
        id: name,
        name,
        type: ProtocolItemTypeEnum.Observable,
      })),
    },
  ]);

  const source = async (
    rows: Row[],
    observation: Partial<Observation> = {},
  ): Promise<number> => {
    const zero =
      observation.mode === ObservationModeEnum.Chronometer
        ? CHRONOMETER_ZERO
        : DAY;
    const saved = await db.manager.save(
      db.manager.create(Observation, {
        name: 'Source',
        ...observation,
        user: { id: userId },
      }),
    );
    await db.manager.save(
      db.manager.create(Protocol, {
        observation: { id: saved.id },
        items: protocol,
      }),
    );
    await db.manager.save(
      rows.map(([type, hour, name], sortOrder) =>
        db.manager.create(Reading, {
          observation: { id: saved.id },
          type,
          name: name ?? type,
          dateTime: new Date(zero + hour * HOUR),
          sortOrder,
        }),
      ),
    );
    return saved.id;
  };

  const merge = async (left: number, right: number) => {
    const { id } = await service.merge({
      userId,
      sourceObservationId1: left,
      sourceObservationId2: right,
      name: 'Fusion',
    });
    const observation = await db.manager.findOneByOrFail(Observation, { id });
    const readings = await db.manager.find(Reading, {
      where: { observation: { id } },
      order: { sortOrder: 'ASC' },
    });
    const zero =
      observation.mode === ObservationModeEnum.Chronometer
        ? CHRONOMETER_ZERO
        : DAY;
    return {
      observation,
      readings,
      rows: readings.map(({ type, dateTime, name }) => [
        type,
        (dateTime.getTime() - zero) / HOUR,
        ...(type === DATA ? [name] : []),
      ]),
    };
  };
  /** La fusion donne de nouveaux identifiants au protocole. */
  const categoryStatistics = async (
    id: number,
    includeSessionGaps?: boolean,
  ) => {
    const { items } = await db.manager.findOneByOrFail(Protocol, {
      observation: { id },
    });
    const [category] = JSON.parse(items) as Array<{ id: string }>;
    const { observables } = await statistics.getCategoryStatistics(
      id,
      category.id,
      undefined,
      includeSessionGaps,
    );
    return observables;
  };
  const expectRefused = async (promise: Promise<unknown>, body: object) => {
    const before = await db.manager.count(Observation);
    const error = await promise.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject(body);
    expect(await db.manager.count(Observation)).toBe(before);
  };

  const morning: Row[] = [
    [START, 8],
    [DATA, 8, 'Assis'],
    [DATA, 10, 'Debout'],
    [STOP, 12],
  ];
  const afternoon: Row[] = [
    [START, 14],
    [DATA, 14, 'Debout'],
    [DATA, 15, 'Assis'],
    [STOP, 16],
  ];

  beforeEach(async () => {
    db = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: AllEntities,
      synchronize: true,
    });
    await db.initialize();
    const repository = new ObservationRepository(Observation, db.manager);
    service = new ObservationService(
      repository,
      {} as any,
      {} as any,
      {} as any,
    );
    statistics = new StatisticsService(repository, {} as any);
    userId = (await db.manager.save(new User({ firstname: 'Owner' }))).id;
  });

  afterEach(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  it('garde les deux séances, quel que soit l’ordre choisi', async () => {
    const left = await source(afternoon);
    const right = await source(morning);
    const { rows, observation } = await merge(left, right);
    expect(rows).toEqual(
      [...morning, ...afternoon].map((row) =>
        row[0] === DATA ? row : row.slice(0, 2),
      ),
    );

    const counted = await statistics.getGeneralStatistics(observation.id);
    expect(counted).toMatchObject({
      totalDuration: 8 * HOUR,
      sessionGapDuration: 2 * HOUR,
    });
    const excluded = await categoryStatistics(observation.id, false);
    expect(
      excluded.map((row) => [
        row.observableName,
        row.onDuration,
        row.onPercentage,
      ]),
    ).toEqual([
      ['Assis', 3 * HOUR, 50],
      ['Debout', 3 * HOUR, 50],
    ]);
  });

  it('suit le réglage enregistré quand aucune option n’est demandée', async () => {
    const meta = { sessionGapsInStatistics: 'excluded' };
    const left = await source(morning, { meta });
    const right = await source(afternoon, { meta });
    const { observation } = await merge(left, right);
    expect(observation.meta).toEqual(meta);
    const percentages = async (includeSessionGaps?: boolean) =>
      (await categoryStatistics(observation.id, includeSessionGaps)).map(
        (row) => row.onPercentage,
      );
    expect(await percentages()).toEqual([50, 50]);
    expect(await percentages(true)).toEqual([37.5, 37.5]);
  });

  it('réunit deux séances qui se chevauchent', async () => {
    const left = await source(morning);
    const right = await source([
      [START, 11],
      [DATA, 11, 'Assis'],
      [STOP, 13],
    ]);
    expect((await merge(left, right)).rows).toEqual([
      [START, 8],
      [DATA, 8, 'Assis'],
      [DATA, 10, 'Debout'],
      [DATA, 11, 'Assis'],
      [STOP, 13],
    ]);
  });

  it('nomme en clair la Fin ajoutée à une chronique en direct', async () => {
    const left = await source(morning.slice(0, 3));
    const right = await source(afternoon);
    const { readings, rows } = await merge(left, right);
    const index = rows.findIndex(([type]) => type === STOP);
    expect(rows[index][1]).toBeCloseTo(10, 2);
    expect(readings[index].name).toBe('Fin de la chronique');
    expect(rows.filter(([type]) => type === STOP)).toHaveLength(2);
  });

  it('met deux chronomètres bout à bout, annotations comprises', async () => {
    const mode = ObservationModeEnum.Chronometer;
    const note = (hour: number) => ({
      annotations: {
        v: 1,
        visible: true,
        items: [
          {
            id: 'n',
            kind: 'note',
            at: CHRONOMETER_ZERO + hour * HOUR,
            to: CHRONOMETER_ZERO + (hour + 1) * HOUR,
            text: '',
          },
        ],
      },
    });
    const left = await source(
      [
        [START, 0],
        [DATA, 0, 'Assis'],
        [STOP, 4],
      ],
      { mode, meta: note(1) },
    );
    const right = await source(
      [
        [START, 0],
        [DATA, 1, 'Debout'],
        [STOP, 2],
      ],
      { mode, meta: note(1) },
    );
    const { observation, rows } = await merge(left, right);
    expect(resolveChronicleType(observation)).toBe('chronometer');
    expect(rows).toEqual([
      [START, 0],
      [DATA, 0, 'Assis'],
      [STOP, 4],
      [START, 4],
      [DATA, 5, 'Debout'],
      [STOP, 6],
    ]);
    const { items } = observation.meta?.annotations as {
      items: Array<{ at: number; to: number }>;
    };
    expect(
      items.map(({ at, to }) => [
        (at - CHRONOMETER_ZERO) / HOUR,
        (to - CHRONOMETER_ZERO) / HOUR,
      ]),
    ).toEqual([
      [1, 2],
      [5, 6],
    ]);
  });

  it('superpose deux observations de la même vidéo et garde le fichier', async () => {
    const video = {
      mode: ObservationModeEnum.Chronometer,
      videoPath: '/films/poste.mp4',
    };
    const left = await source(
      [
        [START, 0],
        [DATA, 1, 'Assis'],
        [STOP, 4],
      ],
      video,
    );
    const right = await source(
      [
        [START, 0],
        [DATA, 2, 'Debout'],
        [STOP, 5],
      ],
      video,
    );
    const { observation, rows } = await merge(left, right);
    expect(observation.videoPath).toBe(video.videoPath);
    expect(rows).toEqual([
      [START, 0],
      [DATA, 1, 'Assis'],
      [DATA, 2, 'Debout'],
      [STOP, 5],
    ]);
  });

  it('garde le type, le fuseau et les réglages communs', async () => {
    const meta = {
      chronicleType: 'parcours',
      entryMode: 'manual',
      timeZone: 'Europe/Paris',
      endRequired: true,
      graphFriezeHeight: 40,
      graphTimeRange: { start: 1, end: 2 },
    };
    const left = await source(morning, { meta });
    const right = await source(afternoon, {
      meta: { ...meta, graphFriezeHeight: 30 },
    });
    const { observation } = await merge(left, right);
    expect(resolveChronicleType(observation)).toBe('parcours');
    expect(observation.meta).toMatchObject({
      timeZone: 'Europe/Paris',
      endRequired: true,
      graphFriezeHeight: 26,
    });
    expect(observation.meta).not.toHaveProperty('graphTimeRange');
  });

  it('retire le type quand les deux chroniques en ont un différent', async () => {
    const left = await source(morning, {
      meta: { chronicleType: 'parcours', entryMode: 'manual' },
    });
    const right = await source(afternoon, { meta: { entryMode: 'manual' } });
    const { observation } = await merge(left, right);
    expect(resolveChronicleType(observation)).toBe('manual');
    expect(observation.meta).toEqual({ entryMode: 'manual' });
  });

  it('refuse de mélanger dates et chronomètre', async () => {
    const left = await source(morning);
    const right = await source(
      [
        [START, 0],
        [STOP, 1],
      ],
      {
        mode: ObservationModeEnum.Chronometer,
      },
    );
    await expectRefused(merge(left, right), {
      code: 'MERGE_TIME_BASIS_MISMATCH',
    });
  });

  it('refuse une saisie manuelle sans relevé de fin', async () => {
    const left = await source(morning);
    const right = await source(afternoon.slice(0, 3), {
      name: 'Après-midi',
      meta: { entryMode: 'manual', endRequired: true },
    });
    await expectRefused(merge(left, right), {
      code: 'MERGE_MISSING_END',
      chronicleName: 'Après-midi',
    });
  });
});
