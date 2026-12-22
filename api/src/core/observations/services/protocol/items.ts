import { ProtocolRepository } from '@core/observations/repositories/protocol.repository';
import { ProtocolService } from './index.service';
import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import {
  Protocol,
  ProtocolItem,
  IGraphPreferences,
} from '@core/observations/entities/protocol.entity';
import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  STATE_END_OBSERVABLE_ROLE,
  buildStateEndObservableName,
  getStateEndObservable,
  isStateEndObservable,
  mergeGraphPreferences,
  renameCategoryGroupInList,
  getEffectiveDisplayMode,
  displayModeHasAxisRow,
  displayModeUsesSupportTarget,
  isEligibleBackgroundSupportCategory,
  isGraphCategoryType,
  normalizeProtocolItemAction,
  buildApplyProfileMeta,
  buildApplyProfileMetaPatch,
  buildRemoveProfileMeta,
  isLiveRecordingInProgress,
  type IReading,
} from '@actograph/core';
import { randomUUID } from 'node:crypto';
import { UpdateProtocolItemGraphPreferencesDto } from '../../dtos/protocol-item-graph-preferences.dto';
import { EntityManager, IsNull } from 'typeorm';
import { Reading } from '@core/observations/entities/reading.entity';
import { Observation } from '@core/observations/entities/observation.entity';
import {
  lockActiveObservationWrite,
  withObservationWriteTransaction,
} from '../observation-write-lock';

/** Observable de fin retiré provisoirement, remis s'il a des relevés. */
interface TentativeStateEndRemoval {
  categoryId: string;
  /** Position d'origine parmi les observables de la catégorie. */
  index: number;
  /** Nom porté par ses relevés au moment du retrait. */
  name: string;
  /** Observable à remettre (renommé avec la catégorie si besoin). */
  observable: ProtocolItem;
  rename: { from: string; to: string } | null;
}

export class Items {
  constructor(
    private readonly protocolService: ProtocolService,
    private readonly protocolRepository: ProtocolRepository,
  ) {}

  public getItemsAsJson(itemsStr: string | undefined): ProtocolItem[] {
    if (!itemsStr) {
      throw new InternalServerErrorException(
        'itemsStr is undefined, it should not.',
      );
    }

    return JSON.parse(itemsStr);
  }

  private async saveActiveItems(
    protocol: Partial<Protocol>,
    originalItems: string | undefined,
    manager?: EntityManager,
    /** Écritures liées (relevés, meta de la chronique), dans la même transaction. */
    afterSave?: (
      manager: EntityManager,
      observationId: number,
    ) => Promise<void>,
  ): Promise<void> {
    if (
      protocol.id == null ||
      protocol.items == null ||
      originalItems == null
    ) {
      throw new NotFoundException('Protocol was not found');
    }
    const repository =
      manager?.getRepository(Protocol) ?? this.protocolRepository;
    const source = await repository.findOne({
      where: { id: protocol.id },
      relations: ['observation'],
    });
    const observationId = source?.observation?.id;
    if (observationId == null)
      throw new NotFoundException('Observation not found');
    const save = async (manager: EntityManager) => {
      await lockActiveObservationWrite(manager, observationId);
      // Optimistic comparison protects against changes since the items were read.
      const result = await manager.update(
        Protocol,
        { id: protocol.id, deletedAt: IsNull(), items: originalItems },
        { items: protocol.items },
      );
      if (!result.affected) {
        throw new ConflictException(
          'Le protocole a changé. Actualisez-le avant de recommencer.',
        );
      }
      if (afterSave) await afterSave(manager, observationId);
    };
    if (manager) {
      await save(manager);
    } else {
      await withObservationWriteTransaction(
        this.protocolRepository.manager.connection,
        [observationId],
        save,
      );
    }
  }

  /** Chronique d'un protocole (pour les relevés et la meta). */
  private async findObservationId(protocolId: number): Promise<number> {
    const source = await this.protocolRepository.findOne({
      where: { id: protocolId },
      relations: ['observation'],
    });
    const observationId = source?.observation?.id;
    if (observationId == null)
      throw new NotFoundException('Observation not found');
    return observationId;
  }

  /** Renomme les relevés DATA d'un observable, dans la transaction donnée. */
  private async renameDataReadings(
    manager: EntityManager,
    observationId: number,
    from: string,
    to: string,
  ): Promise<void> {
    const repository = manager.getRepository(Reading);
    const readings = await repository.find({
      where: {
        observation: { id: observationId },
        name: from,
        type: ReadingTypeEnum.DATA,
      },
    });
    if (readings.length === 0) return;
    for (const reading of readings) reading.name = to;
    await repository.save(readings);
  }

  /** Noms de tous les observables du protocole, sauf `except`. */
  private observableNames(
    categories: ProtocolItem[],
    except?: ProtocolItem | null,
  ): string[] {
    return categories.flatMap((category) =>
      (category.children ?? [])
        .filter((child) => child !== except)
        .map((child) => child.name),
    );
  }

  /**
   * Une cible d'arrière-plan ou de trait vertical supprimée, ou devenue sans
   * ligne sur l'axe Y (arrière-plan, trait vertical), ne doit plus être
   * référencée.
   */
  private clearBackgroundSupportReferences(
    items: ProtocolItem[],
    targetId: string,
  ): void {
    for (const item of items) {
      if (
        item.id !== targetId &&
        item.graphPreferences?.supportCategoryId === targetId
      ) {
        item.graphPreferences.supportCategoryId = null;
      }
    }
  }

  public async addCategory(
    options: {
      protocolId: number;
      order: number;
      name: string;
      description?: string;
      action?: ProtocolItemActionEnum;
      meta?: Record<string, any>;
      graphPreferences?: IGraphPreferences;
    },
    manager?: EntityManager,
  ) {
    // Find the protocol
    const protocol = manager
      ? await manager.findOne(Protocol, {
          where: { id: options.protocolId },
          relations: ['user'],
        })
      : await this.protocolService.findOne(options.protocolId, {
          relations: ['user'],
        });
    if (!protocol) {
      throw new NotFoundException('Protocol was  not found');
    }

    const originalItems = protocol.items;

    // Get the array of categories
    const categories = this.getItemsAsJson(protocol.items);

    // Get the uuid of our new item
    const id = randomUUID();

    let order = options.order;

    // Insert the new category at the given order. If the order is not valid, adjust it.
    if (order < 0) {
      order = 0;
    } else if (order > categories.length) {
      order = categories.length;
    }

    const action = options.action || ProtocolItemActionEnum.Continuous;
    const isContinuous =
      normalizeProtocolItemAction(action) === ProtocolItemActionEnum.Continuous;
    // Mêmes règles que la mise à jour : fin explicite réservée aux catégories
    // continues, préférences graphiques cohérentes avec l'action.
    if (options.meta?.explicitEnd === true && !isContinuous) {
      throw new BadRequestException(
        'La fin explicite est réservée aux catégories continues.',
      );
    }
    let graphPreferences = options.graphPreferences;
    if (graphPreferences) {
      const normalized = {
        ...graphPreferences,
      } as UpdateProtocolItemGraphPreferencesDto;
      this.normalizeCategoryGraphPreferences(
        categories,
        { id, name: options.name, action, type: ProtocolItemTypeEnum.Category },
        normalized,
      );
      // Seules les clés envoyées, ou corrigées vers une valeur effective, sont
      // gardées : une valeur neutre ajoutée par les règles n'est pas stockée.
      const sent = graphPreferences as Record<string, unknown>;
      graphPreferences = Object.fromEntries(
        Object.entries(normalized).filter(
          ([key, value]) =>
            value !== undefined &&
            (key in sent ||
              (value !== null &&
                !(key === 'displayMode' && value === DisplayModeEnum.Normal))),
        ),
      ) as IGraphPreferences;
    }
    // Fin explicite demandée à la création : l'observable réservé est créé
    // avec la catégorie.
    const withStateEnd = options.meta?.explicitEnd === true;

    // Insert the new category at the given order.
    categories.splice(order, 0, {
      id,
      name: options.name,
      action,
      description: options.description,
      meta: options.meta,
      graphPreferences,
      type: ProtocolItemTypeEnum.Category,
      ...(withStateEnd
        ? {
            children: [
              {
                id: randomUUID(),
                name: buildStateEndObservableName(
                  options.name,
                  this.observableNames(categories),
                ),
                type: ProtocolItemTypeEnum.Observable,
                meta: { role: STATE_END_OBSERVABLE_ROLE },
              },
            ],
          }
        : {}),
    });

    // Update the protocol with the new items
    protocol.items = JSON.stringify(categories);

    // Save the protocol
    await this.saveActiveItems(protocol, originalItems, manager);

    // Return the new category
    return categories[order];
  }

  public async removeItem(options: { protocolId: number; itemId: string }) {
    // Find the protocol
    const protocol = await this.protocolService.findOne(options.protocolId, {
      relations: [],
    });
    if (!protocol) {
      throw new NotFoundException('Protocol was not found');
    }

    const originalItems = protocol.items;

    // Get the array of items
    const items = this.getItemsAsJson(protocol.items);

    const findAndRemoveItemFromJson = (items: ProtocolItem[], id: string) => {
      // Loop through the items and find the item to remove
      for (const item of items) {
        if (item.id === id) {
          // Remove the item
          items.splice(items.indexOf(item), 1);
          return;
        }

        if (item.children) {
          for (const child of item.children) {
            if (child.id === id) {
              if (isStateEndObservable(child)) {
                throw new BadRequestException(
                  "L'observable de fin d'une catégorie ne peut pas être supprimé seul.",
                );
              }
              item.children.splice(item.children.indexOf(child), 1);
              return;
            }
          }
        }
      }

      throw new NotFoundException('Item was not found');
    };

    findAndRemoveItemFromJson(items, options.itemId);
    this.clearBackgroundSupportReferences(items, options.itemId);

    // Update the protocol with the new items
    protocol.items = JSON.stringify(items);

    // Save the protocol
    await this.saveActiveItems(protocol, originalItems);
  }

  public async removeCategory(options: {
    protocolId: number;
    categoryId: string;
  }) {
    // Find the protocol
    const protocol = await this.protocolService.findOne(options.protocolId, {
      relations: ['user'],
    });
    if (!protocol) {
      throw new NotFoundException('Protocol was not found');
    }

    const originalItems = protocol.items;

    // Get the array of categories
    const categories = this.getItemsAsJson(protocol.items);

    // Find the category to remove
    const categoryIndex = categories.findIndex(
      (c) => c.id === options.categoryId,
    );

    if (categoryIndex === -1) {
      throw new NotFoundException('Category was not found');
    }

    // Remove the category
    categories.splice(categoryIndex, 1);
    this.clearBackgroundSupportReferences(categories, options.categoryId);

    // Update the protocol with the new items
    protocol.items = JSON.stringify(categories);

    // Save the protocol
    await this.saveActiveItems(protocol, originalItems);

    // Return the new items
    return categories;
  }

  public async editCategory(options: {
    protocolId: number;
    categoryId: string;
    name?: string;
    description?: string;
    action?: ProtocolItemActionEnum;
    order?: number;
    meta?: Record<string, any>;
  }) {
    const { protocolId, categoryId, order, ...categoryUpdates } = options;
    // Find the protocol
    const protocol = await this.protocolService.findOne(protocolId, {
      relations: ['user'],
    });
    if (!protocol) {
      throw new NotFoundException('Protocol was not found');
    }

    const originalItems = protocol.items;

    // Get the array of categories
    const categories = this.getItemsAsJson(protocol.items);

    // Find the category to edit
    const categoryIndex = categories.findIndex((c) => c.id === categoryId);

    if (categoryIndex === -1) {
      throw new NotFoundException('Category was not found');
    }

    /**
     * Création d'une copie de la catégorie avec les propriétés mises à jour
     *
     * IMPORTANT: Protection contre l'écrasement des valeurs existantes
     *
     * 1. Exclusion des propriétés techniques (categoryId, protocolId) qui ne font
     *    pas partie des données de la catégorie elle-même
     *
     * 2. Filtrage des valeurs undefined pour éviter d'écraser les valeurs existantes
     *    lors d'une mise à jour partielle (ex: mise à jour uniquement de meta.position)
     *
     * Cela garantit que :
     * - Les champs non fournis (undefined) ne remplacent pas les valeurs existantes
     * - Les valeurs existantes (nom, description, action, children, etc.) sont préservées
     * - Seuls les champs explicitement fournis sont mis à jour
     *
     * Exemple : Si options = { meta: { position: {...} } }, le nom, la description
     * et les autres champs de la catégorie restent inchangés.
     */
    // Filter out undefined values to avoid overwriting existing values
    const filteredUpdates = Object.fromEntries(
      Object.entries(categoryUpdates).filter(
        ([, value]) => value !== undefined,
      ),
    );
    if (options.meta !== undefined) {
      filteredUpdates.meta = {
        ...(categories[categoryIndex].meta || {}),
        ...options.meta,
      };
    }
    const updatedCategory = {
      ...categories[categoryIndex],
      ...filteredUpdates,
    };

    const { readingRename, tentativeEndRemoval } = this.applyStateEndChanges(
      categories,
      categories[categoryIndex],
      updatedCategory,
      options,
    );

    // Coherence rule: discrete categories cannot use Background/Frieze display
    // modes (Vertical line is kept); continuous ones cannot use Vertical line.
    const updatedAction = normalizeProtocolItemAction(updatedCategory.action);
    const updatedMode = updatedCategory.graphPreferences?.displayMode;
    if (
      updatedAction === ProtocolItemActionEnum.Discrete &&
      updatedMode !== DisplayModeEnum.VerticalLine
    ) {
      updatedCategory.graphPreferences = {
        ...(updatedCategory.graphPreferences || {}),
        displayMode: DisplayModeEnum.Normal,
        supportCategoryId: null,
      };
    } else if (
      updatedAction === ProtocolItemActionEnum.Continuous &&
      updatedMode === DisplayModeEnum.VerticalLine
    ) {
      updatedCategory.graphPreferences = {
        ...(updatedCategory.graphPreferences || {}),
        displayMode: DisplayModeEnum.Normal,
        supportCategoryId: null,
        supportGroupName: null,
      };
    }

    // Handle order change if specified
    if (order !== undefined && order !== categoryIndex) {
      let newOrder = order;

      // Validate and adjust the order if needed
      if (newOrder < 0) {
        newOrder = 0;
      } else if (newOrder >= categories.length) {
        newOrder = categories.length - 1;
      }

      // Remove the category from its current position
      categories.splice(categoryIndex, 1);

      // Insert it at the new position
      categories.splice(newOrder, 0, updatedCategory);
    } else {
      // Just update the category in place
      categories[categoryIndex] = updatedCategory;
    }

    // Update the protocol with the new items
    protocol.items = JSON.stringify(categories);

    // Save the protocol; in the same transaction, rename the end readings or
    // keep an end observable that still has readings.
    await this.saveActiveItems(
      protocol,
      originalItems,
      undefined,
      readingRename || tentativeEndRemoval
        ? async (manager, observationId) => {
            if (readingRename) {
              await this.renameDataReadings(
                manager,
                observationId,
                readingRename.from,
                readingRename.to,
              );
            }
            if (tentativeEndRemoval) {
              await this.restoreStateEndIfUsed(
                manager,
                observationId,
                protocol,
                categories,
                tentativeEndRemoval,
              );
            }
          }
        : undefined,
    );

    // Find the new index of the category (in case order changed)
    const newCategoryIndex = categories.findIndex((c) => c.id === categoryId);

    // Return the updated category
    return categories[newCategoryIndex];
  }

  /**
   * Fin explicite d'un état (`meta.explicitEnd`) et observable réservé de fin.
   *
   * - activée sur une catégorie continue : l'observable « Fin · <catégorie> »
   *   (`meta.role = 'stateEnd'`, nom unique dans le protocole) est créé s'il
   *   n'existe pas ;
   * - désactivée (ou de nouveau désactivée alors qu'un observable de fin
   *   subsiste) : l'observable est retiré provisoirement. Ses relevés sont
   *   comptés dans la transaction, sous le verrou de la chronique
   *   (`restoreStateEndIfUsed`) : s'il en a, il est remis avec eux et continue
   *   de terminer les états ;
   * - catégorie renommée : l'observable de fin suit, et ses relevés sont
   *   renommés dans la même transaction (renvoyé à l'appelant).
   *
   * Modifie `updatedCategory.children` en place (nouveau tableau).
   */
  private applyStateEndChanges(
    categories: ProtocolItem[],
    previousCategory: ProtocolItem,
    updatedCategory: ProtocolItem,
    options: { name?: string; meta?: Record<string, any> },
  ): {
    readingRename: { from: string; to: string } | null;
    tentativeEndRemoval: TentativeStateEndRemoval | null;
  } {
    const explicitEndRequested =
      options.meta !== undefined && 'explicitEnd' in options.meta
        ? options.meta.explicitEnd === true
        : undefined;
    let endObservable = getStateEndObservable(updatedCategory);
    const renaming =
      options.name !== undefined && options.name !== previousCategory.name;
    const renamedEnd = (observable: ProtocolItem): ProtocolItem => {
      if (!renaming || options.name === undefined) return observable;
      const nextName = buildStateEndObservableName(
        options.name,
        this.observableNames(categories, observable),
      );
      return nextName === observable.name
        ? observable
        : { ...observable, name: nextName };
    };

    if (explicitEndRequested === true) {
      if (
        normalizeProtocolItemAction(updatedCategory.action) !==
        ProtocolItemActionEnum.Continuous
      ) {
        throw new BadRequestException(
          'La fin explicite est réservée aux catégories continues.',
        );
      }
      if (!endObservable) {
        endObservable = {
          id: randomUUID(),
          name: buildStateEndObservableName(
            updatedCategory.name,
            this.observableNames(categories),
          ),
          type: ProtocolItemTypeEnum.Observable,
          meta: { role: STATE_END_OBSERVABLE_ROLE },
        };
        updatedCategory.children = [
          ...(updatedCategory.children ?? []),
          endObservable,
        ];
      }
    } else if (explicitEndRequested === false && endObservable) {
      const removed = endObservable;
      const children = updatedCategory.children ?? [];
      const kept = renamedEnd(removed);
      updatedCategory.children = children.filter((child) => child !== removed);
      return {
        readingRename: null,
        tentativeEndRemoval: {
          categoryId: updatedCategory.id,
          index: children.indexOf(removed),
          name: removed.name,
          observable: kept,
          rename:
            kept.name !== removed.name
              ? { from: removed.name, to: kept.name }
              : null,
        },
      };
    }

    if (endObservable && renaming) {
      const previous = endObservable;
      const renamed = renamedEnd(previous);
      if (renamed !== previous) {
        updatedCategory.children = (updatedCategory.children ?? []).map(
          (child) => (child === previous ? renamed : child),
        );
        return {
          readingRename: { from: previous.name, to: renamed.name },
          tentativeEndRemoval: null,
        };
      }
    }
    return { readingRename: null, tentativeEndRemoval: null };
  }

  /**
   * Dans la transaction de sauvegarde, sous le verrou : un observable de fin
   * retiré provisoirement qui a des relevés est remis à sa place (renommé
   * avec la catégorie si besoin, relevés compris), et le protocole est réécrit.
   */
  private async restoreStateEndIfUsed(
    manager: EntityManager,
    observationId: number,
    protocol: Partial<Protocol>,
    categories: ProtocolItem[],
    removal: TentativeStateEndRemoval,
  ): Promise<void> {
    const count = await manager.getRepository(Reading).count({
      where: {
        observation: { id: observationId },
        name: removal.name,
        type: ReadingTypeEnum.DATA,
      },
    });
    if (count === 0) return;
    const category = categories.find((item) => item.id === removal.categoryId);
    if (!category) return;
    const children = [...(category.children ?? [])];
    children.splice(
      removal.index < 0 ? children.length : removal.index,
      0,
      removal.observable,
    );
    category.children = children;
    protocol.items = JSON.stringify(categories);
    await manager.update(
      Protocol,
      { id: protocol.id },
      { items: protocol.items },
    );
    if (removal.rename) {
      await this.renameDataReadings(
        manager,
        observationId,
        removal.rename.from,
        removal.rename.to,
      );
    }
  }

  public async addObservable(
    options: {
      protocolId: number;
      categoryId: string;
      name: string;
      description?: string;
      action?: ProtocolItemActionEnum;
      meta?: Record<string, any>;
      graphPreferences?: IGraphPreferences;
      order?: number;
    },
    manager?: EntityManager,
  ) {
    // Find the protocol
    const protocol = manager
      ? await manager.findOne(Protocol, {
          where: { id: options.protocolId },
          relations: [],
        })
      : await this.protocolService.findOne(options.protocolId, {
          relations: [],
        });
    if (!protocol) {
      throw new NotFoundException('Protocol was not found');
    }

    const originalItems = protocol.items;

    // Get the array of categories
    const categories = this.getItemsAsJson(protocol.items);

    // Find the category
    const categoryIndex = categories.findIndex(
      (c) => c.id === options.categoryId,
    );

    if (categoryIndex === -1) {
      throw new NotFoundException('Category was not found');
    }

    // Get the category
    const category = categories[categoryIndex];

    // Check for duplicate observable names across all categories
    for (const cat of categories) {
      if (cat.children) {
        const existing = cat.children.find((c) => c.name === options.name);
        if (existing) {
          throw new ConflictException(
            `Un observable avec le nom "${options.name}" existe déjà dans la catégorie "${cat.name}"`,
          );
        }
      }
    }

    // Add the observable to the category
    if (!category.children) {
      category.children = [];
    }

    let order = options.order || category.children.length;

    if (order < 0) {
      order = 0;
    } else if (order > category.children.length) {
      order = category.children.length;
    }

    category.children.splice(order, 0, {
      id: randomUUID(),
      name: options.name,
      description: options.description,
      action: options.action,
      meta: options.meta,
      graphPreferences: options.graphPreferences,
      type: ProtocolItemTypeEnum.Observable,
    });

    // Update the protocol with the new items
    protocol.items = JSON.stringify(categories);

    // Save the protocol
    await this.saveActiveItems(protocol, originalItems, manager);

    // Return the added observable
    return category.children[order];
  }

  public async removeObservable(options: {
    protocolId: number;
    observableId: string;
  }) {
    // Find the protocol
    const protocol = await this.protocolService.findOne(options.protocolId, {
      relations: [],
    });
    if (!protocol) {
      throw new NotFoundException('Protocol was not found');
    }

    const originalItems = protocol.items;

    // Get the array of categories
    const categories = this.getItemsAsJson(protocol.items);

    // Find the categorie of the observable to remove
    const categoryIndex = categories.findIndex((c) =>
      c.children?.find((o) => o.id === options.observableId),
    );

    if (categoryIndex === -1) {
      throw new NotFoundException('Observable was not found');
    }

    // Get the category
    const category = categories[categoryIndex];

    if (!category.children) {
      throw new NotFoundException('Category has no observables');
    }

    // Find the observable to remove
    const observableIndex = category.children.findIndex(
      (o) => o.id === options.observableId,
    );

    if (observableIndex === -1) {
      throw new NotFoundException('Observable was not found');
    }
    if (isStateEndObservable(category.children[observableIndex])) {
      throw new BadRequestException(
        "L'observable de fin d'une catégorie ne peut pas être supprimé seul.",
      );
    }

    // Remove the observable
    category.children.splice(observableIndex, 1);

    // Update the protocol with the new items
    protocol.items = JSON.stringify(categories);

    // Save the protocol
    await this.saveActiveItems(protocol, originalItems);

    // Return the new items
    return categories;
  }

  public async editObservable(options: {
    protocolId: number;
    observableId: string;
    name?: string;
    description?: string;
    order?: number;
  }) {
    const { protocolId, observableId, order, ...observableUpdates } = options;
    // Find the protocol
    const protocol = await this.protocolService.findOne(protocolId, {
      relations: [],
    });
    if (!protocol) {
      throw new NotFoundException('Protocol was not found');
    }

    const originalItems = protocol.items;

    // Get the array of categories
    const categories = this.getItemsAsJson(protocol.items);

    // Find the category
    const categoryIndex = categories.findIndex((c) =>
      c.children?.find((o) => o.id === observableId),
    );

    if (categoryIndex === -1) {
      throw new NotFoundException('Category was not found');
    }

    // Get the category
    const category = categories[categoryIndex];

    if (!category.children) {
      throw new NotFoundException('Category has no observables');
    }

    // Find the observable
    const observableIndex = category.children.findIndex(
      (o) => o.id === observableId,
    );

    if (observableIndex === -1) {
      throw new NotFoundException('Observable was not found');
    }
    // L'observable de fin suit le nom de sa catégorie et reste en dernier.
    if (
      isStateEndObservable(category.children[observableIndex]) &&
      (options.name !== undefined || options.order !== undefined)
    ) {
      throw new BadRequestException(
        "L'observable de fin d'une catégorie ne se renomme et ne se déplace qu'avec elle.",
      );
    }

    // Check for duplicate observable names across all categories when renaming
    if (options.name !== undefined) {
      for (const cat of categories) {
        if (cat.children) {
          const existing = cat.children.find(
            (c) => c.name === options.name && c.id !== observableId,
          );
          if (existing) {
            throw new ConflictException(
              `Un observable avec le nom "${options.name}" existe déjà dans la catégorie "${cat.name}"`,
            );
          }
        }
      }
    }

    // Create a copy of the observable to edit
    const filteredObservableUpdates = Object.fromEntries(
      Object.entries(observableUpdates).filter(
        ([, value]) => value !== undefined,
      ),
    );
    const updatedObservable = {
      ...category.children[observableIndex],
      ...filteredObservableUpdates,
    };

    // Handle order change if specified
    if (order !== undefined && order !== observableIndex) {
      let newOrder = order;

      // Validate and adjust the order if needed
      if (newOrder < 0) {
        newOrder = 0;
      } else if (newOrder >= category.children.length) {
        newOrder = category.children.length - 1;
      }

      // Remove the observable from its current position
      category.children.splice(observableIndex, 1);

      // Insert it at the new position
      category.children.splice(newOrder, 0, updatedObservable);
    } else {
      // Just update the observable in place
      category.children[observableIndex] = updatedObservable;
    }

    // Update the protocol with the new items
    protocol.items = JSON.stringify(categories);

    // Save the protocol
    await this.saveActiveItems(protocol, originalItems);

    // Find the new index of the observable (in case order changed)
    const newObservableIndex = category.children.findIndex(
      (o) => o.id === observableId,
    );

    // Return the updated observable
    return category.children[newObservableIndex];
  }

  /**
   * Met à jour les préférences graphiques d'un item (catégorie ou observable)
   */
  public async updateItemGraphPreferences(
    options: {
      protocolId: number;
      itemId: string;
      preferences: UpdateProtocolItemGraphPreferencesDto;
    },
    manager?: EntityManager,
  ): Promise<ProtocolItem> {
    // Find the protocol
    const protocol = manager
      ? await manager.findOne(Protocol, {
          where: { id: options.protocolId },
          relations: [],
        })
      : await this.protocolService.findOne(options.protocolId, {
          relations: [],
        });
    if (!protocol) {
      throw new NotFoundException('Protocol was not found');
    }

    const originalItems = protocol.items;

    // Get the array of items
    const items = this.getItemsAsJson(protocol.items);

    const findItem = (
      items: ProtocolItem[],
      itemId: string,
    ): ProtocolItem | null => {
      for (const item of items) {
        if (item.id === itemId) {
          return item;
        }

        // Check children if it's a category
        if (item.children) {
          const found = findItem(item.children, itemId);
          if (found) {
            return found;
          }
        }
      }
      return null;
    };

    const targetItem = findItem(items, options.itemId);
    if (!targetItem) {
      throw new NotFoundException('Item was not found');
    }

    const normalizedPreferences: UpdateProtocolItemGraphPreferencesDto = {
      ...options.preferences,
    };
    this.normalizeCategoryGraphPreferences(
      items,
      targetItem,
      normalizedPreferences,
    );

    if (!targetItem.graphPreferences) {
      targetItem.graphPreferences = {};
    }
    if (normalizedPreferences.color !== undefined) {
      targetItem.graphPreferences.color = normalizedPreferences.color;
    }
    if (normalizedPreferences.strokeWidth !== undefined) {
      targetItem.graphPreferences.strokeWidth =
        normalizedPreferences.strokeWidth;
    }
    if (normalizedPreferences.backgroundPattern !== undefined) {
      targetItem.graphPreferences.backgroundPattern =
        normalizedPreferences.backgroundPattern;
    }
    if (normalizedPreferences.displayMode !== undefined) {
      targetItem.graphPreferences.displayMode =
        normalizedPreferences.displayMode;
    }
    if (normalizedPreferences.supportCategoryId !== undefined) {
      targetItem.graphPreferences.supportCategoryId =
        normalizedPreferences.supportCategoryId;
    }
    if (normalizedPreferences.visible !== undefined) {
      targetItem.graphPreferences.visible = normalizedPreferences.visible;
    }
    if (normalizedPreferences.showLabel !== undefined) {
      targetItem.graphPreferences.showLabel = normalizedPreferences.showLabel;
    }
    if (normalizedPreferences.supportGroupName !== undefined) {
      targetItem.graphPreferences.supportGroupName =
        normalizedPreferences.supportGroupName;
    }

    if (!displayModeHasAxisRow(getEffectiveDisplayMode(targetItem))) {
      this.clearBackgroundSupportReferences(items, targetItem.id);
    }

    // Update the protocol with the new items
    protocol.items = JSON.stringify(items);

    // Save the protocol
    await this.saveActiveItems(protocol, originalItems, manager);

    return targetItem;
  }

  /**
   * Règles de cohérence des préférences graphiques d'un item, partagées par
   * la création d'une catégorie et la mise à jour des préférences : modes
   * d'affichage permis selon l'action, cible d'arrière-plan ou de trait
   * vertical existante et éligible, cibles exclusives. Modifie
   * `normalizedPreferences` en place.
   */
  private normalizeCategoryGraphPreferences(
    items: ProtocolItem[],
    targetItem: ProtocolItem,
    normalizedPreferences: UpdateProtocolItemGraphPreferencesDto,
  ): void {
    const findItem = (
      list: ProtocolItem[],
      itemId: string,
    ): ProtocolItem | null => {
      for (const item of list) {
        if (item.id === itemId) return item;
        const found = item.children ? findItem(item.children, itemId) : null;
        if (found) return found;
      }
      return null;
    };
    if (normalizedPreferences.supportCategoryId === '') {
      normalizedPreferences.supportCategoryId = null;
    }
    if (typeof normalizedPreferences.supportGroupName === 'string') {
      normalizedPreferences.supportGroupName =
        normalizedPreferences.supportGroupName.trim() || null;
    }

    // Coherence rule: supportCategoryId / supportGroupName only apply to
    // categories in Background (continuous) or Vertical line (discrete) mode.
    if (isGraphCategoryType(targetItem.type)) {
      const isDiscrete =
        normalizeProtocolItemAction(targetItem.action) ===
        ProtocolItemActionEnum.Discrete;
      const requestedMode =
        normalizedPreferences.displayMode ??
        targetItem.graphPreferences?.displayMode;
      if (isDiscrete && requestedMode !== DisplayModeEnum.VerticalLine) {
        normalizedPreferences.displayMode = DisplayModeEnum.Normal;
        normalizedPreferences.supportCategoryId = null;
      } else if (
        !isDiscrete &&
        normalizedPreferences.displayMode === DisplayModeEnum.VerticalLine
      ) {
        normalizedPreferences.displayMode = DisplayModeEnum.Normal;
      }
      const nextDisplayMode = getEffectiveDisplayMode({
        action: targetItem.action,
        graphPreferences: {
          ...targetItem.graphPreferences,
          displayMode:
            normalizedPreferences.displayMode ??
            targetItem.graphPreferences?.displayMode,
        },
      });
      if (!displayModeUsesSupportTarget(nextDisplayMode)) {
        normalizedPreferences.supportCategoryId = null;
        if (normalizedPreferences.supportGroupName !== undefined) {
          normalizedPreferences.supportGroupName = null;
        }
      }
      if (normalizedPreferences.supportCategoryId) {
        const supportItem = findItem(
          items,
          normalizedPreferences.supportCategoryId,
        );
        if (
          !supportItem ||
          !isEligibleBackgroundSupportCategory(targetItem.id, supportItem)
        ) {
          normalizedPreferences.supportCategoryId = null;
        }
      }
      // Cibles exclusives : la dernière réglée gagne (la catégorie, plus
      // précise, l'emporte si les deux arrivent ensemble).
      if (normalizedPreferences.supportCategoryId) {
        normalizedPreferences.supportGroupName = null;
      } else if (normalizedPreferences.supportGroupName) {
        normalizedPreferences.supportCategoryId = null;
      }
    } else {
      normalizedPreferences.supportCategoryId = undefined;
      normalizedPreferences.supportGroupName = undefined;
    }
  }

  /**
   * Renomme un groupe de catégories : `meta.group` des catégories, cibles
   * d'arrière-plan (`graphPreferences.supportGroupName`) et liste
   * `categoryGroups` de la chronique, dans une seule transaction. Si le
   * nouveau nom existe déjà, les deux groupes fusionnent.
   */
  public async renameCategoryGroup(options: {
    protocolId: number;
    from: string;
    to: string;
  }): Promise<{ items: ProtocolItem[]; categoryGroups: unknown }> {
    const from = options.from.trim();
    const to = options.to.trim();
    if (!from || !to) {
      throw new BadRequestException('Le nom du groupe est obligatoire.');
    }
    const protocol = await this.protocolService.findOne(options.protocolId, {
      relations: [],
    });
    if (!protocol) {
      throw new NotFoundException('Protocol was not found');
    }
    const originalItems = protocol.items;
    const items = this.getItemsAsJson(protocol.items);
    for (const item of items) {
      if (!isGraphCategoryType(item.type)) continue;
      if (
        typeof item.meta?.group === 'string' &&
        item.meta.group.trim() === from
      ) {
        item.meta = { ...item.meta, group: to };
      }
      if (item.graphPreferences?.supportGroupName === from) {
        item.graphPreferences = {
          ...item.graphPreferences,
          supportGroupName: to,
        };
      }
    }
    protocol.items = JSON.stringify(items);

    let categoryGroups: unknown = [];
    await this.saveActiveItems(
      protocol,
      originalItems,
      undefined,
      async (manager, observationId) => {
        const observation = await manager.findOne(Observation, {
          where: { id: observationId },
        });
        if (!observation) throw new NotFoundException('Observation not found');
        const meta = { ...(observation.meta ?? {}) } as Record<string, unknown>;
        categoryGroups = renameCategoryGroupInList(
          meta.categoryGroups,
          from,
          to,
        );
        meta.categoryGroups = categoryGroups;
        await manager.update(
          Observation,
          { id: observationId },
          { meta: meta as Observation['meta'] },
        );
      },
    );
    return { items, categoryGroups };
  }

  /**
   * Applique explicitement un profil à une chronique existante, en une
   * transaction :
   * - `observation.meta` reçoit les valeurs du préréglage (elles remplacent
   *   les réglages courants : c'est le seul cas où elles le font) ;
   * - les catégories continues affichées en mode normal passent en frise
   *   (arrière-plans et frises inchangés) ;
   * - `stateEnds` : un observable existant devient l'observable de fin de sa
   *   catégorie (`meta.role = 'stateEnd'`, `explicitEnd` sur la catégorie).
   *   Il est renommé « Fin · <catégorie> » avec ses relevés, comme lors d'un
   *   renommage de catégorie à fin explicite : le nom réservé reste unique et
   *   suit ensuite la catégorie. Son nom doit être unique dans le protocole,
   *   sinon ses relevés ne peuvent pas lui être attribués ;
   * - `newStateEndCategoryIds` : fin explicite activée, avec création de
   *   l'observable de fin.
   * Rien n'est supprimé.
   */
  public async applyProfile(options: {
    protocolId: number;
    profile: string;
    stateEnds?: Array<{ categoryId: string; observableId: string }>;
    newStateEndCategoryIds?: string[];
  }): Promise<{ items: ProtocolItem[]; meta: Record<string, unknown> }> {
    if (!buildApplyProfileMetaPatch(options.profile)) {
      throw new BadRequestException('Profil inconnu.');
    }
    const protocol = await this.protocolService.findOne(options.protocolId, {
      relations: [],
    });
    if (!protocol) throw new NotFoundException('Protocol was not found');
    const originalItems = protocol.items;
    const items = this.getItemsAsJson(protocol.items);

    const findContinuousCategory = (categoryId: string): ProtocolItem => {
      const category = items.find(
        (item) => item.id === categoryId && isGraphCategoryType(item.type),
      );
      if (!category) throw new NotFoundException('Category was not found');
      if (
        normalizeProtocolItemAction(category.action) !==
        ProtocolItemActionEnum.Continuous
      ) {
        throw new BadRequestException(
          'La fin explicite est réservée aux catégories continues.',
        );
      }
      return category;
    };

    const handled = new Set<string>();
    const renames: Array<{ from: string; to: string }> = [];
    for (const designation of options.stateEnds ?? []) {
      const category = findContinuousCategory(designation.categoryId);
      if (handled.has(category.id) || getStateEndObservable(category)) {
        throw new BadRequestException(
          `La catégorie « ${category.name} » a déjà un observable de fin.`,
        );
      }
      const observable = (category.children ?? []).find(
        (child) => child.id === designation.observableId,
      );
      if (!observable) throw new NotFoundException('Observable was not found');
      const others = this.observableNames(items, observable);
      if (others.includes(observable.name)) {
        throw new ConflictException(
          `Le nom « ${observable.name} » est porté par un autre observable : ses relevés ne peuvent pas être attribués à la fin de « ${category.name} ».`,
        );
      }
      const nextName = buildStateEndObservableName(category.name, others);
      if (nextName !== observable.name) {
        renames.push({ from: observable.name, to: nextName });
        observable.name = nextName;
      }
      observable.meta = {
        ...(observable.meta ?? {}),
        role: STATE_END_OBSERVABLE_ROLE,
      };
      category.meta = { ...(category.meta ?? {}), explicitEnd: true };
      handled.add(category.id);
    }

    for (const categoryId of options.newStateEndCategoryIds ?? []) {
      const category = findContinuousCategory(categoryId);
      if (handled.has(category.id)) {
        throw new BadRequestException(
          `La catégorie « ${category.name} » a déjà un observable de fin.`,
        );
      }
      category.meta = { ...(category.meta ?? {}), explicitEnd: true };
      if (!getStateEndObservable(category)) {
        category.children = [
          ...(category.children ?? []),
          {
            id: randomUUID(),
            name: buildStateEndObservableName(
              category.name,
              this.observableNames(items),
            ),
            type: ProtocolItemTypeEnum.Observable,
            meta: { role: STATE_END_OBSERVABLE_ROLE },
          },
        ];
      }
      handled.add(category.id);
    }

    // Frises : seules les catégories continues tracées en mode normal changent.
    for (const item of items) {
      if (
        isGraphCategoryType(item.type) &&
        normalizeProtocolItemAction(item.action) ===
          ProtocolItemActionEnum.Continuous &&
        getEffectiveDisplayMode(item) === DisplayModeEnum.Normal
      ) {
        item.graphPreferences = {
          ...(item.graphPreferences ?? {}),
          displayMode: DisplayModeEnum.Frieze,
        };
      }
    }

    protocol.items = JSON.stringify(items);
    let meta: Record<string, unknown> = {};
    await this.saveActiveItems(
      protocol,
      originalItems,
      undefined,
      async (manager, observationId) => {
        for (const rename of renames) {
          await this.renameDataReadings(
            manager,
            observationId,
            rename.from,
            rename.to,
          );
        }
        const observation = await manager.findOne(Observation, {
          where: { id: observationId },
        });
        if (!observation) throw new NotFoundException('Observation not found');
        await this.assertNoLiveRecording(manager, observationId, observation);
        meta = buildApplyProfileMeta(observation.meta, options.profile) ?? {};
        await manager.update(
          Observation,
          { id: observationId },
          { meta: meta as Observation['meta'] },
        );
      },
    );
    return { items, meta };
  }

  /**
   * Refuse l'application d'un modèle pendant un enregistrement en direct : la
   * chronique passerait en saisie manuelle au milieu de la session. Lu dans
   * la transaction, sous le verrou de la chronique.
   */
  private async assertNoLiveRecording(
    manager: EntityManager,
    observationId: number,
    observation: Observation,
  ): Promise<void> {
    const readings = await manager.getRepository(Reading).find({
      where: { observation: { id: observationId } },
      select: ['id', 'type', 'dateTime', 'sortOrder'],
    });
    if (
      isLiveRecordingInProgress(
        observation.meta,
        readings as unknown as IReading[],
      )
    ) {
      throw new ConflictException(
        "Une session d'enregistrement est en cours. Arrêtez-la avant d'appliquer le modèle.",
      );
    }
  }

  /**
   * Retire le profil de la chronique du protocole, en une transaction : les
   * réglages sauvegardés dans `meta.profilePrevious` à l'application sont
   * rétablis, puis la sauvegarde disparaît. Sans sauvegarde, seul `profile`
   * est remis à vide. Le protocole n'est pas modifié.
   */
  public async removeProfile(options: {
    protocolId: number;
  }): Promise<{ meta: Record<string, unknown> }> {
    const observationId = await this.findObservationId(options.protocolId);
    let meta: Record<string, unknown> = {};
    await withObservationWriteTransaction(
      this.protocolRepository.manager.connection,
      [observationId],
      async (manager) => {
        await lockActiveObservationWrite(manager, observationId);
        const observation = await manager.findOne(Observation, {
          where: { id: observationId },
        });
        if (!observation) throw new NotFoundException('Observation not found');
        meta = buildRemoveProfileMeta(observation.meta);
        await manager.update(
          Observation,
          { id: observationId },
          { meta: meta as Observation['meta'] },
        );
      },
    );
    return { meta };
  }

  /**
   * Récupère les préférences graphiques d'un item (sans héritage)
   */
  public async getItemGraphPreferences(options: {
    protocolId: number;
    itemId: string;
  }): Promise<IGraphPreferences | null> {
    // Find the protocol
    const protocol = await this.protocolService.findOne(options.protocolId, {
      relations: [],
    });
    if (!protocol) {
      throw new NotFoundException('Protocol was not found');
    }

    // Get the array of items
    const items = this.getItemsAsJson(protocol.items);

    // Helper function to find an item recursively
    const findItem = (
      items: ProtocolItem[],
      itemId: string,
    ): ProtocolItem | null => {
      for (const item of items) {
        if (item.id === itemId) {
          return item;
        }
        if (item.children) {
          const found = findItem(item.children, itemId);
          if (found) {
            return found;
          }
        }
      }
      return null;
    };

    const item = findItem(items, options.itemId);
    if (!item) {
      throw new NotFoundException('Item was not found');
    }

    return item.graphPreferences || null;
  }

  /**
   * Récupère les préférences graphiques d'un observable avec héritage depuis sa catégorie parente
   */
  public async getObservableGraphPreferencesWithInheritance(options: {
    protocolId: number;
    observableId: string;
  }): Promise<IGraphPreferences | null> {
    // Find the protocol
    const protocol = await this.protocolService.findOne(options.protocolId, {
      relations: [],
    });
    if (!protocol) {
      throw new NotFoundException('Protocol was not found');
    }

    // Get the array of items
    const items = this.getItemsAsJson(protocol.items);

    // Helper function to find an observable and its parent category
    const findObservableAndCategory = (
      items: ProtocolItem[],
      observableId: string,
    ): { observable: ProtocolItem | null; category: ProtocolItem | null } => {
      for (const category of items) {
        if (category.children) {
          for (const observable of category.children) {
            if (observable.id === observableId) {
              return { observable, category };
            }
          }
        }
      }
      return { observable: null, category: null };
    };

    const { observable, category } = findObservableAndCategory(
      items,
      options.observableId,
    );

    if (!observable) {
      throw new NotFoundException('Observable was not found');
    }

    // Merge category preferences with observable-specific overrides.
    return mergeGraphPreferences(
      category?.graphPreferences,
      observable.graphPreferences,
    );
  }
}
