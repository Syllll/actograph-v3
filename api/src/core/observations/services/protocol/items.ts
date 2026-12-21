import { ProtocolRepository } from '@core/observations/repositories/protocol.repository';
import { ProtocolService } from './index.service';
import {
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
  mergeGraphPreferences,
  getEffectiveDisplayMode,
  isEligibleBackgroundSupportCategory,
  isGraphCategoryType,
  normalizeProtocolItemAction,
} from '@actograph/core';
import { randomUUID } from 'node:crypto';
import { UpdateProtocolItemGraphPreferencesDto } from '../../dtos/protocol-item-graph-preferences.dto';
import { EntityManager, IsNull } from 'typeorm';
import {
  lockActiveObservationWrite,
  withObservationWriteTransaction,
} from '../observation-write-lock';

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

  /** Une cible d'arrière-plan supprimée ou devenue fond ne doit plus être référencée. */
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

    // Insert the new category at the given order.
    categories.splice(order, 0, {
      id,
      name: options.name,
      action: options.action || ProtocolItemActionEnum.Continuous,
      description: options.description,
      meta: options.meta,
      graphPreferences: options.graphPreferences,
      type: ProtocolItemTypeEnum.Category,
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

    // Coherence rule: discrete categories cannot use Background/Frieze display modes.
    if (
      normalizeProtocolItemAction(updatedCategory.action) ===
      ProtocolItemActionEnum.Discrete
    ) {
      updatedCategory.graphPreferences = {
        ...(updatedCategory.graphPreferences || {}),
        displayMode: DisplayModeEnum.Normal,
        supportCategoryId: null,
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

    // Save the protocol
    await this.saveActiveItems(protocol, originalItems);

    // Find the new index of the category (in case order changed)
    const newCategoryIndex = categories.findIndex((c) => c.id === categoryId);

    // Return the updated category
    return categories[newCategoryIndex];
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
    if (normalizedPreferences.supportCategoryId === '') {
      normalizedPreferences.supportCategoryId = null;
    }
    if (typeof normalizedPreferences.supportGroupName === 'string') {
      normalizedPreferences.supportGroupName =
        normalizedPreferences.supportGroupName.trim() || null;
    }

    // Coherence rule: supportCategoryId only applies to categories in Background mode.
    if (isGraphCategoryType(targetItem.type)) {
      if (
        normalizeProtocolItemAction(targetItem.action) ===
        ProtocolItemActionEnum.Discrete
      ) {
        normalizedPreferences.displayMode = DisplayModeEnum.Normal;
        normalizedPreferences.supportCategoryId = null;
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
      if (nextDisplayMode !== DisplayModeEnum.Background) {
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
    } else {
      normalizedPreferences.supportCategoryId = undefined;
      normalizedPreferences.supportGroupName = undefined;
    }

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

    if (getEffectiveDisplayMode(targetItem) === DisplayModeEnum.Background) {
      this.clearBackgroundSupportReferences(items, targetItem.id);
    }

    // Update the protocol with the new items
    protocol.items = JSON.stringify(items);

    // Save the protocol
    await this.saveActiveItems(protocol, originalItems, manager);

    return targetItem;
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
