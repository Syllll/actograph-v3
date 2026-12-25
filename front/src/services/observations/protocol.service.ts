import { api } from 'src/../lib-improba/boot/axios';
import type { AxiosResponse } from 'axios';
import httpUtils from '@services/utils/http.utils';
import {
  PaginationOptions,
  PaginationResponse,
} from '@lib-improba/utils/pagination.utils';
import { IUser } from '@services/users/user.interface';
import { IProtocol, IGraphPreferences } from './interface';
import { nextObservableInsertOrder } from 'src/utils/protocol-groups';

const apiUrl = httpUtils.apiUrl();

// Define protocol item types and actions to match backend
export enum ProtocolItemTypeEnum {
  Category = 'category',
  Observable = 'observable',
}

export enum ProtocolItemActionEnum {
  Continuous = 'continuous',
  Discrete = 'discrete',
}

// Interface for protocol items
export interface ProtocolItem {
  id: string;
  name: string;
  description?: string;
  type: ProtocolItemTypeEnum;
  action?: ProtocolItemActionEnum;
  meta?: Record<string, any>;
  graphPreferences?: IGraphPreferences;
  children?: ProtocolItem[];
}

// DTOs for API requests
export interface AddCategoryDto {
  name: string;
  description?: string;
  action?: ProtocolItemActionEnum;
  type: ProtocolItemTypeEnum.Category;
  protocolId: number;
  order?: number;
  /** `{ explicitEnd: true }` crée l'observable de fin avec la catégorie (continue seulement). */
  meta?: Record<string, any>;
  /** Préférences graphiques initiales (ex. `displayMode`). */
  graphPreferences?: IGraphPreferences;
}

export interface AddObservableDto {
  name: string;
  description?: string;
  type: ProtocolItemTypeEnum.Observable;
  protocolId: number;
  parentId: string; // Category ID
  order?: number;
  action?: ProtocolItemActionEnum;
  graphPreferences?: IGraphPreferences;
}

/** True when the node carries at least one defined graph preference (omit empty `{}` on move). */
export const hasObservableGraphPreferences = (
  graphPreferences?: IGraphPreferences
): boolean => {
  if (!graphPreferences) {
    return false;
  }
  return Object.values(graphPreferences).some(
    (value) => value !== undefined && value !== null
  );
};

export interface EditItemDto {
  id: string;
  protocolId: number;
  name?: string;
  description?: string;
  action?: ProtocolItemActionEnum;
  type: ProtocolItemTypeEnum;
  order?: number;
  meta?: Record<string, any>;
}

/**
 * True when the protocol JSON contains at least one category node.
 * Protocol-copy pickers (create / import) hide chronicles without one.
 */
export const protocolHasAtLeastOneCategory = (
  protocol: IProtocol | null | undefined,
): boolean => {
  if (!protocol) {
    return false;
  }

  let items: ProtocolItem[] = [];
  if (typeof protocol.items === 'string' && protocol.items.length > 0) {
    try {
      const parsed = JSON.parse(protocol.items);
      if (Array.isArray(parsed)) {
        items = parsed as ProtocolItem[];
      }
    } catch {
      items = [];
    }
  }
  if (items.length === 0 && Array.isArray(protocol._items)) {
    items = protocol._items as ProtocolItem[];
  }

  return items.some((item) => item.type === ProtocolItemTypeEnum.Category);
};

/**
 * Vérifie si un nom d'observable est déjà utilisé dans le protocole (tous
 * comptes confondus, toutes catégories confondues).
 *
 * Les relevés (IReading) référencent un observable par son nom (chaîne),
 * pas par son id : deux observables homonymes rendraient impossible de
 * savoir, pour un relevé historique, auquel des deux il appartient (ex. lors
 * d'un renommage). On interdit donc les doublons dès la création/l'édition.
 *
 * @param items - Items du protocole (protocol._items)
 * @param name - Nom à vérifier
 * @param excludeObservableId - Id d'observable à ignorer (soi-même, en édition)
 */
export const isObservableNameInUse = (
  items: ProtocolItem[] | undefined | null,
  name: string,
  excludeObservableId?: string
): boolean => {
  const target = name.trim();
  if (!items || !target) return false;

  for (const item of items) {
    if (item.type !== ProtocolItemTypeEnum.Category || !item.children) continue;
    for (const child of item.children) {
      if (
        child.type === ProtocolItemTypeEnum.Observable &&
        child.id !== excludeObservableId &&
        child.name.trim() === target
      ) {
        return true;
      }
    }
  }

  return false;
};

/**
 * Un nom qui commence par « # » est lu comme un commentaire : les statistiques
 * et le graphe ignoreraient tous les relevés de l'observable.
 */
export const isReservedObservableName = (name: string): boolean => name.trim().startsWith('#');

/**
 * Noms des observables d'une catégorie (fin comprise) qu'aucune autre
 * catégorie ne porte : leurs relevés lui appartiennent sans ambiguïté.
 */
export const observableNamesOnlyIn = (
  items: ProtocolItem[] | undefined | null,
  categoryId: string,
): string[] => {
  const category = items?.find((item) => item.id === categoryId);
  const others = (items ?? []).filter((item) => item.id !== categoryId);
  return (category?.children ?? [])
    .map((child) => child.name)
    .filter((name) => !isObservableNameInUse(others, name));
};

/**
 * Écritures du protocole, une à la fois : l'API relit tout le protocole avant
 * d'écrire et refuse (409) celle qui en croise une autre. Renommer une ligne
 * juste après sa grande catégorie perdait ainsi le nom tapé.
 */
let lastWrite: Promise<unknown> = Promise.resolve();
const writeInOrder = (write: () => Promise<AxiosResponse>): Promise<AxiosResponse> => {
  const result = lastWrite.then(write);
  lastWrite = result.catch(() => undefined);
  return result;
};

export const protocolService = {
  /**
   * Get protocols with pagination
   */
  async findWithPagination(
    options: PaginationOptions,
    search?: {
      searchString?: string;
    }
  ): Promise<PaginationResponse<IProtocol>> {
    const response = await api().get(
      `${apiUrl}/observations/protocols/paginate`,
      {
        params: {
          ...options,
          ...search,
        },
      }
    );

    return response.data;
  },

  /**
   * Get protocol from observation ID
   */
  findOneFromObservationId: async (
    observationId: number,
    options?: {
      includes?: string[];
    }
  ): Promise<IProtocol> => {
    const params = options?.includes
      ? { includes: options.includes.join(',') }
      : {};
    const response = await api().get(
      `${apiUrl}/observations/protocols/from-observation/${observationId}`,
      { params }
    );

    // Parse the items JSON string into an object
    const protocol = response.data;

    // Ensure _items is always defined for reactivity
    if (protocol && protocol.items) {
      try {
        const parsedItems = JSON.parse(protocol.items);
        // Use Object.assign to ensure reactivity works correctly
        protocol._items = Array.isArray(parsedItems) ? parsedItems : [];
      } catch (e) {
        console.error('Failed to parse protocol items:', e);
        protocol._items = [];
      }
    } else {
      // If protocol.items is null, undefined, or empty, set _items to empty array
      // This ensures the component can check for _items existence
      protocol._items = [];
    }

    return protocol;
  },

  /**
   * Add a category to the protocol
   */
  addCategory: async (
    data: Omit<AddCategoryDto, 'type'>
  ): Promise<ProtocolItem> => {
    const response = await writeInOrder(() => api().post(`${apiUrl}/observations/protocols/item`, {
      ...data,
      type: ProtocolItemTypeEnum.Category,
    }));
    return response.data;
  },

  /**
   * Add an observable to a category
   */
  addObservable: async (
    data: Omit<AddObservableDto, 'type'>
  ): Promise<ProtocolItem> => {
    const response = await writeInOrder(() => api().post(`${apiUrl}/observations/protocols/item`, {
      ...data,
      type: ProtocolItemTypeEnum.Observable,
    }));
    return response.data;
  },

  /**
   * Edit a protocol item (category or observable)
   */
  editItem: async (
    data: Omit<EditItemDto, 'type'> & { type: ProtocolItemTypeEnum }
  ): Promise<ProtocolItem> => {
    const response = await writeInOrder(() => api().patch(
      `${apiUrl}/observations/protocols/item/${data.id}`,
      data
    ));
    return response.data;
  },

  /**
   * Delete a protocol item (category or observable)
   */
  deleteItem: async (itemId: string, protocolId: number): Promise<void> => {
    const response = await writeInOrder(() => api().delete(
      `${apiUrl}/observations/protocols/item/${protocolId}/${itemId}`
    ));
    return response.data;
  },

  /**
   * Renomme un groupe de catégories (`meta.group`, `supportGroupName` et
   * `observation.meta.categoryGroups`) en une transaction côté API. Si le
   * nouveau nom existe déjà, les deux groupes fusionnent.
   */
  renameCategoryGroup: async (data: {
    protocolId: number;
    from: string;
    to: string;
  }): Promise<{ items: ProtocolItem[]; categoryGroups: unknown }> => {
    const response = await writeInOrder(() => api().post(
      `${apiUrl}/observations/protocols/category-groups/rename`,
      data
    ));
    return response.data;
  },

  /**
   * Helper function to parse protocol items
   */
  parseProtocolItems: (protocol: IProtocol): ProtocolItem[] => {
    if (!protocol || !protocol.items) {
      return [];
    }

    try {
      return JSON.parse(protocol.items);
    } catch (e) {
      console.error('Failed to parse protocol items:', e);
      return [];
    }
  },

  /**
   * Met à jour les préférences graphiques d'un item (catégorie ou observable)
   */
  async updateItemGraphPreferences(
    protocolId: number,
    itemId: string,
    preferences: Partial<IGraphPreferences>
  ): Promise<void> {
    const response = await writeInOrder(() => api().patch(
      `${apiUrl}/observations/protocols/item/${protocolId}/${itemId}/graph-preferences`,
      preferences
    ));
    return response.data;
  },

  /**
   * Récupère les préférences graphiques d'un item (sans héritage)
   */
  async getItemGraphPreferences(
    protocolId: number,
    itemId: string
  ): Promise<IGraphPreferences | null> {
    const response = await api().get(
      `${apiUrl}/observations/protocols/item/${protocolId}/${itemId}/graph-preferences`
    );
    return response.data;
  },

  /**
   * Clone un protocole d'une observation source vers une observation cible
   */
  async cloneProtocol(
    sourceObservationId: number,
    targetObservationId: number
  ): Promise<IProtocol> {
    const response = await writeInOrder(() => api().post(
      `${apiUrl}/observations/protocols/clone`,
      {
        sourceObservationId,
        targetObservationId,
      }
    ));
    return response.data;
  },

  /**
   * Récupère les préférences graphiques d'un observable avec héritage depuis sa catégorie parente
   */
  async getObservableGraphPreferencesWithInheritance(
    protocolId: number,
    observableId: string
  ): Promise<IGraphPreferences | null> {
    const response = await api().get(
      `${apiUrl}/observations/protocols/observable/${protocolId}/${observableId}/graph-preferences-with-inheritance`
    );
    return response.data;
  },
};

/**
 * Move an observable to another category (delete then append), preserving
 * action and graphPreferences when present on the source node.
 */
export const moveObservableToCategory = async (options: {
  observable: ProtocolItem;
  targetCategoryId: string;
  protocolId: number;
  categories: ProtocolItem[];
}): Promise<void> => {
  const { observable, targetCategoryId, protocolId, categories } = options;

  await protocolService.deleteItem(observable.id, protocolId);

  const targetCategory = categories.find((c) => c.id === targetCategoryId);
  // Avant l'observable de fin éventuel, pour rester le dernier observable visible.
  const targetOrder = nextObservableInsertOrder(targetCategory?.children);

  const payload: Omit<AddObservableDto, 'type'> = {
    protocolId,
    parentId: targetCategoryId,
    name: observable.name,
    description: observable.description,
    order: targetOrder,
  };

  if (observable.action) {
    payload.action = observable.action;
  }
  if (hasObservableGraphPreferences(observable.graphPreferences)) {
    payload.graphPreferences = observable.graphPreferences;
  }

  await protocolService.addObservable(payload);
};
