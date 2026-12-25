/**
 * Protocol management composable for observations
 * This file provides a Vue composable for managing observation protocols.
 */

import { IObservation, IProtocol } from '@services/observations/interface';
import {
  AddCategoryDto,
  AddObservableDto,
  EditItemDto,
  protocolService,
  type ProtocolItem,
} from '@services/observations/protocol.service';
import { reactive, watch } from 'vue';
import { getNewCategoryDefaults, getNewItemColor } from '@actograph/core';
import { isWeb } from 'src/platform/runtime';
import { useWindowSync } from '../use-window-sync';
import { isObservationMutationBlocked, isObservationStale } from '@utils/observation-mutation-guard';

/**
 * Shared reactive state for protocol management
 * This state can be accessed from multiple components that use this composable
 */
const sharedState = reactive({
  currentProtocol: null as IProtocol | null,
});

// Rang des lectures du protocole : la dernière demandée, la plus récente affichée.
const lastLoad = { asked: 0, shown: 0 };

// Garde pour n'installer qu'une seule fois la synchronisation inter-fenêtres.
let hasSetupProtocolWindowSync = false;

// Un suiveur (pop-out) ne diffuse le protocole qu'après hydratation par l'owner,
// pour éviter d'écraser l'état de la fenêtre principale au chargement initial.
let followerProtocolHydrated = false;

/**
 * Protocol management composable
 * Provides methods and state for handling observation protocols
 * 
 * @param options - Configuration options for the composable
 * @param options.sharedStateFromObservation - Shared state from the observation composable
 * @returns Methods and state for protocol management
 */
export const useProtocol = (options: { sharedStateFromObservation: any }) => {
  const { sharedStateFromObservation } = options;

  const requireWritable = () => {
    const id = sharedStateFromObservation.currentObservation?.id;
    if (isObservationStale(id) || (isWeb && !windowSync.canEdit(id))) {
      throw new Error('Read-only observation');
    }
  };

  /**
   * Un nouvel élément sans couleur reçoit une couleur de la palette par
   * défaut que le protocole n'utilise pas encore. Les couleurs existantes ne
   * changent pas.
   */
  const withAutoColor = <T extends { meta?: Record<string, unknown> | null; graphPreferences?: { color?: string | null } | null }>(
    item: T,
    items: ProtocolItem[] = (sharedState.currentProtocol?._items ?? []) as ProtocolItem[],
  ): T => {
    const color = getNewItemColor(items, item);
    return color ? ({ ...item, graphPreferences: { ...(item.graphPreferences ?? {}), color } } as T) : item;
  };

  const methods = {
    /**
     * Loads a protocol associated with an observation
     * 
     * @param observation - The observation to load the protocol for
     * @returns The loaded protocol
     */
    loadProtocol: async (observation: IObservation, shouldApply?: () => boolean) => {
      const canApply = () => !isObservationMutationBlocked(observation.id)
        && (shouldApply
          ? shouldApply()
          : sharedStateFromObservation.currentObservation?.id === observation.id);
      if (!canApply()) return;
      const order = ++lastLoad.asked;
      const protocol = await protocolService.findOneFromObservationId(
        observation.id,
        {
          includes: [],
        }
      );

      if (!canApply()) return;
      // Réponse dépassée par une lecture plus récente déjà affichée : elle est ignorée.
      if (order < lastLoad.shown) return protocol;
      lastLoad.shown = order;

      // Update the current protocol in the shared state
      // Ensure reactivity by creating a new object reference
      sharedState.currentProtocol = {
        ...protocol,
        _items: protocol._items || [],
      };

      return protocol;
    },
    
    /**
     * Checks if the protocol is empty (no categories or observables)
     * 
     * @param protocol - The protocol to check
     * @returns true if the protocol is empty
     */
    isProtocolEmpty: (protocol: IProtocol | null): boolean => {
      if (!protocol || !protocol._items || !Array.isArray(protocol._items)) {
        return true;
      }
      
      // Check if there are any categories
      const hasCategories = protocol._items.some(
        (item) => item.type === 'category'
      );
      
      if (!hasCategories) {
        return true;
      }
      
      // Check if there are any observables in any category
      const hasObservables = protocol._items.some((item) => {
        if (item.type === 'category' && item.children) {
          return item.children.some((child) => child.type === 'observable');
        }
        return false;
      });
      
      return !hasObservables;
    },

    /**
     * Creates a default template for the protocol (1 category + 1 observable)
     * 
     * @returns Promise that resolves when the template is created
     */
    createDefaultTemplate: async (): Promise<void> => {
      requireWritable();
      if (!sharedState.currentProtocol?.id) {
        throw new Error('Current protocol ID is not available');
      }

      // Create default category
      const meta = sharedStateFromObservation.currentObservation?.meta;
      const categoryDefaults = getNewCategoryDefaults(meta, {});
      const category = await protocolService.addCategory({
        protocolId: sharedState.currentProtocol.id,
        name: 'Catégorie 1',
        description: '',
        order: 0,
        ...withAutoColor(categoryDefaults, []),
      });

      // Create default observable in the category
      await protocolService.addObservable({
        protocolId: sharedState.currentProtocol.id,
        parentId: category.id,
        name: 'Observable 1',
        description: '',
        order: 0,
        ...withAutoColor({}, [category]),
      });

      // Reload the protocol to reflect changes
      await methods.loadProtocol(
        options.sharedStateFromObservation.currentObservation
      );
    },

    /**
     * Removes an item from the current protocol
     * After removal, checks if the protocol is empty and creates a default template if needed
     * 
     * @param itemId - ID of the item to remove
     */
    removeItem: async (itemId: string) => {
      requireWritable();
      if (!sharedState.currentProtocol?.id) {
        throw new Error('Current protocol ID is not available');
      }
      
      await protocolService.deleteItem(
        itemId,
        sharedState.currentProtocol.id
      );
      
      // Reload the protocol to reflect changes
      await methods.loadProtocol(
        options.sharedStateFromObservation.currentObservation
      );

      // Check if protocol is now empty and create default template if needed
      const reloadedProtocol = sharedState.currentProtocol;
      if (methods.isProtocolEmpty(reloadedProtocol)) {
        await methods.createDefaultTemplate();
        
        // Return a flag to indicate that a default template was created
        // This can be used by the UI to show a notification
        return { defaultTemplateCreated: true };
      }

      return { defaultTemplateCreated: false };
    },
    
    /**
     * Adds a new category to the protocol
     * 
     * @param category - Category data to add
     */
    addCategory: async (category: AddCategoryDto) => {
      requireWritable();
      const { type: _categoryType, ...payload } = category;
      // Réglages de la chronique pour une nouvelle catégorie continue (frise,
      // fin explicite), sans remplacer ce qui est déjà choisi.
      const defaults = getNewCategoryDefaults(
        sharedStateFromObservation.currentObservation?.meta,
        payload
      );
      await protocolService.addCategory(withAutoColor({ ...payload, ...defaults }));
      // Reload the protocol to reflect changes
      await methods.loadProtocol(
        options.sharedStateFromObservation.currentObservation
      );
    },
    
    /**
     * Adds a new observable to the protocol
     * 
     * @param observable - Observable data to add
     */
    addObservable: async (observable: AddObservableDto) => {
      requireWritable();
      await protocolService.addObservable(withAutoColor(observable));
      // Reload the protocol to reflect changes
      await methods.loadProtocol(
        options.sharedStateFromObservation.currentObservation
      );
    },
    
    /**
     * Edits an existing protocol item
     * 
     * @param item - Updated item data
     */
    editProtocolItem: async (item: EditItemDto) => {
      requireWritable();
      const observation = options.sharedStateFromObservation.currentObservation;
      if (!observation?.id) {
        throw new Error('Impossible de modifier : aucune observation chargée');
      }

      try {
        await protocolService.editItem(item);
        await methods.loadProtocol(observation);
      } catch (error) {
        // Reload protocol from server to prevent persistent error state.
        try {
          await methods.loadProtocol(observation);
        } catch (reloadError) {
          console.error('Failed to reload protocol after edit error:', reloadError);
        }
        throw error;
      }
    },
  };

  // ----------------------------------------------------------------------
  // Synchronisation inter-fenêtres (BroadcastChannel)
  // ----------------------------------------------------------------------
  // Le protocole change rarement pendant un relevé (positions de catégories,
  // ajout/édition). On le diffuse pour garder la fenêtre des boutons alignée.
  const windowSync = useWindowSync();

  if (!hasSetupProtocolWindowSync) {
    hasSetupProtocolWindowSync = true;

    const broadcastProtocol = () => {
      windowSync.broadcast('state:protocol', sharedState.currentProtocol);
    };

    watch(
      () => sharedState.currentProtocol,
      () => {
        if (windowSync.isApplyingRemote()) return;
        if (!windowSync.isOwner && !followerProtocolHydrated) return;
        broadcastProtocol();
      },
      { deep: true }
    );

    windowSync.on('state:protocol', (payload: IProtocol | null, message) => {
      if (isObservationMutationBlocked(message?.obsId ?? sharedStateFromObservation.currentObservation?.id)) return;
      if (!windowSync.isOwner) followerProtocolHydrated = true;
      windowSync.applyRemote(() => {
        sharedState.currentProtocol = payload
          ? { ...payload, _items: payload._items || [] }
          : null;
      });
    });

    windowSync.on('hydrate:request', () => {
      if (windowSync.isOwner) broadcastProtocol();
    });
  }

  // Return both methods and shared state
  return {
    methods,
    sharedState,
  };
};
