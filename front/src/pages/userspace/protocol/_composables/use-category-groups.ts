import { normalizeCategoryGroups, syncCategoryGroups, type CategoryGroupMeta } from '@actograph/core';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useChronicleVocabulary } from 'src/composables/use-chronicle-vocabulary';
import { observationService } from '@services/observations/index.service';
import type { ProtocolItem } from '@services/observations/protocol.service';
import { useObservation } from 'src/composables/use-observation';
import {
  mergeMetaIfSameObservation,
  observationGraphMetaPersistQueue,
} from 'src/utils/observation-meta-update';
import { areCategoryGroupsEqual } from 'src/utils/protocol-groups';

/**
 * Persistance de `observation.meta.categoryGroups` (ordre et titre des
 * groupes) : mise à jour optimiste de la chronique courante, puis écriture
 * dans la file partagée avec le graphe (l'API fusionne les clés de `meta`).
 */
export const useCategoryGroups = () => {
  const observation = useObservation();
  const $q = useQuasar();
  const { t } = useI18n();
  const { vt } = useChronicleVocabulary();
  const queue = observationGraphMetaPersistQueue;

  const persist = async (
    observationId: string | number,
    patch: Record<string, unknown>
  ): Promise<void> => {
    try {
      const updated = await observationService.update(Number(observationId), {
        meta: patch,
      });
      if (queue.hasPending(observationId)) {
        return;
      }
      const next = mergeMetaIfSameObservation(
        observation.sharedState.currentObservation,
        observationId,
        updated?.meta
      );
      if (next) {
        observation.sharedState.currentObservation =
          next as typeof observation.sharedState.currentObservation;
      }
    } catch (error) {
      console.error('Failed to persist category groups:', error);
      $q.notify({ type: 'negative', message: vt('protocolUi.groups.saveError') });
    }
  };

  /** Groupes enregistrés, normalisés (liste vide si absents). */
  const storedGroups = (): CategoryGroupMeta[] =>
    normalizeCategoryGroups(
      observation.sharedState.currentObservation?.meta?.categoryGroups
    );

  /** Remplace la valeur locale sans rien écrire (réponse serveur déjà persistée). */
  const setLocalCategoryGroups = (groups: CategoryGroupMeta[]) => {
    const current = observation.sharedState.currentObservation;
    if (!current) return;
    observation.sharedState.currentObservation = {
      ...current,
      meta: { ...(current.meta || {}), categoryGroups: groups },
    };
  };

  const saveCategoryGroups = (groups: CategoryGroupMeta[]): Promise<void> => {
    const current = observation.sharedState.currentObservation;
    if (!current?.id) return Promise.resolve();
    setLocalCategoryGroups(groups);
    return queue.schedule(current.id, { categoryGroups: groups }, persist);
  };

  /**
   * Aligne `categoryGroups` sur les catégories du protocole courant : un
   * groupe sans catégorie disparaît, un nouveau groupe est ajouté à la fin.
   * N'écrit rien si la liste est déjà à jour (aucun groupe = aucune écriture).
   */
  const syncCategoryGroupsWithProtocol = (): Promise<void> => {
    const categories = (observation.protocol.sharedState.currentProtocol?._items ??
      []) as ProtocolItem[];
    const stored = storedGroups();
    const synced = syncCategoryGroups(stored, categories);
    if (areCategoryGroupsEqual(stored, synced)) return Promise.resolve();
    return saveCategoryGroups(synced);
  };

  /** Attend la fin des écritures en cours de la chronique courante. */
  const whenIdle = async (): Promise<void> => {
    const id = observation.sharedState.currentObservation?.id;
    if (id != null) {
      await queue.whenIdle(id);
    }
  };

  return {
    storedGroups,
    setLocalCategoryGroups,
    saveCategoryGroups,
    syncCategoryGroupsWithProtocol,
    whenIdle,
  };
};
