import 'reflect-metadata';
import { DataSource } from 'typeorm';
import {
  ProtocolItemActionEnum,
  ReadingTypeEnum,
  STATE_END_OBSERVABLE_ROLE,
} from '@actograph/core';
import { AllEntities } from '../../../database/all-entities';
import { User } from '../../users/entities/user.entity';
import { Observation } from '../entities/observation.entity';
import { Reading } from '../entities/reading.entity';
import { Protocol, type ProtocolItem } from '../entities/protocol.entity';
import { ActivityGraph } from '../entities/activity-graph.entity';
import { ObservationRepository } from '../repositories/obsavation.repository';
import { ProtocolRepository } from '../repositories/protocol.repository';
import { ReadingRepository } from '../repositories/reading.repository';
import { ActivityGraphRepository } from '../repositories/activity-graph.repository';
import { ObservationService } from './observation/index.service';
import { ProtocolService } from './protocol/index.service';
import { ReadingService } from './reading.service';
import { ActivityGraphService } from './activity-graph.service';

describe('fin explicite et groupes de catégories (API)', () => {
  let dataSource: DataSource;
  let observations: ObservationService;
  let protocols: ProtocolService;
  let userId: number;

  beforeEach(async () => {
    dataSource = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: AllEntities,
      synchronize: true,
      logging: false,
    });
    await dataSource.initialize();
    const user = await dataSource.manager.save(
      new User({ firstname: 'Owner' }),
    );
    userId = user.id;
    const readings = new ReadingService(
      new ReadingRepository(Reading, dataSource.manager),
      {} as ObservationService,
    );
    protocols = new ProtocolService(
      new ProtocolRepository(Protocol, dataSource.manager),
    );
    observations = new ObservationService(
      new ObservationRepository(Observation, dataSource.manager),
      protocols,
      new ActivityGraphService(
        new ActivityGraphRepository(ActivityGraph, dataSource.manager),
      ),
      readings,
    );
  });

  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  /** Chronique inventée : une catégorie continue « Poste », une « Lieu ». */
  async function createChronicle() {
    const observation = await observations.create({
      userId,
      name: 'Parcours inventé',
      protocol: {
        name: 'Protocole',
        categories: [
          {
            name: 'Poste',
            observables: [{ name: 'Cheffe' }, { name: 'Adjointe' }],
          },
          { name: 'Lieu', observables: [{ name: 'Lyon' }] },
        ],
      },
      activityGraph: {},
      readings: [
        {
          name: 'Cheffe',
          type: ReadingTypeEnum.DATA,
          dateTime: new Date('2010-01-01T11:00:00Z'),
        },
      ],
    });
    const protocol = await dataSource
      .getRepository(Protocol)
      .findOneByOrFail({ observation: { id: observation.id } });
    return { observation, protocol };
  }

  async function items(protocolId: number): Promise<ProtocolItem[]> {
    const protocol = await dataSource
      .getRepository(Protocol)
      .findOneByOrFail({ id: protocolId });
    return JSON.parse(protocol.items) as ProtocolItem[];
  }

  async function addEndReading(observationId: number, name: string) {
    await dataSource.getRepository(Reading).save(
      dataSource.getRepository(Reading).create({
        name,
        type: ReadingTypeEnum.DATA,
        dateTime: new Date('2012-01-01T11:00:00Z'),
        observation: { id: observationId },
      }),
    );
  }

  it("crée l'observable de fin, garde meta.position et ne le duplique pas", async () => {
    const { protocol } = await createChronicle();
    const [poste] = await items(protocol.id);
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { position: { x: 10, y: 20 } },
    });
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: true },
    });
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: true },
    });
    const [updated] = await items(protocol.id);
    expect(updated.meta).toEqual({
      position: { x: 10, y: 20 },
      explicitEnd: true,
    });
    const ends = (updated.children ?? []).filter(
      (c) => c.meta?.role === STATE_END_OBSERVABLE_ROLE,
    );
    expect(ends.map((c) => c.name)).toEqual(['Fin · Poste']);
  });

  it('importe une chronique dont le fichier contient déjà la fin explicite', async () => {
    const observation = await observations.create({
      userId,
      name: 'Parcours importé',
      protocol: {
        name: 'Protocole',
        categories: [
          {
            name: 'Poste',
            meta: { explicitEnd: true },
            observables: [
              { name: 'Cheffe' },
              {
                name: 'Fin · Poste',
                meta: { role: STATE_END_OBSERVABLE_ROLE },
              },
            ],
          },
          {
            name: 'Prix',
            action: ProtocolItemActionEnum.Discrete,
            meta: { explicitEnd: true, group: 'Vie' },
            observables: [{ name: 'Concours' }],
          },
        ],
      },
    });
    const protocol = await dataSource
      .getRepository(Protocol)
      .findOneByOrFail({ observation: { id: observation.id } });
    const [poste, prix] = await items(protocol.id);
    expect(poste.meta).toEqual({ explicitEnd: true });
    expect(poste.children?.map((child) => child.name)).toEqual([
      'Cheffe',
      'Fin · Poste',
    ]);
    expect(poste.children?.[1].meta?.role).toBe(STATE_END_OBSERVABLE_ROLE);
    expect(prix.meta).toEqual({ group: 'Vie' });
  });

  it('suffixe le nom en cas de collision et refuse une catégorie ponctuelle', async () => {
    const { protocol } = await createChronicle();
    const [poste, lieu] = await items(protocol.id);
    await protocols.items.addObservable({
      protocolId: protocol.id,
      categoryId: lieu.id,
      name: 'Fin · Poste',
    });
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: true },
    });
    const [updated] = await items(protocol.id);
    expect(updated.children?.at(-1)?.name).toBe('Fin · Poste (2)');

    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: lieu.id,
      action: ProtocolItemActionEnum.Discrete,
    });
    await expect(
      protocols.items.editCategory({
        protocolId: protocol.id,
        categoryId: lieu.id,
        meta: { explicitEnd: true },
      }),
    ).rejects.toThrow('continues');
  });

  it("désactivée : retire l'observable sans relevé, le garde avec ses relevés", async () => {
    const { protocol, observation } = await createChronicle();
    const [poste] = await items(protocol.id);
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: true },
    });
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: false },
    });
    expect((await items(protocol.id))[0].children?.map((c) => c.name)).toEqual([
      'Cheffe',
      'Adjointe',
    ]);

    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: true },
    });
    await addEndReading(observation.id, 'Fin · Poste');
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: false },
    });
    const [kept] = await items(protocol.id);
    expect(kept.meta?.explicitEnd).toBe(false);
    expect(kept.children?.map((c) => c.name)).toEqual([
      'Cheffe',
      'Adjointe',
      'Fin · Poste',
    ]);
  });

  it('compte les relevés de fin dans la transaction : un relevé arrivé entre-temps garde la fin', async () => {
    const { protocol, observation } = await createChronicle();
    const [poste] = await items(protocol.id);
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: true },
    });
    // Un relevé de fin est écrit après la lecture du protocole, juste avant
    // la transaction de sauvegarde : il doit être vu sous le verrou.
    const service = protocols.items as unknown as {
      saveActiveItems: (...args: unknown[]) => Promise<void>;
    };
    const original = service.saveActiveItems.bind(service);
    const spy = jest
      .spyOn(service, 'saveActiveItems')
      .mockImplementationOnce(async (...args: unknown[]) => {
        await addEndReading(observation.id, 'Fin · Poste');
        return original(...args);
      });
    const returned = await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      name: 'Emploi',
      meta: { explicitEnd: false },
    });
    spy.mockRestore();
    const [kept] = await items(protocol.id);
    expect(kept.meta?.explicitEnd).toBe(false);
    expect(kept.children?.map((c) => c.name)).toEqual([
      'Cheffe',
      'Adjointe',
      'Fin · Emploi',
    ]);
    expect(returned.children?.map((c) => c.name)).toEqual(
      kept.children?.map((c) => c.name),
    );
    const names = (
      await dataSource.getRepository(Reading).find({
        where: { observation: { id: observation.id } },
      })
    )
      .map((reading) => reading.name)
      .sort();
    expect(names).toEqual(['Cheffe', 'Fin · Emploi']);
  });

  it("retire l'observable de fin resté sans fin explicite une fois ses relevés supprimés", async () => {
    const { protocol, observation } = await createChronicle();
    const [poste] = await items(protocol.id);
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: true },
    });
    await addEndReading(observation.id, 'Fin · Poste');
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: false },
    });
    expect((await items(protocol.id))[0].children).toHaveLength(3);
    await dataSource
      .getRepository(Reading)
      .delete({ observation: { id: observation.id }, name: 'Fin · Poste' });
    // Le front renvoie explicitEnd: false tant qu'un observable de fin subsiste.
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: false },
    });
    expect((await items(protocol.id))[0].children?.map((c) => c.name)).toEqual([
      'Cheffe',
      'Adjointe',
    ]);
  });

  it("renomme l'observable de fin et ses relevés avec la catégorie", async () => {
    const { protocol, observation } = await createChronicle();
    const [poste] = await items(protocol.id);
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: true },
    });
    await addEndReading(observation.id, 'Fin · Poste');
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      name: 'Emploi occupé',
    });

    const [renamed] = await items(protocol.id);
    expect(renamed.name).toBe('Emploi occupé');
    expect(renamed.children?.at(-1)).toMatchObject({
      name: 'Fin · Emploi occupé',
      meta: { role: STATE_END_OBSERVABLE_ROLE },
    });
    const names = (
      await dataSource.getRepository(Reading).find({
        where: { observation: { id: observation.id } },
      })
    )
      .map((reading) => reading.name)
      .sort();
    expect(names).toEqual(['Cheffe', 'Fin · Emploi occupé']);
  });

  it("refuse de supprimer, renommer ou déplacer seul l'observable de fin", async () => {
    const { protocol } = await createChronicle();
    const [poste] = await items(protocol.id);
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { explicitEnd: true },
    });
    const end = (await items(protocol.id))[0].children!.at(-1)!;
    await expect(
      protocols.items.removeItem({ protocolId: protocol.id, itemId: end.id }),
    ).rejects.toThrow('fin');
    await expect(
      protocols.items.removeObservable({
        protocolId: protocol.id,
        observableId: end.id,
      }),
    ).rejects.toThrow('fin');
    await expect(
      protocols.items.editObservable({
        protocolId: protocol.id,
        observableId: end.id,
        name: 'X',
      }),
    ).rejects.toThrow('fin');
    await expect(
      protocols.items.editObservable({
        protocolId: protocol.id,
        observableId: end.id,
        order: 0,
      }),
    ).rejects.toThrow('fin');
  });

  it("crée l'observable de fin avec une catégorie continue qui le demande", async () => {
    const { protocol } = await createChronicle();
    const created = await protocols.items.addCategory({
      protocolId: protocol.id,
      order: 5,
      name: 'Logement',
      meta: { explicitEnd: true },
    });
    expect(created.children).toEqual([
      expect.objectContaining({
        name: 'Fin · Logement',
        meta: { role: STATE_END_OBSERVABLE_ROLE },
      }),
    ]);
  });

  it("renomme un groupe : catégories, cibles d'arrière-plan et liste de la chronique", async () => {
    const { protocol, observation } = await createChronicle();
    const [poste, lieu] = await items(protocol.id);
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: poste.id,
      meta: { group: 'Emploi' },
    });
    await protocols.items.editCategory({
      protocolId: protocol.id,
      categoryId: lieu.id,
      meta: { group: 'Cadre' },
    });
    const stored = await dataSource
      .getRepository(Protocol)
      .findOneByOrFail({ id: protocol.id });
    const raw = JSON.parse(stored.items) as ProtocolItem[];
    raw[1].graphPreferences = { supportGroupName: 'Emploi' };
    await dataSource
      .getRepository(Protocol)
      .update({ id: protocol.id }, { items: JSON.stringify(raw) });
    await observations.update(
      observation.id,
      {
        meta: {
          categoryGroups: [
            { name: 'Cadre', showTitle: false },
            { name: 'Emploi', showTitle: true },
          ],
        },
      },
      { mergeMeta: true },
    );

    const result = await protocols.items.renameCategoryGroup({
      protocolId: protocol.id,
      from: 'Emploi',
      to: 'Travail',
    });
    expect(result.categoryGroups).toEqual([
      { name: 'Cadre', showTitle: false },
      { name: 'Travail', showTitle: true },
    ]);
    const [p, l] = await items(protocol.id);
    expect(p.meta).toEqual({ group: 'Travail' });
    expect(l.graphPreferences?.supportGroupName).toBe('Travail');
    const after = await dataSource
      .getRepository(Observation)
      .findOneByOrFail({ id: observation.id });
    expect(after.meta?.categoryGroups).toEqual(result.categoryGroups);
  });
});
