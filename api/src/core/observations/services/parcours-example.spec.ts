import 'reflect-metadata';
import { DataSource } from 'typeorm';
import {
  DisplayModeEnum,
  getEffectiveDisplayMode,
  hasMissingStopReading,
  ObservationType,
  readingsToRanges,
  ReadingTypeEnum,
  resolveChronicleInterface,
  resolveChronicleType,
  type IProtocolItem,
  type IReading,
} from '@actograph/core';
import { AllEntities } from '../../../database/all-entities';
import { User } from '../../users/entities/user.entity';
import { ActivityGraph } from '../entities/activity-graph.entity';
import { Observation } from '../entities/observation.entity';
import { Protocol } from '../entities/protocol.entity';
import { Reading } from '../entities/reading.entity';
import { ActivityGraphRepository } from '../repositories/activity-graph.repository';
import { ObservationRepository } from '../repositories/obsavation.repository';
import { ProtocolRepository } from '../repositories/protocol.repository';
import { ReadingRepository } from '../repositories/reading.repository';
import { ActivityGraphService } from './activity-graph.service';
import { Example } from './observation/example';
import { ObservationService } from './observation/index.service';
import { ProtocolService } from './protocol/index.service';
import { ReadingService } from './reading.service';

describe("chronique d'exemple Parcours", () => {
  let db: DataSource;
  let observations: ObservationService;
  let owner: User;

  beforeEach(async () => {
    db = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      synchronize: true,
      entities: AllEntities,
    }).initialize();
    owner = await db.manager.save(new User({ firstname: 'Owner' }));
    const protocols = new ProtocolService(
      new ProtocolRepository(Protocol, db.manager),
    );
    const readings = new ReadingService(
      new ReadingRepository(Reading, db.manager),
      {} as ObservationService,
    );
    observations = new ObservationService(
      new ObservationRepository(Observation, db.manager),
      protocols,
      new ActivityGraphService(
        new ActivityGraphRepository(ActivityGraph, db.manager),
      ),
      readings,
    );
  });

  afterEach(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  it('est préparé sans propriétaire, puis copié seulement à la demande', async () => {
    await observations.example.checkExampleAndRecreateItIfNeeded();
    const template = await db.manager.findOneOrFail(Observation, {
      where: { exampleKey: Example.PARCOURS_EXAMPLE_KEY },
      relations: ['user'],
    });
    expect(template.type).toBe(ObservationType.Example);
    expect(template.user).toBeNull();
    expect(
      await db.manager.countBy(Observation, { user: { id: owner.id } }),
    ).toBe(0);

    const copy = await observations.example.cloneExampleObservation(
      owner.id,
      Example.PARCOURS_EXAMPLE_KEY,
    );
    const saved = await db.manager.findOneOrFail(Observation, {
      where: { id: copy.id, user: { id: owner.id } },
      relations: ['readings', 'protocol'],
    });
    // Un vrai Parcours, ouvert dans son interface par défaut.
    expect(resolveChronicleType(saved)).toBe('parcours');
    expect(resolveChronicleInterface(saved)).toBe('atelier');
    expect(saved.meta).not.toHaveProperty('interface');
    expect(saved.meta).toMatchObject({
      chronicleType: 'parcours',
      entryMode: 'manual',
      timeZone: 'Europe/Paris',
      timeDisplayFormat: 'dateOnly',
      readingsView: 'ranges',
    });
    // L'exemple a son relevé Fin : ses statistiques s'affichent d'emblée.
    expect(saved.meta?.endRequired).toBe(true);
    expect(
      hasMissingStopReading((saved.readings ?? []) as unknown as IReading[]),
    ).toBe(false);

    const items = JSON.parse(saved.protocol?.items ?? '[]') as IProtocolItem[];
    const continuous = items.filter((item) => item.action === 'continuous');
    expect(continuous.map((item) => [item.name, item.meta?.group])).toEqual([
      ['Poste', 'Emploi'],
      ['Employeur', 'Emploi'],
      ['Formation', 'Formation'],
      ['Langues', 'Formation'],
      ['Ville', 'Lieu de vie'],
    ]);
    for (const category of continuous) {
      expect(category.meta?.explicitEnd).toBe(true);
      expect(getEffectiveDisplayMode(category)).toBe(DisplayModeEnum.Frieze);
    }
    const events = items.find((item) => item.action === 'discrete');
    expect(events && getEffectiveDisplayMode(events)).toBe(
      DisplayModeEnum.VerticalLine,
    );

    // Tout relevé désigne un observable du protocole ; chaque fin termine une plage.
    const names = new Set(
      items.flatMap((item) => (item.children ?? []).map((child) => child.name)),
    );
    const data = (saved.readings ?? []).filter(
      (reading) => reading.type === ReadingTypeEnum.DATA,
    );
    expect(data.filter((reading) => !names.has(reading.name ?? ''))).toEqual(
      [],
    );
    const ranges = readingsToRanges(
      (saved.readings ?? []) as unknown as IReading[],
      items,
    );
    expect(ranges.categories.every((c) => c.strayEnds.length === 0)).toBe(true);
    expect(
      ranges.categories
        .find((c) => c.categoryName === 'Poste')
        ?.ranges.map((range) => [range.observableName, range.endKind]),
    ).toEqual([
      ['Assistante de recherche', 'explicit'],
      ['Chargée d’études', 'next'],
      ['Responsable de projet', 'explicit'],
    ]);
  });

  it('garde à la copie les dates de l’exemple, sans les recaler sur maintenant', async () => {
    await observations.example.checkExampleAndRecreateItIfNeeded();
    const copy = await observations.example.cloneExampleObservation(
      owner.id,
      Example.PARCOURS_EXAMPLE_KEY,
    );
    const readings = await db.manager.find(Reading, {
      where: { observation: { id: copy.id } },
    });
    const at = (name: string) =>
      readings
        .filter((reading) => reading.name === name)
        .map((reading) => new Date(reading.dateTime).toISOString());
    expect(at('Master')).toEqual(['2009-01-05T11:00:00.000Z']);
    expect(at('Prix de l’innovation')).toEqual(['2018-11-15T11:00:00.000Z']);
    expect(at('Fin')).toEqual(['2024-12-31T11:00:00.000Z']);
  });

  it('recale encore les exemples de démonstration', () => {
    expect(
      observations.example.rebasesReadingsOnCopy(Example.PARCOURS_EXAMPLE_KEY),
    ).toBe(false);
    expect(
      observations.example.rebasesReadingsOnCopy(Example.DEFAULT_EXAMPLE_KEY),
    ).toBe(true);
    expect(observations.example.rebasesReadingsOnCopy('faire-le-cafe')).toBe(
      true,
    );
  });
});
