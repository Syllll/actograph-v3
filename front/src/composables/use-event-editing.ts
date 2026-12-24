/**
 * Événements ponctuels : catégories discrètes dessinées en trait vertical sur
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
  type IProtocolItem,
  type ReadingBatchOperation,
} from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { useProtocolEditing } from 'src/composables/use-protocol-editing';
import { useChronicleStart, type ChronicleStartOptions } from 'src/composables/use-chronicle-start';
import { usePlotEditingAvailability } from 'src/composables/use-plot-editing-availability';
import { summarizeBatch, useReadingsBatch } from 'src/composables/graph-tools/use-readings-batch';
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

  const readings = () => (observation.readings.sharedState.currentReadings ?? []) as unknown as
    Array<{ id?: number | null; tempId?: string | null; type?: string; name?: string | null; dateTime: Date | string }>;

  /** Événements posés d'une ligne, dans l'ordre des dates. */
  const eventsOf = (categoryId: string): EventEntry[] => {
    const line = eventLines.value.find((entry) => entry.categoryId === categoryId);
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

  /**
   * Événement d'une ligne désigné sur le graphe (intitulé et instant, avec
   * l'identifiant du relevé quand il est connu).
   */
  const findEvent = (target: {
    categoryId: string;
    observableName: string;
    timeMs: number;
    readingId?: number | null;
    readingTempId?: string | null;
  }): EventEntry | null => {
    const events = eventsOf(target.categoryId);
    if (target.readingId != null) {
      const byId = events.find((event) => event.readingRef === `id:${target.readingId}`);
      if (byId) return byId;
    }
    if (target.readingTempId) {
      const byTemp = events.find((event) => event.readingRef === `tmp:${target.readingTempId}`);
      if (byTemp) return byTemp;
    }
    return events.find((event) => event.name === target.observableName
      && event.date.getTime() === target.timeMs) ?? null;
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

  /** Crée l'intitulé dans la ligne s'il est nouveau ; faux si impossible. */
  const ensureName = async (line: EventLine, name: string): Promise<boolean> => {
    if (line.observableNames.includes(name)) return true;
    return protocolEditing.addObservable(line.categoryId, { name });
  };

  /** Écrit un relevé, en une action ; le graphe montre le résultat, l'échec est notifié. */
  const write = (
    code: 'event-add' | 'event-update' | 'event-delete',
    operation: ReadingBatchOperation,
    observable: string,
  ): Promise<boolean> =>
    commit({ operations: [operation], summary: summarizeBatch(code, [operation], { observable }), silent: true });

  /** Ajoute un événement ; crée son intitulé s'il est nouveau. Vrai si écrit. */
  const addEvent = async (event: NewEvent): Promise<boolean> => {
    if (!availability.enabled.value) return false;
    const line = eventLines.value.find((entry) => entry.categoryId === event.categoryId);
    const name = event.name.trim();
    if (!line || !name || !Number.isFinite(event.date.getTime())) return false;
    if (!(await ensureName(line, name))) return false;
    const operation: ReadingBatchOperation = {
      type: 'create', key: 'event', reading: { type: ReadingTypeEnum.DATA, name, dateTime: event.date },
    };
    if (!(await write('event-add', operation, name))) return false;
    await withStartMove(() => proposeStartMove(event.date));
    return true;
  };

  /** Corrige l'intitulé ou la date d'un événement posé. Vrai si écrit (ou rien à changer). */
  const updateEvent = async (readingRef: string, next: { name: string; date: Date }): Promise<boolean> => {
    if (!availability.enabled.value) return false;
    const current = eventLines.value.flatMap((line) => eventsOf(line.categoryId))
      .find((event) => event.readingRef === readingRef);
    const line = current ? eventLines.value.find((entry) => entry.categoryId === current.categoryId) : null;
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
    if (!(await write('event-update', operation, name))) return false;
    if (!sameDate) await withStartMove(() => proposeStartMove(next.date));
    return true;
  };

  /** Supprime un événement posé (l'intitulé reste dans la ligne). Vrai si écrit. */
  const deleteEvent = async (readingRef: string): Promise<boolean> => {
    if (!availability.enabled.value) return false;
    const observable = eventLines.value.flatMap((line) => eventsOf(line.categoryId))
      .find((event) => event.readingRef === readingRef)?.name ?? '';
    return write('event-delete', { type: 'delete', readingId: readingRef }, observable);
  };

  return {
    /** Écriture possible (`usePlotEditingAvailability`). */
    available: availability.enabled,
    eventLines,
    eventsOf,
    findEvent,
    addEventLine,
    addEvent,
    updateEvent,
    deleteEvent,
  };
};
