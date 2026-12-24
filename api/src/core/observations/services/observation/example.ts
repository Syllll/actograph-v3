import { Observation } from '@core/observations/entities/observation.entity';
import { ObservationRepository } from '@core/observations/repositories/obsavation.repository';
import { ActivityGraphService } from '../activity-graph.service';
import { ProtocolService } from '../protocol/index.service';
import { ReadingService } from '../reading.service';
import { ObservationService } from './index.service';
import {
  ObservationType,
  ObservationModeEnum,
  ReadingTypeEnum,
  ProtocolItemActionEnum,
  DisplayModeEnum,
  buildChronicleCreation,
} from '@actograph/core';
import { EntityManager, IsNull } from 'typeorm';
import { NotFoundException } from '@nestjs/common';

interface ExampleDefinition {
  key: string;
  version: string;
  create: (manager?: EntityManager) => Promise<void>;
  /**
   * Vrai si la copie recale les relevés pour que le dernier tombe à l'instant
   * de la copie. Utile pour une démonstration horodatée en temps réel, à
   * proscrire pour un exemple daté (le Parcours couvre 2009 à 2024).
   */
  rebaseReadingsOnCopy: boolean;
}

export class Example {
  // Default example key, used when no exampleKey is provided to cloneExampleObservation.
  public static readonly DEFAULT_EXAMPLE_KEY = 'default';
  // Chronique d'exemple du modèle Parcours, copiée seulement à la demande.
  public static readonly PARCOURS_EXAMPLE_KEY = 'parcours';

  // List of all integrated examples to seed and keep up to date.
  // Each example is identified by a unique key and has a version
  // (matching the last word of its description) used to trigger re-seed.
  private readonly examples: ExampleDefinition[] = [
    {
      key: 'default',
      version: 'v0.0.1',
      create: (manager) => this.createExampleObservation(manager),
      rebaseReadingsOnCopy: true,
    },
    {
      key: 'faire-le-cafe',
      version: 'v0.0.2',
      create: (manager) => this.createFaireLeCafeExampleObservation(manager),
      rebaseReadingsOnCopy: true,
    },
    {
      key: Example.PARCOURS_EXAMPLE_KEY,
      version: 'v0.0.2',
      create: (manager) => this.createParcoursExampleObservation(manager),
      rebaseReadingsOnCopy: false,
    },
  ];

  constructor(
    private readonly observationService: ObservationService,
    private readonly observationRepository: ObservationRepository,
    private readonly protocolService: ProtocolService,
    private readonly readingService: ReadingService,
    private readonly activityGraphService: ActivityGraphService,
  ) {}

  /**
   * Indique si la copie de l'exemple `key` recale ses relevés sur maintenant.
   * Une clé inconnue garde le comportement historique (recalage).
   */
  public rebasesReadingsOnCopy(key: string | null | undefined): boolean {
    const example = this.examples.find((candidate) => candidate.key === key);
    return example ? example.rebaseReadingsOnCopy : true;
  }

  public async checkExampleAndRecreateItIfNeeded() {
    const connection = this.observationRepository.manager.connection;
    if (connection.options.type !== 'postgres') return this.seedExamples();
    return connection.transaction('READ COMMITTED', async (manager) => {
      await this.observationRepository.lockExampleInitialization(manager);
      await this.seedExamples(manager);
    });
  }

  private async seedExamples(manager?: EntityManager) {
    const repository =
      manager?.getRepository(Observation) ?? this.observationRepository;
    for (const example of this.examples) {
      // Find the example observation by its key (and type).
      const observation = await repository.findOne({
        where: {
          type: ObservationType.Example,
          exampleKey: example.key,
          ...(manager && { user: IsNull() }),
        },
      });

      if (!observation) {
        console.info(
          `Example observation "${example.key}" not found, creating it...`,
        );
        await example.create(manager);
        continue;
      }

      // Check the version of the observation, which is the last word of its description.
      const version = observation.description?.split(' ').pop();
      if (version !== example.version) {
        console.info(
          `Example observation "${example.key}" version is outdated, recreating it...`,
        );
        // Use ObservationService.delete to clean protocol / activity graph /
        // readings first; a raw repository.delete hits SQLite FK constraints.
        await this.observationService.delete(observation.id, manager);
        await example.create(manager);
      }
    }
  }

  public async cloneExampleObservation(
    userId: number,
    exampleKey: string = Example.DEFAULT_EXAMPLE_KEY,
  ): Promise<Observation> {
    // Find the example observation by its key.
    const exampleObservation = await this.observationRepository.findOne({
      where: {
        type: ObservationType.Example,
        exampleKey,
      },
    });
    if (!exampleObservation) {
      throw new NotFoundException(
        `Example observation "${exampleKey}" not found`,
      );
    }

    // Clone the example observation.
    const clonedObservation = await this.observationService.clone(
      exampleObservation.id,
      userId,
    );
    return clonedObservation;
  }

  /**
   * This function creates an example observation with a protocol and a few readings
   * The example observation is loaded when the application is opened to great the user.
   */
  public async createExampleObservation(manager?: EntityManager) {
    const repository =
      manager?.getRepository(Observation) ?? this.observationRepository;
    // First create the observation entity
    const observationObj = repository.create({
      name: 'Example Observation',
      description: 'This the exemple observation. v0.0.1',
      type: ObservationType.Example,
      exampleKey: 'default',
    });

    // Save the observation in the db
    const observation = await repository.save(observationObj);

    // ********** Create the protocol **********

    const protocol = await this.protocolService.create(
      {
        name: 'Example Protocol',
        description: 'This is an example protocol',
        observationId: observation.id,
      },
      manager,
    );

    // Add the position category
    const positionCategory = await this.protocolService.items.addCategory(
      {
        protocolId: protocol.id,
        order: 0,
        name: 'Position',
        description: 'This is the position category',
      },
      manager,
    );
    await this.protocolService.items.addObservable(
      {
        protocolId: protocol.id,
        categoryId: positionCategory.id,
        name: 'Debout',
      },
      manager,
    );
    await this.protocolService.items.addObservable(
      {
        protocolId: protocol.id,
        categoryId: positionCategory.id,
        name: 'Assis',
      },
      manager,
    );
    await this.protocolService.items.addObservable(
      {
        protocolId: protocol.id,
        categoryId: positionCategory.id,
        name: 'Autre Position',
      },
      manager,
    );

    // Add the action category
    const actionCategory = await this.protocolService.items.addCategory(
      {
        protocolId: protocol.id,
        order: 1,
        name: 'Action',
        description: 'This is the action category',
      },
      manager,
    );
    await this.protocolService.items.addObservable(
      {
        protocolId: protocol.id,
        categoryId: actionCategory.id,
        name: 'Chercher',
      },
      manager,
    );
    await this.protocolService.items.addObservable(
      {
        protocolId: protocol.id,
        categoryId: actionCategory.id,
        name: 'Se lever',
      },
      manager,
    );
    await this.protocolService.items.addObservable(
      {
        protocolId: protocol.id,
        categoryId: actionCategory.id,
        name: 'Autre Action',
      },
      manager,
    );

    // ********** Create the readings **********

    // Add a few readings:
    // - Start
    // - Chercher
    // - Debout
    // - Assis
    // - Autre Position
    // - Se lever
    // - Chercher
    // - Pause start
    // - Pause end
    // - Debout
    // - Assis
    // - Autre Position
    // - End

    const readings = [
      {
        name: 'Start',
        type: ReadingTypeEnum.START,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:00'),
      },
      {
        name: 'Chercher',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:01'),
      },
      {
        name: 'Debout',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:02'),
      },
      {
        name: 'Assis',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:03'),
      },
      {
        name: 'Autre Position',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:04'),
      },
      {
        name: 'Se lever',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:05'),
      },
      {
        name: 'Chercher',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:06'),
      },
      {
        name: 'Pause start',
        type: ReadingTypeEnum.PAUSE_START,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:07'),
      },
      {
        name: 'Pause end',
        type: ReadingTypeEnum.PAUSE_END,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:08'),
      },
      {
        name: 'Debout',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:09'),
      },
      {
        name: 'Assis',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:10'),
      },
      {
        name: 'Autre Position',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:11'),
      },
      {
        name: 'End',
        type: ReadingTypeEnum.STOP,
        observationId: observation.id,
        dateTime: new Date('2025/01/01 12:00:12'),
      },
    ];
    await this.readingService.createMany(readings, manager);

    // Create the activity graph
    await this.activityGraphService.create(
      {
        observationId: observation.id,
      },
      manager,
    );
  }

  /**
   * Integrated example "Faire le café".
   *
   * Protocol seeded from the .jchronic export
   * (exemple_Faire_le_caf__2026-07-04.jchronic): 3 categories
   * (Lieu [continuous], Action [continuous], Evènements [discrete]) with their
   * observables. The .jchronic contains no readings, so a coherent reading
   * sequence is authored here to make the activity graph meaningful for
   * students (all reading names reference observables that exist in the
   * protocol).
   */
  public async createFaireLeCafeExampleObservation(manager?: EntityManager) {
    const repository =
      manager?.getRepository(Observation) ?? this.observationRepository;
    // First create the observation entity
    const observationObj = repository.create({
      name: 'Exemple Faire le café',
      description: 'Exemple Faire le café. v0.0.2',
      type: ObservationType.Example,
      exampleKey: 'faire-le-cafe',
      mode: ObservationModeEnum.Calendar,
    });

    // Save the observation in the db
    const observation = await repository.save(observationObj);

    // ********** Create the protocol **********

    const protocol = await this.protocolService.create(
      {
        name: 'Exemple Faire le café',
        description: 'This is an example protocol',
        observationId: observation.id,
      },
      manager,
    );

    // Add the "Lieu" category (continuous)
    const lieuCategory = await this.protocolService.items.addCategory(
      {
        protocolId: protocol.id,
        order: 0,
        name: 'Lieu',
        description: 'This is the position category',
        action: ProtocolItemActionEnum.Continuous,
      },
      manager,
    );
    for (const name of ['Cuisine', 'Salon', 'Autre Lieu']) {
      await this.protocolService.items.addObservable(
        {
          protocolId: protocol.id,
          categoryId: lieuCategory.id,
          name,
        },
        manager,
      );
    }

    // Add the "Action" category (continuous)
    const actionCategory = await this.protocolService.items.addCategory(
      {
        protocolId: protocol.id,
        order: 1,
        name: 'Action',
        description: 'This is the action category',
        action: ProtocolItemActionEnum.Continuous,
      },
      manager,
    );
    for (const name of [
      'Préparer le café',
      'Verser le café',
      'Boire le café',
      'Autre Action',
    ]) {
      await this.protocolService.items.addObservable(
        {
          protocolId: protocol.id,
          categoryId: actionCategory.id,
          name,
        },
        manager,
      );
    }

    // Add the "Evènements" category (discrete)
    const evenementsCategory = await this.protocolService.items.addCategory(
      {
        protocolId: protocol.id,
        order: 2,
        name: 'Evènements',
        action: ProtocolItemActionEnum.Discrete,
      },
      manager,
    );
    for (const name of ['Téléphone', 'Sifflement cafetière']) {
      await this.protocolService.items.addObservable(
        {
          protocolId: protocol.id,
          categoryId: evenementsCategory.id,
          name,
        },
        manager,
      );
    }

    // ********** Create the readings **********
    // Scénario cohérent « faire le café » : tous les noms correspondent à des
    // observables du protocole (Lieu/Action/Evènements) ou à des marqueurs
    // (Start/End/Pause).

    const readings = [
      {
        name: 'Start',
        type: ReadingTypeEnum.START,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:00.000Z'),
      },
      {
        name: 'Cuisine',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:01.000Z'),
      },
      {
        name: 'Préparer le café',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:02.000Z'),
      },
      {
        name: 'Sifflement cafetière',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:03.000Z'),
      },
      {
        name: 'Verser le café',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:04.000Z'),
      },
      {
        name: 'Boire le café',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:05.000Z'),
      },
      {
        name: 'Salon',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:06.000Z'),
      },
      {
        name: 'Téléphone',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:07.000Z'),
      },
      {
        name: 'Pause start',
        type: ReadingTypeEnum.PAUSE_START,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:08.000Z'),
      },
      {
        name: 'Pause end',
        type: ReadingTypeEnum.PAUSE_END,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:09.000Z'),
      },
      {
        name: 'Cuisine',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:10.000Z'),
      },
      {
        name: 'Boire le café',
        type: ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:11.000Z'),
      },
      {
        name: 'End',
        type: ReadingTypeEnum.STOP,
        observationId: observation.id,
        dateTime: new Date('2025-01-01T11:00:12.000Z'),
      },
    ];
    await this.readingService.createMany(readings, manager);

    // Create the activity graph
    await this.activityGraphService.create(
      {
        observationId: observation.id,
      },
      manager,
    );
  }

  /**
   * Chronique d'exemple du modèle Parcours : parcours professionnel
   * entièrement fictif sur une quinzaine d'années (2009-2024), trois grandes
   * catégories, six sous-catégories à fin explicite affichées en frises, et
   * des événements ponctuels dessinés en traits verticaux sur tout le graphe.
   * Les relevés sont datés à midi, heure de Paris.
   */
  public async createParcoursExampleObservation(manager?: EntityManager) {
    const repository =
      manager?.getRepository(Observation) ?? this.observationRepository;
    const groups = ['Emploi', 'Formation', 'Lieu de vie'];
    // Un vrai Parcours : type déclaré, interface par défaut du type.
    const { mode, meta } = buildChronicleCreation('parcours');
    const observation = await repository.save(
      repository.create({
        name: 'Exemple Parcours',
        description:
          'Exemple de parcours professionnel fictif sur quinze ans. v0.0.2',
        type: ObservationType.Example,
        exampleKey: Example.PARCOURS_EXAMPLE_KEY,
        mode,
        meta: {
          ...meta,
          timeZone: 'Europe/Paris',
          categoryGroups: groups.map((name) => ({ name, showTitle: true })),
        },
      }),
    );

    const protocol = await this.protocolService.create(
      {
        name: 'Exemple Parcours',
        description: 'Protocole de parcours fictif',
        observationId: observation.id,
      },
      manager,
    );

    // [catégorie, groupe, observables et couleurs]
    const categories: Array<[string, string | null, Array<[string, string]>]> =
      [
        [
          'Poste',
          'Emploi',
          [
            ['Assistante de recherche', '#93c5fd'],
            ['Chargée d’études', '#3b82f6'],
            ['Responsable de projet', '#1e40af'],
          ],
        ],
        [
          'Employeur',
          'Emploi',
          [
            ['Bureau d’études Alpha', '#fcd34d'],
            ['Coopérative Beta', '#f59e0b'],
            ['Agence Gamma', '#b45309'],
          ],
        ],
        [
          'Formation',
          'Formation',
          [
            ['Master', '#6ee7b7'],
            ['Certificat de gestion de projet', '#10b981'],
            ['Bilan de compétences', '#047857'],
          ],
        ],
        [
          'Langues',
          'Formation',
          [
            ['Anglais professionnel', '#c4b5fd'],
            ['Langue des signes', '#7c3aed'],
          ],
        ],
        [
          'Ville',
          'Lieu de vie',
          [
            ['Grenoble', '#fda4af'],
            ['Nantes', '#f43f5e'],
            ['Lyon', '#9f1239'],
          ],
        ],
      ];
    let order = 0;
    for (const [name, group, observables] of categories) {
      const category = await this.protocolService.items.addCategory(
        {
          protocolId: protocol.id,
          order: order++,
          name,
          action: ProtocolItemActionEnum.Continuous,
          meta: { group, explicitEnd: true },
          graphPreferences: { displayMode: DisplayModeEnum.Frieze },
        },
        manager,
      );
      for (const [index, [observableName, color]] of observables.entries()) {
        await this.protocolService.items.addObservable(
          {
            protocolId: protocol.id,
            categoryId: category.id,
            name: observableName,
            order: index,
            graphPreferences: { color, showLabel: true },
          },
          manager,
        );
      }
    }
    const events = await this.protocolService.items.addCategory(
      {
        protocolId: protocol.id,
        order: order++,
        name: 'Événements',
        action: ProtocolItemActionEnum.Discrete,
        graphPreferences: {
          displayMode: DisplayModeEnum.VerticalLine,
          supportCategoryId: null,
        },
      },
      manager,
    );
    for (const [index, [observableName, color]] of [
      ['Naissance d’un enfant', '#db2777'],
      ['Prix de l’innovation', '#ca8a04'],
      ['Création d’une association', '#0f766e'],
    ].entries()) {
      await this.protocolService.items.addObservable(
        {
          protocolId: protocol.id,
          categoryId: events.id,
          name: observableName,
          order: index,
          graphPreferences: { color, showLabel: true },
        },
        manager,
      );
    }

    // [date (midi à Paris), relevé] ; « Fin · <catégorie> » termine une plage.
    const rows: Array<[string, string, ReadingTypeEnum?]> = [
      ['2009-01-01T11:00:00.000Z', 'Début', ReadingTypeEnum.START],
      ['2009-01-01T11:00:00.000Z', 'Grenoble'],
      ['2009-01-05T11:00:00.000Z', 'Master'],
      ['2009-06-30T10:00:00.000Z', 'Fin · Formation'],
      ['2009-09-01T10:00:00.000Z', 'Assistante de recherche'],
      ['2009-09-01T10:00:00.000Z', 'Bureau d’études Alpha'],
      ['2012-01-31T11:00:00.000Z', 'Fin · Poste'],
      ['2012-01-31T11:00:00.000Z', 'Fin · Employeur'],
      ['2012-03-15T11:00:00.000Z', 'Nantes'],
      ['2012-04-02T10:00:00.000Z', 'Chargée d’études'],
      ['2012-04-02T10:00:00.000Z', 'Coopérative Beta'],
      ['2013-01-07T11:00:00.000Z', 'Anglais professionnel'],
      ['2013-06-28T10:00:00.000Z', 'Fin · Langues'],
      ['2014-05-20T10:00:00.000Z', 'Naissance d’un enfant'],
      ['2015-09-01T10:00:00.000Z', 'Certificat de gestion de projet'],
      ['2016-06-30T10:00:00.000Z', 'Fin · Formation'],
      ['2017-03-01T11:00:00.000Z', 'Responsable de projet'],
      ['2018-11-15T11:00:00.000Z', 'Prix de l’innovation'],
      ['2019-08-26T10:00:00.000Z', 'Lyon'],
      ['2019-09-02T10:00:00.000Z', 'Agence Gamma'],
      ['2020-09-07T10:00:00.000Z', 'Langue des signes'],
      ['2021-03-10T11:00:00.000Z', 'Création d’une association'],
      ['2021-06-25T10:00:00.000Z', 'Fin · Langues'],
      ['2023-06-30T10:00:00.000Z', 'Fin · Poste'],
      ['2023-06-30T10:00:00.000Z', 'Fin · Employeur'],
      ['2023-09-04T10:00:00.000Z', 'Bilan de compétences'],
      ['2024-01-31T11:00:00.000Z', 'Fin · Formation'],
      ['2024-12-31T11:00:00.000Z', 'Fin', ReadingTypeEnum.STOP],
    ];
    await this.readingService.createMany(
      rows.map(([dateTime, name, type]) => ({
        name,
        type: type ?? ReadingTypeEnum.DATA,
        observationId: observation.id,
        dateTime: new Date(dateTime),
      })),
      manager,
    );

    await this.activityGraphService.create(
      { observationId: observation.id },
      manager,
    );
  }
}
