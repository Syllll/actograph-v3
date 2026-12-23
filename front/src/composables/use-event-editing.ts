/**
 * Événements ponctuels : catégories discrètes dessinées en trait vertical sur
 * tout le graphe, et ajout d'un événement daté. Un intitulé nouveau crée
 * l'observable (`useProtocolEditing().addObservable`), puis le relevé est
 * écrit par l'écriture groupée des relevés (`applyRangeOperations`), comme
 * une plage. Une date avant le début propose de reculer le début.
 */
import { computed } from 'vue';
import { Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import {
  DisplayModeEnum,
  getEffectiveDisplayMode,
  ProtocolItemActionEnum,
  type IProtocolItem,
} from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { useProtocolEditing } from 'src/composables/use-protocol-editing';
import { useChronicleStart } from 'src/composables/use-chronicle-start';
import { visibleObservables } from 'src/utils/protocol-groups';

/** Ligne d'événements : catégorie discrète en trait vertical. */
export interface EventLine {
  categoryId: string;
  categoryName: string;
  observableNames: string[];
}

export interface NewEvent {
  categoryId: string;
  name: string;
  date: Date;
}

export const useEventEditing = () => {
  const { t } = useI18n();
  const observation = useObservation();
  const protocolEditing = useProtocolEditing();
  const { proposeStartMove } = useChronicleStart();

  const categories = computed(() =>
    (observation.protocol.sharedState.currentProtocol?._items ?? []) as IProtocolItem[]);

  /** Catégories ponctuelles dessinées en trait vertical, dans l'ordre du protocole. */
  const eventLines = computed<EventLine[]>(() => categories.value
    .filter((category) => category.type === 'category'
      && category.action === ProtocolItemActionEnum.Discrete
      && getEffectiveDisplayMode(category) === DisplayModeEnum.VerticalLine)
    .map((category) => ({
      categoryId: category.id,
      categoryName: category.name,
      observableNames: visibleObservables(category.children).map((child) => child.name),
    })));

  /** Crée une ligne d'événements en trait vertical sur tout le graphe. */
  const addEventLine = (name: string): Promise<boolean> => protocolEditing.addCategory({
    name,
    action: ProtocolItemActionEnum.Discrete,
    graphPreferences: { displayMode: DisplayModeEnum.VerticalLine },
  });

  /** Ajoute un événement ; crée son intitulé s'il est nouveau. Vrai si écrit. */
  const addEvent = async (event: NewEvent): Promise<boolean> => {
    const line = eventLines.value.find((entry) => entry.categoryId === event.categoryId);
    const name = event.name.trim();
    if (!line || !name || !Number.isFinite(event.date.getTime())) return false;
    if (!line.observableNames.includes(name)) {
      if (!(await protocolEditing.addObservable(line.categoryId, { name }))) return false;
    }
    try {
      await observation.readings.methods.applyRangeOperations([
        { type: 'create', categoryId: line.categoryId, role: 'state', name, dateTime: event.date },
      ]);
    } catch (error) {
      console.error('Event creation failed:', error);
      Notify.create({ type: 'negative', message: t('rangesUi.saveFailed') });
      return false;
    }
    await proposeStartMove(event.date);
    return true;
  };

  return { eventLines, addEventLine, addEvent };
};
