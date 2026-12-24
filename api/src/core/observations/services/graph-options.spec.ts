import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ReadingTypeEnum,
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
import { UpdateProtocolItemGraphPreferencesDto } from '../dtos/protocol-item-graph-preferences.dto';
import { IUpdateObservationDto } from '../controllers/observation.controller';
import { ObservationService } from './observation/index.service';
import { ProtocolService } from './protocol/index.service';
import { ReadingService } from './reading.service';
import { ActivityGraphService } from './activity-graph.service';

/** Même configuration que `main.ts` : les champs inconnus sont refusés. */
const pipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

describe('options générales du graphe (DTO et persistance)', () => {
  it('accepte showLabel et supportGroupName dans les préférences graphiques', async () => {
    const value = await pipe.transform(
      { showLabel: true, supportGroupName: 'Groupe A' },
      { type: 'body', metatype: UpdateProtocolItemGraphPreferencesDto },
    );
    expect(value).toMatchObject({
      showLabel: true,
      supportGroupName: 'Groupe A',
    });

    await expect(
      pipe.transform(
        { supportGroupName: null },
        { type: 'body', metatype: UpdateProtocolItemGraphPreferencesDto },
      ),
    ).resolves.toMatchObject({ supportGroupName: null });

    await expect(
      pipe.transform(
        { showLabel: 'oui' },
        { type: 'body', metatype: UpdateProtocolItemGraphPreferencesDto },
      ),
    ).rejects.toBeDefined();
  });

  it('accepte le mode trait vertical et refuse un mode inconnu', async () => {
    await expect(
      pipe.transform(
        { displayMode: 'verticalLine', supportGroupName: 'Vie' },
        { type: 'body', metatype: UpdateProtocolItemGraphPreferencesDto },
      ),
    ).resolves.toMatchObject({ displayMode: DisplayModeEnum.VerticalLine });
    await expect(
      pipe.transform(
        { displayMode: 'zigzag' },
        { type: 'body', metatype: UpdateProtocolItemGraphPreferencesDto },
      ),
    ).rejects.toBeDefined();
  });

  it('accepte les nouvelles clés de observation.meta', async () => {
    const meta = {
      graphTimeRange: {
        start: '2010-01-01T00:00:00.000Z',
        end: '2020-01-01T00:00:00.000Z',
      },
      graphAxisUnit: 'year',
      graphAxisOrigin: '2006-01-01',
      graphFriezeHeight: 26,
      graphFriezeLabels: 'auto',
      categoryGroups: [{ name: 'Groupe A', showTitle: true }],
    };
    const value = await pipe.transform(
      { meta },
      { type: 'body', metatype: IUpdateObservationDto },
    );
    expect(value.meta).toEqual(meta);
  });

  describe('avec une base SQLite en mémoire', () => {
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

    async function createChronicle(): Promise<{
      observation: Observation;
      protocol: Protocol;
      category: ProtocolItem;
      observable: ProtocolItem;
    }> {
      const observation = await observations.create({
        userId,
        name: 'Essai',
        protocol: {
          name: 'Protocole',
          categories: [
            { name: 'Catégorie A', observables: [{ name: 'Obs 1' }] },
            { name: 'Catégorie B', observables: [{ name: 'Obs 2' }] },
          ],
        },
        activityGraph: {},
        readings: [
          {
            name: 'Obs 1',
            type: ReadingTypeEnum.DATA,
            dateTime: new Date('2026-01-01T08:00:00.000Z'),
          },
        ],
      });
      const protocol = await dataSource
        .getRepository(Protocol)
        .findOneByOrFail({ observation: { id: observation.id } });
      const [category] = JSON.parse(protocol.items) as ProtocolItem[];
      return {
        observation,
        protocol,
        category,
        observable: (category.children ?? [])[0],
      };
    }

    it('enregistre showLabel et supportGroupName sur une catégorie en arrière-plan', async () => {
      const { protocol, category, observable } = await createChronicle();

      await protocols.items.updateItemGraphPreferences({
        protocolId: protocol.id,
        itemId: observable.id,
        preferences: { showLabel: true },
      });
      const updatedCategory = await protocols.items.updateItemGraphPreferences({
        protocolId: protocol.id,
        itemId: category.id,
        preferences: {
          displayMode: DisplayModeEnum.Background,
          supportGroupName: ' Groupe A ',
        },
      });
      expect(updatedCategory.graphPreferences).toMatchObject({
        displayMode: DisplayModeEnum.Background,
        supportGroupName: 'Groupe A',
      });

      const resolved =
        await protocols.items.getObservableGraphPreferencesWithInheritance({
          protocolId: protocol.id,
          observableId: observable.id,
        });
      expect(resolved).toEqual({ showLabel: true });
    });

    it('garde une seule cible d’arrière-plan : la dernière réglée', async () => {
      const { protocol, category } = await createChronicle();
      const items = JSON.parse(protocol.items) as ProtocolItem[];
      const other = items[1];

      const onCategory = await protocols.items.updateItemGraphPreferences({
        protocolId: protocol.id,
        itemId: category.id,
        preferences: {
          displayMode: DisplayModeEnum.Background,
          supportCategoryId: other.id,
        },
      });
      expect(onCategory.graphPreferences?.supportCategoryId).toBe(other.id);

      const switched = await protocols.items.updateItemGraphPreferences({
        protocolId: protocol.id,
        itemId: category.id,
        preferences: { supportGroupName: 'Groupe A' },
      });
      expect(switched.graphPreferences).toMatchObject({
        supportGroupName: 'Groupe A',
        supportCategoryId: null,
      });

      const back = await protocols.items.updateItemGraphPreferences({
        protocolId: protocol.id,
        itemId: category.id,
        preferences: { supportCategoryId: other.id },
      });
      expect(back.graphPreferences).toMatchObject({
        supportCategoryId: other.id,
        supportGroupName: null,
      });
    });

    it('efface supportGroupName hors arrière-plan et l’ignore sur un observable', async () => {
      const { protocol, category, observable } = await createChronicle();

      const updatedCategory = await protocols.items.updateItemGraphPreferences({
        protocolId: protocol.id,
        itemId: category.id,
        preferences: { supportGroupName: 'Groupe A' },
      });
      expect(updatedCategory.graphPreferences?.supportGroupName).toBeNull();

      const updatedObservable =
        await protocols.items.updateItemGraphPreferences({
          protocolId: protocol.id,
          itemId: observable.id,
          preferences: { supportGroupName: 'Groupe A' },
        });
      expect(updatedObservable.graphPreferences?.supportGroupName).toBe(
        undefined,
      );
    });

    describe('mode trait vertical', () => {
      async function withDiscrete(): Promise<{
        protocol: Protocol;
        continuous: ProtocolItem;
        discrete: ProtocolItem;
      }> {
        const { protocol, category } = await createChronicle();
        const discrete = JSON.parse(protocol.items)[1] as ProtocolItem;
        await protocols.items.editCategory({
          protocolId: protocol.id,
          categoryId: discrete.id,
          action: ProtocolItemActionEnum.Discrete,
        });
        return { protocol, continuous: category, discrete };
      }

      it('est conservé sur une catégorie ponctuelle, avec sa cible', async () => {
        const { protocol, continuous, discrete } = await withDiscrete();
        const onGroup = await protocols.items.updateItemGraphPreferences({
          protocolId: protocol.id,
          itemId: discrete.id,
          preferences: {
            displayMode: DisplayModeEnum.VerticalLine,
            supportGroupName: 'Vie',
          },
        });
        expect(onGroup.graphPreferences).toMatchObject({
          displayMode: DisplayModeEnum.VerticalLine,
          supportGroupName: 'Vie',
        });

        const colored = await protocols.items.updateItemGraphPreferences({
          protocolId: protocol.id,
          itemId: discrete.id,
          preferences: { color: '#123456' },
        });
        expect(colored.graphPreferences).toMatchObject({
          displayMode: DisplayModeEnum.VerticalLine,
          supportGroupName: 'Vie',
        });

        const onCategory = await protocols.items.updateItemGraphPreferences({
          protocolId: protocol.id,
          itemId: discrete.id,
          preferences: { supportCategoryId: continuous.id },
        });
        expect(onCategory.graphPreferences).toMatchObject({
          displayMode: DisplayModeEnum.VerticalLine,
          supportCategoryId: continuous.id,
          supportGroupName: null,
        });

        // Renommer la catégorie ne la remet pas en Normal.
        await protocols.items.editCategory({
          protocolId: protocol.id,
          categoryId: discrete.id,
          name: 'Jalons',
        });
        const stored = await dataSource
          .getRepository(Protocol)
          .findOneByOrFail({ id: protocol.id });
        const renamed = (JSON.parse(stored.items) as ProtocolItem[])[1];
        expect(renamed.graphPreferences).toMatchObject({
          displayMode: DisplayModeEnum.VerticalLine,
          supportCategoryId: continuous.id,
        });
      });

      it('retombe en Normal sur une catégorie continue', async () => {
        const { protocol, category } = await createChronicle();
        const updated = await protocols.items.updateItemGraphPreferences({
          protocolId: protocol.id,
          itemId: category.id,
          preferences: {
            displayMode: DisplayModeEnum.VerticalLine,
            supportGroupName: 'Vie',
          },
        });
        expect(updated.graphPreferences).toMatchObject({
          displayMode: DisplayModeEnum.Normal,
          supportGroupName: null,
        });
      });

      it('retombe en Normal quand la catégorie devient continue', async () => {
        const { protocol, discrete } = await withDiscrete();
        await protocols.items.updateItemGraphPreferences({
          protocolId: protocol.id,
          itemId: discrete.id,
          preferences: {
            displayMode: DisplayModeEnum.VerticalLine,
            supportGroupName: 'Vie',
          },
        });
        await protocols.items.editCategory({
          protocolId: protocol.id,
          categoryId: discrete.id,
          action: ProtocolItemActionEnum.Continuous,
        });
        const stored = await dataSource
          .getRepository(Protocol)
          .findOneByOrFail({ id: protocol.id });
        const updated = (JSON.parse(stored.items) as ProtocolItem[])[1];
        expect(updated.graphPreferences).toMatchObject({
          displayMode: DisplayModeEnum.Normal,
          supportCategoryId: null,
          supportGroupName: null,
        });
      });

      it('n’est plus une cible d’arrière-plan une fois en trait vertical', async () => {
        const { protocol, continuous, discrete } = await withDiscrete();
        await protocols.items.updateItemGraphPreferences({
          protocolId: protocol.id,
          itemId: continuous.id,
          preferences: {
            displayMode: DisplayModeEnum.Background,
            supportCategoryId: discrete.id,
          },
        });
        await protocols.items.updateItemGraphPreferences({
          protocolId: protocol.id,
          itemId: discrete.id,
          preferences: { displayMode: DisplayModeEnum.VerticalLine },
        });
        const stored = await dataSource
          .getRepository(Protocol)
          .findOneByOrFail({ id: protocol.id });
        const background = (JSON.parse(stored.items) as ProtocolItem[])[0];
        expect(background.graphPreferences?.supportCategoryId).toBeNull();

        const refused = await protocols.items.updateItemGraphPreferences({
          protocolId: protocol.id,
          itemId: continuous.id,
          preferences: { supportCategoryId: discrete.id },
        });
        expect(refused.graphPreferences?.supportCategoryId).toBeNull();
      });
    });

    it('fusionne les nouvelles clés de meta avec l’existant', async () => {
      const { observation } = await createChronicle();
      await observations.update(
        observation.id,
        { meta: { timeDisplayFormat: 'dateOnly' } },
        { mergeMeta: true },
      );
      await observations.update(
        observation.id,
        {
          meta: {
            graphTimeRange: {
              start: '2026-01-01T00:00:00.000Z',
              end: '2026-02-01T00:00:00.000Z',
            },
          },
        },
        { mergeMeta: true },
      );
      const stored = await dataSource
        .getRepository(Observation)
        .findOneByOrFail({ id: observation.id });
      expect(stored.meta).toEqual({
        timeDisplayFormat: 'dateOnly',
        graphTimeRange: {
          start: '2026-01-01T00:00:00.000Z',
          end: '2026-02-01T00:00:00.000Z',
        },
      });
    });

    it('ne remplace jamais la copie des relevés d’origine', async () => {
      const { observation } = await createChronicle();
      const patch = async (meta: Record<string, unknown>) =>
        (
          await observations.update(
            observation.id,
            { meta },
            { mergeMeta: true },
          )
        ).meta;
      const original = { v: 1, readings: '{}' };
      await patch({ originalReadings: null });
      await patch({ originalReadings: original });
      for (const other of [{ v: 1, readings: 'autre' }, null]) {
        expect(
          await patch({ originalReadings: other, autre: other }),
        ).toMatchObject({ originalReadings: original, autre: other });
      }
    });
  });
});
