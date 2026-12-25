/**
 * Édition du protocole de la chronique courante : ajout de catégories et
 * d'observables, réordonnancement (flèches et glisser), changement de
 * catégorie, duplication, groupes de catégories. Logique extraite de la page
 * Protocole, sans état d'écran : un écran fournit au besoin sa vue du
 * protocole (`protocol`, `categories`) et rafraîchit son affichage dans
 * `onChanged`. Par défaut, la copie partagée du protocole est éditée.
 *
 * Les écritures passent par les services habituels (`useObservation().protocol`,
 * `protocolService`, file de persistance du `meta`) ; les notifications sont
 * celles de la page Protocole.
 */
import { computed, reactive } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import {
  getCategoryGroup,
  getNewCategoryDefaults,
  getStateEndObservable,
  hasExplicitStateEnd,
  normalizeCategoryGroups,
  syncCategoryGroups,
} from '@actograph/core';
import {
  ProtocolItem,
  ProtocolItemTypeEnum,
  ProtocolItemActionEnum,
  protocolService,
  isObservableNameInUse,
  isReservedObservableName,
  moveObservableToCategory,
  hasObservableGraphPreferences,
  type AddObservableDto,
  type EditItemDto,
} from '@services/observations/protocol.service';
import type { IGraphPreferences } from '@actograph/core';
import { waitForPendingReadingSynchronization } from 'src/composables/use-observation/use-readings';
import { useObservation } from 'src/composables/use-observation';
import {
  buildNewCategoryMeta,
  categoryEditRenamesReadings,
  findSectionNeighborIndex,
  isSameCategorySection,
  listCategoryGroupNames,
  locateObservable,
  moveCategoryGroup,
  nextObservableInsertOrder,
  setCategoryGroupShowTitle,
  visibleObservables,
} from 'src/utils/protocol-groups';
import { useCategoryGroups } from './use-category-groups';

/** Protocole édité, tel que l'écran le connaît. */
export interface ProtocolEditingProtocol {
  id?: number;
  _items?: ProtocolItem[];
}

/** Une modification réussie ; `categoryId` : catégorie à garder visible. */
export interface ProtocolEditingChange {
  categoryId?: string;
}

export interface ProtocolEditingOptions {
  /** Protocole édité ; par défaut la copie partagée. */
  protocol?: () => ProtocolEditingProtocol | null | undefined;
  /** Catégories du protocole, dans l'ordre ; par défaut `_items` du protocole. */
  categories?: () => ProtocolItem[];
  /**
   * Appelé après une écriture réussie (déplacement, duplication, renommage
   * d'un groupe), pendant que le verrou de l'opération est encore posé.
   */
  onChanged?: (change: ProtocolEditingChange) => Promise<void> | void;
  /**
   * Notifier les ajouts réussis (« Catégorie ajoutée », « Observable
   * ajouté »). Vrai par défaut ; les erreurs sont toujours notifiées.
   */
  notifySuccess?: boolean;
}

/** Saisie d'une nouvelle catégorie. */
export interface NewCategoryInput {
  name: string;
  description?: string;
  action: ProtocolItemActionEnum;
  group?: string | null;
  explicitEnd?: boolean;
  /** Préférences graphiques initiales (par exemple le mode d'affichage). */
  graphPreferences?: IGraphPreferences;
}

/** Saisie d'un nouvel observable. */
export interface NewObservableInput {
  name: string;
  description?: string;
}

export const useProtocolEditing = (options: ProtocolEditingOptions = {}) => {
  const observation = useObservation();
  const protocol = observation.protocol;
  const $q = useQuasar();
  const { t } = useI18n();
  const categoryGroups = useCategoryGroups();

  const currentProtocol = (): ProtocolEditingProtocol | null =>
    (options.protocol ? options.protocol() : protocol.sharedState.currentProtocol) ?? null;
  const categories = (): ProtocolItem[] =>
    options.categories
      ? options.categories()
      : ((currentProtocol()?._items ?? []) as ProtocolItem[]);
  const changed = async (change: ProtocolEditingChange = {}) => {
    await options.onChanged?.(change);
  };
  const notifySuccess = (message: string) => {
    if (options.notifySuccess !== false) $q.notify({ type: 'positive', message });
  };

  /** Opérations en cours (protection contre les doubles clics). */
  const busy = reactive({
    movingCategory: false,
    movingObservable: false,
    duplicatingCategory: false,
    savingGroups: false,
    addingCategory: false,
  });

  // Groupes dans l'ordre d'affichage, alignés sur les catégories présentes
  const effectiveCategoryGroups = computed(() =>
    syncCategoryGroups(
      observation.sharedState.currentObservation?.meta?.categoryGroups,
      categories()
    )
  );

  const categoryGroupNames = computed(() =>
    listCategoryGroupNames(
      observation.sharedState.currentObservation?.meta?.categoryGroups,
      categories()
    )
  );

  // Fin explicite cochée par défaut si les réglages de la chronique la prévoient
  const defaultExplicitEnd = computed(
    () =>
      getNewCategoryDefaults(observation.sharedState.currentObservation?.meta, {
        action: ProtocolItemActionEnum.Continuous,
      }).meta?.explicitEnd === true
  );

  const findObservableById = (observableId: string): ProtocolItem | null => {
    for (const category of categories()) {
      if (
        category.type === ProtocolItemTypeEnum.Category &&
        category.children
      ) {
        const match = category.children.find(
          (child: ProtocolItem) => child.id === observableId
        );
        if (match) {
          return match;
        }
      }
    }
    return null;
  };

  // Index bruts (attendus par l'API) ; voisins calculés sans l'observable de fin
  const getObservableLocation = (observableId: string) =>
    locateObservable(categories(), observableId);

  const getCategoryIndex = (category: Pick<ProtocolItem, 'id'>): number => {
    return categories().findIndex((c) => c.id === category.id);
  };

  /** Catégorie telle que chargée (avec l'observable de fin, masqué à l'affichage). */
  const originalCategory = (category: ProtocolItem): ProtocolItem => {
    return categories().find((c) => c.id === category.id) ?? category;
  };

  /**
   * Index (ordre du protocole) de la catégorie voisine dans la même section
   * (même groupe ou sans groupe), ou -1. Sans groupe : la voisine adjacente.
   */
  const categoryNeighborIndex = (category: ProtocolItem, direction: -1 | 1): number => {
    return findSectionNeighborIndex(categories(), category.id, direction);
  };

  const canMoveObservableUp = (observable: ProtocolItem): boolean => {
    const location = getObservableLocation(observable.id);
    return !!location && location.previousIndex !== -1;
  };

  const canMoveObservableDown = (observable: ProtocolItem): boolean => {
    const location = getObservableLocation(observable.id);
    return !!location && location.nextIndex !== -1;
  };

  /**
   * Avec des groupes, une catégorie ne se dépose que sur une catégorie de
   * sa section : le groupe ne change que depuis la fenêtre d'édition.
   */
  const isCategoryDropAllowed = (draggedId: string, target: ProtocolItem): boolean => {
    const dragged = categories().find((c) => c.id === draggedId);
    return isSameCategorySection(dragged, target);
  };

  /** Déplace un observable d'un rang dans sa catégorie (flèches). */
  const moveObservable = async (observable: ProtocolItem, direction: -1 | 1) => {
    if (busy.movingObservable) return;
    const location = getObservableLocation(observable.id);
    const order = direction === -1 ? location?.previousIndex : location?.nextIndex;
    if (!location || order === undefined || order === -1) return;
    const protocolId = currentProtocol()?.id;
    if (!protocol?.methods || !protocolId) return;
    busy.movingObservable = true;
    try {
      await protocol.methods.editProtocolItem({
        id: observable.id,
        protocolId,
        type: ProtocolItemTypeEnum.Observable,
        order,
      });
      await changed({ categoryId: location.categoryId });
    } catch (error) {
      console.error(`Failed to move observable ${direction === -1 ? 'up' : 'down'}:`, error);
      $q.notify({ type: 'negative', message: t('protocolUi.moveObservableFailed') });
    } finally {
      busy.movingObservable = false;
    }
  };

  /** Échange une catégorie avec sa voisine de la même section (flèches). */
  const moveCategory = async (category: ProtocolItem, direction: -1 | 1) => {
    if (busy.movingCategory) return;
    const targetIndex = categoryNeighborIndex(category, direction);
    if (targetIndex === -1) return;
    const protocolId = currentProtocol()?.id;
    if (!protocol?.methods || !protocolId) return;
    busy.movingCategory = true;
    try {
      await protocol.methods.editProtocolItem({
        id: category.id,
        protocolId,
        type: ProtocolItemTypeEnum.Category,
        order: targetIndex,
      });
      await changed();
    } catch (error) {
      console.error(`Failed to move category ${direction === -1 ? 'up' : 'down'}:`, error);
      $q.notify({ type: 'negative', message: t('protocolUi.moveCategoryFailed') });
    } finally {
      busy.movingCategory = false;
    }
  };

  /** Place une catégorie au rang d'une autre de sa section (glisser). */
  const reorderCategory = async (draggedId: string, target: ProtocolItem) => {
    const protocolId = currentProtocol()?.id;
    if (!protocolId || !protocol?.methods) return;
    if (draggedId === target.id || !isCategoryDropAllowed(draggedId, target)) return;
    const fromIndex = getCategoryIndex({ id: draggedId });
    const toIndex = getCategoryIndex(target);
    if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
      return;
    }
    busy.movingCategory = true;
    try {
      await protocol.methods.editProtocolItem({
        id: draggedId,
        protocolId,
        type: ProtocolItemTypeEnum.Category,
        order: toIndex,
      });
      await changed();
    } catch (error) {
      console.error('Failed to reorder category:', error);
      $q.notify({ type: 'negative', message: t('protocolUi.moveCategoryFailed') });
    } finally {
      busy.movingCategory = false;
    }
  };

  /**
   * Place une catégorie avant ou après une autre, dans la grande catégorie de
   * celle-ci (glisser dans l'Atelier) : rang et groupe en une seule écriture.
   * Un groupe quitté par sa dernière catégorie disparaît. Vrai si écrit.
   */
  const placeCategory = async (
    draggedId: string,
    targetId: string,
    side: 'before' | 'after',
  ): Promise<boolean> => {
    const protocolId = currentProtocol()?.id;
    if (!protocolId || !protocol?.methods || busy.movingCategory || draggedId === targetId) return false;
    const list = categories();
    const dragged = list.find((c) => c.id === draggedId);
    // L'API retire la catégorie, puis l'insère : le rang se compte sans elle.
    const others = list.filter((c) => c.id !== draggedId);
    const targetIndex = others.findIndex((c) => c.id === targetId);
    if (!dragged || targetIndex === -1) return false;
    const order = side === 'before' ? targetIndex : targetIndex + 1;
    const group = getCategoryGroup(others[targetIndex]);
    const groupChanged = group !== getCategoryGroup(dragged);
    if (!groupChanged && order === getCategoryIndex(dragged)) return false;
    busy.movingCategory = true;
    try {
      await protocol.methods.editProtocolItem({
        id: draggedId,
        protocolId,
        type: ProtocolItemTypeEnum.Category,
        order,
        ...(groupChanged ? { meta: { ...(dragged.meta || {}), group } } : {}),
      });
      if (groupChanged) void categoryGroups.syncCategoryGroupsWithProtocol();
      await changed({ categoryId: draggedId });
      return true;
    } catch (error) {
      console.error('Failed to place category:', error);
      $q.notify({ type: 'negative', message: t('protocolUi.moveCategoryFailed') });
      return false;
    } finally {
      busy.movingCategory = false;
    }
  };

  /** Change un observable de catégorie (glisser ou fenêtre de déplacement). */
  const moveObservableToOtherCategory = async (observableId: string, targetCategoryId: string) => {
    const protocolId = currentProtocol()?.id;
    if (!protocolId) return;
    const observable = findObservableById(observableId);
    if (!observable) {
      return;
    }
    const currentObservation = observation.sharedState.currentObservation;
    busy.movingObservable = true;
    try {
      await moveObservableToCategory({
        observable,
        targetCategoryId,
        protocolId,
        categories: categories(),
      });
      if (currentObservation) {
        await protocol.methods.loadProtocol(currentObservation);
      }
      await changed({ categoryId: targetCategoryId });
      $q.notify({
        type: 'positive',
        message: t('protocolUi.moveObservableSuccess'),
      });
    } catch (error) {
      console.error('Failed to move observable to category:', error);
      $q.notify({
        type: 'negative',
        message: t('protocolUi.moveObservableFailed'),
      });
    } finally {
      busy.movingObservable = false;
    }
  };

  /** Place un observable au rang d'un autre de la même catégorie (glisser). */
  const reorderObservable = async (observableId: string, targetObservableId: string) => {
    const protocolId = currentProtocol()?.id;
    if (!protocolId || observableId === targetObservableId) return;
    const targetLocation = getObservableLocation(targetObservableId);
    const sourceLocation = getObservableLocation(observableId);
    if (
      !targetLocation ||
      !sourceLocation ||
      targetLocation.categoryId !== sourceLocation.categoryId
    ) {
      return;
    }
    busy.movingObservable = true;
    try {
      await protocol.methods.editProtocolItem({
        id: observableId,
        protocolId,
        type: ProtocolItemTypeEnum.Observable,
        order: targetLocation.index,
      });
      await changed({ categoryId: targetLocation.categoryId });
    } catch (error) {
      console.error('Failed to reorder observable:', error);
      $q.notify({ type: 'negative', message: t('protocolUi.moveObservableFailed') });
    } finally {
      busy.movingObservable = false;
    }
  };

  /**
   * Ajoute une catégorie en fin de protocole (réglages de la chronique pour
   * la fin explicite, `meta.newCategoryDefaults` appliqué par le service).
   * Vrai si elle est créée ; l'écran rafraîchit lui-même son affichage.
   */
  const addCategory = async (input: NewCategoryInput): Promise<boolean> => {
    const protocolId = currentProtocol()?.id;
    if (!protocolId || !protocol?.methods || busy.addingCategory) {
      return false;
    }

    busy.addingCategory = true;
    try {
      const meta = buildNewCategoryMeta(input, defaultExplicitEnd.value);
      await protocol.methods.addCategory({
        protocolId,
        name: input.name,
        description: input.description || undefined,
        order: categories().length,
        action: input.action,
        type: ProtocolItemTypeEnum.Category,
        ...(meta ? { meta } : {}),
        ...(input.graphPreferences ? { graphPreferences: input.graphPreferences } : {}),
      });
      // Un nouveau groupe est ajouté à la fin de la liste des groupes
      if (meta?.group) void categoryGroups.syncCategoryGroupsWithProtocol();

      notifySuccess(t('protocolUi.categoryAdded'));
      return true;
    } catch (error) {
      console.error('Failed to add category inline:', error);
      $q.notify({
        type: 'negative',
        message: t('protocolUi.errAddCategoryFailed'),
      });
      return false;
    } finally {
      busy.addingCategory = false;
    }
  };

  /**
   * Ajoute un observable à la fin d'une catégorie, avant l'observable de fin
   * éventuel. Refuse un nom déjà utilisé dans le protocole. Vrai s'il est créé.
   */
  const addObservable = async (categoryId: string, input: NewObservableInput): Promise<boolean> => {
    const current = currentProtocol();
    if (!current?.id || !protocol?.methods) {
      return false;
    }

    if (isReservedObservableName(input.name)) {
      $q.notify({ type: 'negative', message: t('protocolUi.errObservableNameReserved') });
      return false;
    }

    const items = current._items ?? categories();
    if (isObservableNameInUse(items, input.name)) {
      $q.notify({
        type: 'negative',
        message: t('protocolUi.errObservableNameAlreadyUsed', {
          name: input.name,
        }),
      });
      return false;
    }

    const category = categories().find((c) => c.id === categoryId);
    // Dernier des observables visibles, avant l'observable de fin éventuel
    const childCount = nextObservableInsertOrder(category?.children || []);

    try {
      await protocol.methods.addObservable({
        protocolId: current.id,
        parentId: categoryId,
        name: input.name,
        description: input.description || undefined,
        order: childCount,
        type: ProtocolItemTypeEnum.Observable,
      });

      notifySuccess(t('protocolUi.observableAdded'));
      return true;
    } catch (error) {
      console.error('Failed to add observable inline:', error);
      $q.notify({
        type: 'negative',
        message: t('protocolUi.errAddObservableFailed'),
      });
      return false;
    }
  };

  /**
   * Renomme une catégorie et, si `group` est donné, la range dans ce groupe
   * (`null` : sans groupe). Comme la fenêtre d'édition de la page Protocole :
   * les relevés de fin locaux sont d'abord synchronisés, l'API renomme
   * l'observable de fin et ses relevés, le renommage est reflété dans les
   * relevés chargés, la liste des groupes est réalignée. Vrai si écrit.
   */
  const updateCategory = async (
    categoryId: string,
    changes: { name?: string; group?: string | null },
  ): Promise<boolean> => {
    const protocolId = currentProtocol()?.id;
    const category = categories().find((c) => c.id === categoryId);
    if (!protocolId || !category || !protocol?.methods) return false;
    const name = changes.name === undefined ? category.name : changes.name.trim();
    if (!name) return false;
    const group = changes.group === undefined ? getCategoryGroup(category) : (changes.group?.trim() || null);
    const groupChanged = group !== getCategoryGroup(category);
    if (name === category.name && !groupChanged) return false;
    const endObservable = getStateEndObservable(category);
    try {
      const payload: EditItemDto = {
        id: category.id,
        protocolId,
        name,
        type: ProtocolItemTypeEnum.Category,
      };
      if (groupChanged) payload.meta = { ...(category.meta || {}), group };
      if (categoryEditRenamesReadings(category, name)) {
        await waitForPendingReadingSynchronization();
      }
      await protocol.methods.editProtocolItem(payload);
      if (endObservable && name !== category.name) {
        const reloaded = ((protocol.sharedState.currentProtocol?._items ?? []) as ProtocolItem[])
          .find((item) => item.id === category.id);
        const renamedEnd = getStateEndObservable(reloaded);
        if (renamedEnd && renamedEnd.name !== endObservable.name) {
          observation.readings.methods.applyServerReadingsRename(endObservable.name, renamedEnd.name);
        }
      }
      void categoryGroups.syncCategoryGroupsWithProtocol();
      await changed({ categoryId: category.id });
      return true;
    } catch (error) {
      console.error('Failed to update category:', error);
      $q.notify({ type: 'negative', message: t('protocolUi.errEditCategoryFailed') });
      return false;
    }
  };

  /**
   * Duplique une catégorie juste après elle : groupe et fin explicite gardés,
   * observables recopiés sauf l'observable de fin (l'API en crée un neuf).
   */
  const duplicateCategory = async (displayedCategory: ProtocolItem) => {
    if (busy.duplicatingCategory) return;
    const category = originalCategory(displayedCategory);
    const protocolId = currentProtocol()?.id;
    if (!protocolId || !protocol?.methods) return;
    const currentObservation = observation.sharedState.currentObservation;
    if (!currentObservation) return;
    busy.duplicatingCategory = true;
    try {
      const currentIndex = getCategoryIndex(category);
      const newOrder = currentIndex + 1;

      // La copie garde le groupe et la fin explicite. L'observable de fin
      // n'est pas recopié : l'API en crée un neuf, au nom unique, avec la
      // catégorie (une copie porterait un nom sans lien avec la catégorie).
      const meta: Record<string, unknown> = {};
      const group = getCategoryGroup(category);
      if (group) {
        meta.group = group;
      }
      if (
        hasExplicitStateEnd(category) &&
        category.action !== ProtocolItemActionEnum.Discrete
      ) {
        meta.explicitEnd = true;
      }

      const newCategory = await protocolService.addCategory({
        protocolId,
        name: `${category.name} (${t('dialogs.saveAs.copySuffix')})`,
        description: category.description,
        action: category.action,
        order: newOrder,
        ...(Object.keys(meta).length > 0 ? { meta } : {}),
      });

      const children = visibleObservables(category.children);
      const copySuffix = t('dialogs.saveAs.copySuffix');
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (child.type === ProtocolItemTypeEnum.Observable) {
          const payload: Omit<AddObservableDto, 'type'> = {
            protocolId,
            parentId: newCategory.id,
            name: `${child.name} (${copySuffix})`,
            description: child.description,
            order: i,
          };
          if (child.action) {
            payload.action = child.action;
          }
          if (hasObservableGraphPreferences(child.graphPreferences)) {
            payload.graphPreferences = child.graphPreferences;
          }
          await protocolService.addObservable(payload);
        }
      }

      await protocol.methods.loadProtocol(currentObservation);
      await changed({ categoryId: newCategory.id });
      void categoryGroups.syncCategoryGroupsWithProtocol();

      $q.notify({
        type: 'positive',
        message: t('protocolUi.duplicateCategorySuccess'),
      });
    } catch (error) {
      console.error('Failed to duplicate category:', error);
      $q.notify({
        type: 'negative',
        message: t('protocolUi.duplicateCategoryFailed'),
      });
    } finally {
      busy.duplicatingCategory = false;
    }
  };

  /** Déplace un groupe d'un rang dans la liste des groupes. */
  const moveGroup = (name: string, direction: -1 | 1) => {
    void categoryGroups.saveCategoryGroups(
      moveCategoryGroup(effectiveCategoryGroups.value, name, direction)
    );
  };

  /** Affiche ou masque le titre d'un groupe sur le graphe. */
  const setGroupShowTitle = (name: string, showTitle: boolean) => {
    void categoryGroups.saveCategoryGroups(
      setCategoryGroupShowTitle(effectiveCategoryGroups.value, name, showTitle)
    );
  };

  /** Vrai si un groupe peut être renommé maintenant. */
  const canRenameGroup = (): boolean => !!currentProtocol()?.id && !busy.savingGroups;

  /**
   * Renomme un groupe dans tout le protocole (route dédiée). `value` est
   * nettoyé ; un nom vide ou inchangé ne fait rien.
   */
  const renameGroup = async (name: string, value: string): Promise<boolean> => {
    const to = value.trim();
    const currentObservation = observation.sharedState.currentObservation;
    const protocolId = currentProtocol()?.id;
    if (!to || to === name || !protocolId || !currentObservation || !canRenameGroup()) {
      return false;
    }
    busy.savingGroups = true;
    try {
      // Une écriture en attente ne doit pas réécrire l'ancien nom après coup
      await categoryGroups.whenIdle();
      const result = await protocolService.renameCategoryGroup({
        protocolId,
        from: name,
        to,
      });
      // Une autre chronique a pu être ouverte pendant l'appel.
      if (observation.sharedState.currentObservation?.id !== currentObservation.id) return false;
      // L'API a déjà enregistré la liste : mise à jour locale seulement
      categoryGroups.setLocalCategoryGroups(
        normalizeCategoryGroups(result?.categoryGroups)
      );
      await protocol.methods.loadProtocol(currentObservation);
      await changed();
      return true;
    } catch (error) {
      console.error('Failed to rename category group:', error);
      $q.notify({ type: 'negative', message: t('protocolUi.groups.renameError') });
      return false;
    } finally {
      busy.savingGroups = false;
    }
  };

  /**
   * Retire un groupe : ses catégories restent, sans groupe. Vrai si toutes
   * ont été écrites.
   */
  const ungroupCategories = async (name: string): Promise<boolean> => {
    if (!canRenameGroup()) return false;
    const members = categories().filter((category) => getCategoryGroup(category) === name);
    let done = true;
    for (const member of members) {
      done = (await updateCategory(member.id, { group: null })) && done;
    }
    return done;
  };

  /**
   * Supprime une catégorie, comme la fenêtre de suppression de la page
   * Protocole (même route, mêmes notifications, protocole par défaut recréé
   * s'il devient vide). Ses relevés éventuels ne sont pas touchés. Vrai si
   * supprimée.
   */
  const removeCategory = async (categoryId: string): Promise<boolean> => {
    if (!protocol?.methods || typeof protocol.methods.removeItem !== 'function') return false;
    try {
      const result = await protocol.methods.removeItem(categoryId);
      notifySuccess(t('protocolUi.categoryRemoved'));
      if (result?.defaultTemplateCreated) {
        $q.notify({ type: 'info', message: t('protocolUi.defaultTemplateCreated'), timeout: 5000 });
      }
      void categoryGroups.syncCategoryGroupsWithProtocol();
      await changed();
      return true;
    } catch (error) {
      console.error('Failed to remove category:', error);
      $q.notify({ type: 'negative', message: t('protocolUi.categoryRemoveFailed') });
      return false;
    }
  };

  /**
   * Aligne la liste des groupes sur les catégories (après une suppression,
   * un groupe vide disparaît).
   */
  const syncCategoryGroupsWithProtocol = () => categoryGroups.syncCategoryGroupsWithProtocol();

  return {
    busy,
    effectiveCategoryGroups,
    categoryGroupNames,
    defaultExplicitEnd,
    findObservableById,
    getObservableLocation,
    getCategoryIndex,
    originalCategory,
    categoryNeighborIndex,
    canMoveObservableUp,
    canMoveObservableDown,
    isCategoryDropAllowed,
    moveObservable,
    moveCategory,
    reorderCategory,
    placeCategory,
    moveObservableToOtherCategory,
    reorderObservable,
    addCategory,
    addObservable,
    updateCategory,
    duplicateCategory,
    moveGroup,
    setGroupShowTitle,
    canRenameGroup,
    renameGroup,
    ungroupCategories,
    removeCategory,
    syncCategoryGroupsWithProtocol,
  };
};
