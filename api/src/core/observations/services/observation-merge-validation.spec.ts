import 'reflect-metadata';
import * as mode from 'config/mode';
import { ok } from 'node:assert/strict';
import { ProtocolItemTypeEnum, ReadingTypeEnum } from '@actograph/core';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AllEntities } from '../../../database/all-entities';
import { User } from '../../users/entities/user.entity';
import { ActivityGraph } from '../entities/activity-graph.entity';
import { Observation } from '../entities/observation.entity';
import { Protocol, ProtocolItem } from '../entities/protocol.entity';
import { Reading } from '../entities/reading.entity';
import { ObservationRepository } from '../repositories/obsavation.repository';
import { ObservationService } from './observation/index.service';

describe('chronicle merge in SQLite', () => {
  let db: DataSource;
  let service: ObservationService;
  let userId: number;
  let sourceLeft: Observation;
  let sourceRight: Observation;

  const time = new Date('2026-10-21T08:00:00.123Z');
  const category = (
    id: string,
    name: string,
    observableName = 'Même observable',
  ): ProtocolItem => ({
    id,
    name,
    type: ProtocolItemTypeEnum.Category,
    children: [
      {
        id: id + '-observable',
        name: observableName,
        type: ProtocolItemTypeEnum.Observable,
      },
    ],
  });
  const merge = (ids = [sourceLeft.id, sourceRight.id]) =>
    service.merge({
      userId,
      sourceObservationId1: ids[0],
      sourceObservationId2: ids[1],
      name: 'Chronique fusionnée',
      description: 'Chronique de synthèse',
    });
  const expectNoDestination = async () => {
    expect(await db.manager.count(Observation)).toBe(2);
    expect(await db.manager.count(Protocol)).toBe(2);
    expect(await db.manager.count(ActivityGraph)).toBe(0);
    expect(await db.manager.count(Reading)).toBe(2);
  };
  const setProtocol = (observation: Observation, items: ProtocolItem[]) =>
    db.manager.update(
      Protocol,
      { observation: { id: observation.id } },
      { items: JSON.stringify(items) },
    );

  beforeEach(async () => {
    db = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: AllEntities,
      synchronize: true,
    });
    await db.initialize();
    service = new ObservationService(
      new ObservationRepository(Observation, db.manager),
      {} as any,
      {} as any,
      {} as any,
    );

    userId = (await db.manager.save(new User({ firstname: 'Owner' }))).id;
    const items = JSON.stringify([
      category('cat-a', 'Activités'),
      category('cat-b', 'Postures'),
    ]);
    const makeSource = async (label: string, sortOrder: number) => {
      const observation = await db.manager.save(
        db.manager.create(Observation, { name: label, user: { id: userId } }),
      );
      await db.manager.save(
        db.manager.create(Protocol, {
          observation: { id: observation.id },
          items,
        }),
      );
      await db.manager.save(
        db.manager.create(Reading, {
          observation: { id: observation.id },
          type: ReadingTypeEnum.DATA,
          name: 'Même observable',
          description: label,
          dateTime: time,
          sortOrder,
          tempId: 'offline-only',
        }),
      );
      return observation;
    };
    sourceLeft = await makeSource('Première chronique', 1);
    sourceRight = await makeSource('Seconde chronique', 0);
  });

  afterEach(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  it('merges identical protocols with duplicate observable names across categories', async () => {
    const sourceProtocols = await db.manager.find(Protocol, {
      order: { id: 'ASC' },
    });
    const result = await merge();
    const destination = await db.manager.findOneOrFail(Observation, {
      where: { id: result.id },
      relations: ['protocol', 'activityGraph', 'readings', 'user'],
    });

    expect(destination).toMatchObject({
      name: 'Chronique fusionnée',
      description: 'Chronique de synthèse',
      user: { id: userId },
      activityGraph: { id: expect.any(Number) },
    });
    ok(destination.protocol);
    const mergedItems = JSON.parse(
      destination.protocol.items,
    ) as ProtocolItem[];
    expect(
      mergedItems.map((item) => [item.name, item.children?.[0].name]),
    ).toEqual([
      ['Activités', 'Même observable'],
      ['Postures', 'Même observable'],
    ]);
    const ids = mergedItems.flatMap((item) => [item.id, item.children?.[0].id]);
    expect(new Set(ids).size).toBe(4);
    expect(ids).not.toContain('cat-a');
    expect(ids).not.toContain('cat-b-observable');

    ok(destination.readings);
    const readings = destination.readings.sort(
      (a, b) => (a.sortOrder ?? -1) - (b.sortOrder ?? -1),
    );
    expect(readings.map((reading) => reading.sortOrder)).toEqual([0, 1, 2, 3]);
    expect(readings.map((reading) => reading.type)).toEqual([
      ReadingTypeEnum.START,
      ReadingTypeEnum.DATA,
      ReadingTypeEnum.DATA,
      ReadingTypeEnum.STOP,
    ]);
    expect(readings.slice(1, 3)).toMatchObject([
      {
        name: 'Même observable',
        description: 'Seconde chronique',
        dateTime: time,
        tempId: null,
      },
      {
        name: 'Même observable',
        description: 'Première chronique',
        dateTime: time,
        tempId: null,
      },
    ]);
    const storedProtocols = await db.manager.find(Protocol, {
      order: { id: 'ASC' },
    });
    expect(storedProtocols.slice(0, 2)).toEqual(sourceProtocols);
  });

  it('keeps the annotations of both sources, without their adjustment data', async () => {
    const row = {
      categoryId: 'cat-a',
      category: 'Ancien nom',
      observableId: 'cat-a-observable',
      observable: 'Même observable',
    };
    const note = { id: 'a_1', kind: 'note', at: time.getTime(), text: 'Note' };
    const unknown = { id: 'a_d', kind: 'drawing', points: [1] };
    await db.manager.save(Observation, {
      id: sourceLeft.id,
      meta: {
        annotations: {
          v: 1,
          visible: true,
          items: [{ ...note, row }, unknown],
        },
        readingsAdjustment: { v: 1, acceptedAt: time.toISOString() },
        originalReadings: { v: 1 },
      },
    });
    await db.manager.save(Observation, {
      id: sourceRight.id,
      meta: { annotations: { v: 1, visible: false, items: [note] } },
    });

    const result = await merge();
    const stored = await db.manager.findOneByOrFail(Observation, {
      id: result.id,
    });
    const protocol = await db.manager.findOneByOrFail(Protocol, {
      observation: { id: result.id },
    });
    const [category] = JSON.parse(protocol.items) as ProtocolItem[];

    expect(Object.keys(stored.meta ?? {})).toEqual(['annotations']);
    expect(stored.meta?.annotations).toEqual({
      v: 1,
      visible: true,
      items: [
        {
          ...note,
          row: {
            categoryId: category.id,
            category: 'Activités',
            observableId: category.children?.[0].id,
            observable: 'Même observable',
          },
        },
        { ...note, id: expect.not.stringMatching(/^a_1$/) },
        unknown,
      ],
    });
  });

  it('attaches an annotation to its own category among homonymous ones', async () => {
    const categories = (prefix: string) => [
      category(prefix + 'a', 'Activités', 'Marcher'),
      category(prefix + 'b', 'Activités', 'Monter'),
    ];
    await setProtocol(sourceLeft, categories('l-'));
    await setProtocol(sourceRight, categories('r-'));
    const annotate = (id: number, categoryId: string) =>
      db.manager.save(Observation, {
        id,
        meta: {
          annotations: {
            v: 1,
            items: [
              {
                id: 'n-' + categoryId,
                kind: 'note',
                at: time.getTime(),
                text: '',
                row: { categoryId, category: 'Activités' },
              },
            ],
          },
        },
      });
    await annotate(sourceLeft.id, 'l-b');
    await annotate(sourceRight.id, 'r-b');

    const result = await merge();
    const stored = await db.manager.findOneByOrFail(Observation, {
      id: result.id,
    });
    const { items } = stored.meta?.annotations as {
      items: Array<{ row: { categoryId: string } }>;
    };
    const protocol = await db.manager.findOneByOrFail(Protocol, {
      observation: { id: result.id },
    });
    const climbing = (JSON.parse(protocol.items) as ProtocolItem[])[1].id;
    expect(items.map((item) => item.row.categoryId)).toEqual([
      climbing,
      climbing,
    ]);
  });

  it('keeps a summary and a legend written without annotations', async () => {
    await db.manager.save(Observation, {
      id: sourceLeft.id,
      meta: {
        annotations: {
          v: 1,
          items: [],
          summary: 'Matin calme.',
          legend: { colors: { blue: 'Calme' } },
        },
      },
    });
    const result = await merge();
    const stored = await db.manager.findOneByOrFail(Observation, {
      id: result.id,
    });
    expect(stored.meta?.annotations).toMatchObject({
      items: [],
      summary: 'Matin calme.',
      legend: { colors: { blue: 'Calme' } },
    });
  });

  it('writes no meta when the sources have no annotation', async () => {
    await db.manager.save(Observation, {
      id: sourceLeft.id,
      meta: { annotations: { v: 1, visible: false, items: [] } },
    });
    const result = await merge();
    const stored = await db.manager.findOneByOrFail(Observation, {
      id: result.id,
    });
    expect(stored.meta).toBeNull();
  });

  it('keeps distinct occurrences of homonymous categories in identical protocols', async () => {
    const categories = [
      category('cat-a', 'Activités', 'Marcher'),
      category('cat-b', 'Activités', 'Monter'),
    ];
    await setProtocol(sourceLeft, categories);
    await setProtocol(sourceRight, categories);

    const result = await merge();
    const protocol = await db.manager.findOneByOrFail(Protocol, {
      observation: { id: result.id },
    });
    const items = JSON.parse(protocol.items) as ProtocolItem[];
    expect(items.map((item) => [item.name, item.children?.[0].name])).toEqual([
      ['Activités', 'Marcher'],
      ['Activités', 'Monter'],
    ]);
  });

  it('reports an observable assigned to different categories without creating a destination', async () => {
    await setProtocol(sourceLeft, [category('cat-a', 'Posture', 'Assis')]);
    await setProtocol(sourceRight, [category('cat-b', 'Activité', 'Assis')]);
    const protocols = await db.manager.find(Protocol, { order: { id: 'ASC' } });

    const conflict = await merge().catch((error: unknown) => error);
    expect(conflict).toBeInstanceOf(ConflictException);
    expect((conflict as ConflictException).getResponse()).toMatchObject({
      code: 'MERGE_OBSERVABLE_CONFLICT',
      observableName: 'Assis',
      categoryNames: ['Posture', 'Activité'],
    });
    await expectNoDestination();
    expect(await db.manager.find(Protocol, { order: { id: 'ASC' } })).toEqual(
      protocols,
    );
  });

  it.each([
    '{invalid',
    '{"items":[]}',
    '[null]',
    '[{"name":"Activité","type":"category","children":[]}]',
    JSON.stringify([{ ...category('a', 'Activités'), action: 42 }]),
  ])(
    'rejects an unreadable protocol (%s) before creating the destination',
    async (items) => {
      await db.manager.update(
        Protocol,
        { observation: { id: sourceRight.id } },
        { items },
      );
      await expect(merge()).rejects.toBeInstanceOf(BadRequestException);
      await expectNoDestination();
    },
  );

  it('rejects invalid source timestamps before creating the destination', async () => {
    await db.query('UPDATE readings SET dateTime = ? WHERE observationId = ?', [
      'invalid timestamp',
      sourceRight.id,
    ]);
    await expect(merge()).rejects.toMatchObject({
      message: 'Correct invalid reading timestamps before merging observations',
    });
    await expectNoDestination();
  });

  it('checks access, existence and that the sources differ', async () => {
    const otherUser = await db.manager.save(
      new User({ firstname: 'Other owner' }),
    );
    await db.manager.update(Observation, sourceRight.id, {
      user: { id: otherUser.id },
    });
    const modeMock = jest.spyOn(mode, 'isWebMode').mockReturnValue(true);
    await expect(merge()).rejects.toBeInstanceOf(NotFoundException);
    modeMock.mockReturnValue(false);
    await expect(merge()).rejects.toBeInstanceOf(UnauthorizedException);
    modeMock.mockRestore();
    await expect(
      merge([sourceLeft.id, sourceRight.id + 1]),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(merge([sourceLeft.id, sourceLeft.id])).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expectNoDestination();
  });

  it('rolls back the destination after a late failure while copying readings', async () => {
    await db.query(`
      CREATE TRIGGER reject_late_merge_reading
      BEFORE INSERT ON readings
      WHEN NEW.description = 'Première chronique'
      BEGIN
        SELECT RAISE(ABORT, 'synthetic write failure');
      END
    `);

    await expect(merge()).rejects.toThrow('synthetic write failure');
    await expectNoDestination();
    await db.query('DROP TRIGGER reject_late_merge_reading');
    const result = await merge();
    expect(result.id).toBeGreaterThan(sourceRight.id);
    expect(await db.manager.count(Observation)).toBe(3);
  });
});
