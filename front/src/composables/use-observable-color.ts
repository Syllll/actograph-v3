/**
 * Couleur d'un seul observable (préférences graphiques), sans dépendre du
 * graphe : écriture par la route des préférences, puis rechargement du
 * protocole (le graphe monté se redessine par son chemin habituel). Pour
 * les palettes et le dialogue des couleurs, voir `useGraphPalette`.
 */
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { protocolService } from '@services/observations/protocol.service';
import { useObservation } from 'src/composables/use-observation';

export const useObservableColor = () => {
  const $q = useQuasar();
  const { t } = useI18n();
  const observation = useObservation();
  const protocol = observation.protocol;

  /** Couleur d'un observable. Vrai si écrite. */
  const setObservableColor = async (observableId: string, color: string): Promise<boolean> => {
    const protocolId = protocol.sharedState.currentProtocol?.id;
    if (!protocolId) return false;
    try {
      await protocolService.updateItemGraphPreferences(Number(protocolId), observableId, { color });
    } catch (error) {
      console.error('Failed to set an observable color:', error);
      $q.notify({ type: 'negative', message: t('graphUi.prefsUpdateFailed') });
      return false;
    }
    const current = observation.sharedState.currentObservation;
    if (!current) return true;
    try {
      protocol.sharedState.currentProtocol = await protocolService.findOneFromObservationId(current.id);
    } catch (error) {
      console.error('Failed to reload the protocol after a color change:', error);
    }
    return true;
  };

  return { setObservableColor };
};
