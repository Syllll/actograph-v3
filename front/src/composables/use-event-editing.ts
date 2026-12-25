/**
 * Événements ponctuels (catégories discrètes) : lignes en trait vertical sur
 * tout le graphe, ajout, correction et suppression d'un événement daté. Un
 * intitulé nouveau crée l'observable (`useProtocolEditing().addObservable`),
 * puis le relevé est écrit par `useReadingsBatch`, comme une plage : une
 * action de l'historique du graphe. Une date avant le début propose
 * de reculer le début. Rien n'est écrit sur une chronique dont l'édition
 * n'est pas disponible (`usePlotEditingAvailability`).
 */
import { computed } from 'vue';
import {
  DisplayModeEnum,
  getEffectiveDisplayMode,
  getReadingRef,
  ProtocolItemActionEnum,
  ReadingTypeEnum,
  summarizeBatch,
  type IProtocolItem,
  type ReadingBatchOperation,
} from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { useProtocolEditing } from 'src/composables/use-protocol-editing';
import { useChronicleStart, type ChronicleStartOptions } from 'src/composables/use-chronicle-start';
import { usePlotEditingAvailability } from 'src/composables/use-plot-editing-availability';
import { useReadingsBatch, type CommitResult } from 'src/composables/graph-tools/use-readings-batch';
import { currentReadingRef } from 'src/utils/reading-ref';
import { visibleObservables } from 'src/utils/protocol-groups';

/** Ligne d'événements : catégorie discrète. */
export interface EventLine {
  categoryId: string;
  categoryName: string;
  observableNames: string[];
  /** Ses événements sont des traits verticaux sur tout le graphe (sinon : sur sa ligne, ou sur une cible). */
  acrossGraph: boolean;
}

export interface NewEvent {
  categoryId: string;
  name: string;
  date: Date;
}

/** Événement posé : relevé d'une ligne d'événements. */
export interface EventEntry {
  /** Référence du relevé (`getReadingRef`). */
  readingRef: string;
  categoryId: string;
  name: string;
  date: Date;
}

export interface EventEditingOptions {
  /** Notifier les ajouts réussis (ligne, intitulé) ; vrai par défaut. Les erreurs restent notifiées. */
  notifySuccess?: boolean;
  /** Présentation de la question « reculer le début ? » (voir `useChronicleStart`). */
  confirmStartMove?: ChronicleStartOptions['confirm'];
}

export const useEventEditing = (options: EventEditingOptions = {}) => {
  const observation = useObservation();
  const protocolEditing = useProtocolEditing({ notifySuccess: options.notifySuccess });
  const { proposeStartMove } = useChronicleStart({ confirm: options.confirmStartMove });
  const availability = usePlotEditingAvailability();
  const { commit, withStartMove } = useReadingsBatch();

  const categories = computed(() =>
    (observation.protocol.sharedState.currentProtocol?._items ?? []) as IProtocolItem[]);

  const discreteCategories = computed(() => categories.value
    .filter((category) => category.type === 'category' && category.action === ProtocolItemActionEnum.Discrete));
  const toLine = (category: IProtocolItem): EventLine => ({
    categoryId: category.id,
    categoryName: category.name,
    observableNames: visibleObservables(category.children).map((child) => child.name),
    acrossGraph: getEffectiveDisplayMode(category) === DisplayModeEnum.VerticalLine
      && !category.graphPreferences?.supportCategoryId && !category.graphPreferences?.supportGroupName,
  });

  /** Toutes les catégories ponctuelles, dans l'ordre du protocole : leurs événements se corrigent depuis le graphe. */
  const discreteLines = computed<EventLine[]>(() => discreteCategories.value.map(toLine));
  /** Celles qui sont dessinées en trait vertical : les lignes d'événements de l'Atelier. */
  const eventLines = computed<EventLine[]>(() => discreteCategories.value
    .filter((category) => getEffectiveDisplayMode(category) === DisplayModeEnum.VerticalLine)
    .map(toLine));

  const readings = () => (observation.readings.sharedState.currentReadings ?? []) as unknown as
    Array<{ id?: number | null; tempId?: string | null; type?: string; name?: string | null; dateTime: Date | string }>;

  /** Événement posé désigné par la référence de son relevé, même s'il a été enregistré depuis. */
  const findEvent = (readingRef: string): EventEntry | undefined => {
    const ref = currentReadingRef(readings(), readingRef);
    return discreteLines.value.flatMap((line) => eventsOf(line.categoryId)).find((event) => event.readingRef === ref);
  };

  /** Événements posés d'une ligne, dans l'ordre des dates. */
  const eventsOf = (categoryId: string): EventEntry[] => {
    const line = discreteLines.value.find((entry) => entry.categoryId === categoryId);
    if (!line) return [];
    const names = new Set(line.observableNames);
    return readings()
      .map((reading, index) => ({ reading, index }))
      .filter(({ reading }) => reading.type === ReadingTypeEnum.DATA && names.has(reading.name ?? ''))
      .map(({ reading, index }) => ({
        readingRef: getReadingRef(reading as Parameters<typeof getReadingRef>[0], index),
        categoryId,
        name: reading.name ?? '',
        date: new Date(reading.dateTime),
      }))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
  };

  /** Crée une ligne d'événements en trait vertical sur tout le graphe. */
  const addEventLine = (name: string): Promise<boolean> => {
    if (!availability.enabled.value) return Promise.resolve(false);
    return protocolEditing.addCategory({
      name,
      action: ProtocolItemActionEnum.Discrete,
      graphPreferences: { displayMode: DisplayModeEnum.VerticalLine },
    });
  };

  /** Crée l'intitulé dans la ligne s'il est nouveau ; faux si impossible, ou si la chronique a changé. */
  const ensureName = async (line: EventLine, name: string): Promise<boolean> => {
    if (line.observableNames.includes(name)) return true;
    const id = observation.sharedState.currentObservation?.id;
    return (await protocolEditing.addObservable(line.categoryId, { name }))
      && observation.sharedState.currentObservation?.id === id;
  };

  /** Écrit un relevé, en une action ; le graphe montre le résultat, l'échec est notifié. */
  const write = (
    code: 'event-add' | 'event-update' | 'event-delete',
    planned: ReadingBatchOperation,
    observable: string,
  ): Promise<CommitResult> => commit(() => {
    const operation = planned.type === 'create'
      ? planned
      : { ...planned, readingId: currentReadingRef(readings(), planned.readingId) };
    return { operations: [operation], summary: summarizeBatch(code, [operation], { observable }), silent: true };
  });

  /** Ajoute un événement ; crée son intitulé s'il est nouveau. Vrai si écrit. */
  const addEvent = async (event: NewEvent): Promise<boolean> => {
    if (!availability.enabled.value) return false;
    const line = discreteLines.value.find((entry) => entry.categoryId === event.categoryId);
    const name = event.name.trim();
    if (!line || !name || !Number.isFinite(event.date.getTime())) return false;
    if (!(await ensureName(line, name))) return false;
    const operation: ReadingBatchOperation = {
      type: 'create', key: 'event', reading: { type: ReadingTypeEnum.DATA, name, dateTime: event.date },
    };
    const { ok, entryId } = await write('event-add', operation, name);
    if (!ok) return false;
    await proposeStartMove(event.date, (move) => withStartMove(entryId, move));
    return true;
  };

  /** Corrige l'intitulé ou la date d'un événement posé. Vrai si écrit (ou rien à changer). */
  const updateEvent = async (readingRef: string, next: { name: string; date: Date }): Promise<boolean> => {
    if (!availability.enabled.value) return false;
    const current = findEvent(readingRef);
    const line = current ? discreteLines.value.find((entry) => entry.categoryId === current.categoryId) : null;
    const name = next.name.trim();
    if (!current || !line || !name || !Number.isFinite(next.date.getTime())) return false;
    const sameName = name === current.name;
    const sameDate = next.date.getTime() === current.date.getTime();
    if (sameName && sameDate) return true;
    if (!(await ensureName(line, name))) return false;
    const operation: ReadingBatchOperation = {
      type: 'update',
      readingId: readingRef,
      patch: { ...(sameName ? {} : { name }), ...(sameDate ? {} : { dateTime: next.date }) },
    };
    const { ok, entryId } = await write('event-update', operation, name);
    if (!ok) return false;
    if (!sameDate) await proposeStartMove(next.date, (move) => withStartMove(entryId, move));
    return true;
  };

  /** Supprime un événement posé (l'intitulé reste dans la ligne). Vrai si écrit. */
  const deleteEvent = async (readingRef: string): Promise<boolean> => {
    if (!availability.enabled.value) return false;
    const observable = findEvent(readingRef)?.name ?? '';
    return (await write('event-delete', { type: 'delete', readingId: readingRef }, observable)).ok;
  };

  return {
    /** Écriture possible (`usePlotEditingAvailability`). */
    available: availability.enabled,
    eventLines,
    discreteLines,
    eventsOf,
    findEvent,
    addEventLine,
    addEvent,
    updateEvent,
    deleteEvent,
  };
};
