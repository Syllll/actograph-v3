/**
 * Petit panneau d'un événement ponctuel (`EventEditPanel`, affiché par
 * `EventPanelHost`) : ajout, correction, suppression. Il ne se ferme qu'après
 * l'écriture, faite par `useEventEditing`. Un seul panneau ouvert à la fois,
 * tous composants confondus.
 */
import { computed, reactive } from 'vue';
import {
  getLocalTimeZone,
  getObservationTimeZone,
  TimeDisplayFormatEnum,
} from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import type { RangeEditAnchor } from 'src/composables/use-range-editing';
import {
  useEventEditing,
  type EventEditingOptions,
  type EventLine,
  type NewEvent,
} from 'src/composables/use-event-editing';
import { trackOpenEditor } from 'src/utils/open-editors';

let closeOpened: (() => void) | null = null;

export function useEventPanel(options: Pick<EventEditingOptions, 'confirmStartMove'> = {}) {
  const observation = useObservation();
  const events = useEventEditing({ notifySuccess: false, ...options });
  let count = 0;
  const state = reactive({
    /** Change à chaque ouverture : le formulaire repart de zéro. */
    key: 0,
    line: null as EventLine | null,
    anchor: null as RangeEditAnchor | null,
    initialDate: null as Date | null,
    initialName: '',
    /** Relevé corrigé, `null` pour un ajout. */
    readingRef: null as string | null,
    busy: false,
  });

  trackOpenEditor(() => state.line !== null);

  const close = () => {
    state.line = null;
    if (closeOpened === close) closeOpened = null;
  };

  const show = (
    categoryId: string,
    anchor: RangeEditAnchor | null,
    initial: { date: Date | null; name: string; readingRef: string | null },
  ) => {
    const line = events.discreteLines.value.find((entry) => entry.categoryId === categoryId);
    if (!line || !events.available.value) return;
    if (closeOpened !== close) closeOpened?.();
    closeOpened = close;
    Object.assign(state, {
      key: ++count,
      line,
      anchor,
      initialDate: initial.date,
      initialName: initial.name,
      readingRef: initial.readingRef,
      busy: false,
    });
  };

  /** Ajout dans une catégorie ponctuelle, à une date proposée. */
  const create = (categoryId: string, date: Date | null, anchor: RangeEditAnchor | null, name = '') =>
    show(categoryId, anchor, { date, name, readingRef: null });

  /** Correction ou suppression d'un événement posé. */
  const edit = (categoryId: string, readingRef: string, anchor: RangeEditAnchor | null) => {
    const found = events.findEvent(readingRef);
    if (found) show(categoryId, anchor, { date: found.date, name: found.name, readingRef: found.readingRef });
  };

  const write = async (action: () => Promise<boolean>) => {
    if (state.busy) return;
    const { key } = state;
    state.busy = true;
    const done = await action();
    // Un autre événement a pu être ouvert entre-temps.
    if (state.key !== key) return;
    state.busy = false;
    if (done) close();
  };
  const submit = (event: NewEvent) => {
    const { readingRef } = state;
    return write(() => (readingRef
      ? events.updateEvent(readingRef, { name: event.name, date: event.date })
      : events.addEvent(event)));
  };
  const remove = async () => {
    const { readingRef } = state;
    if (readingRef) await write(() => events.deleteEvent(readingRef));
  };

  /** Intitulés des autres lignes (un nom est unique dans le protocole). */
  const takenNames = computed(() => (observation.protocol.sharedState.currentProtocol?._items ?? [])
    .filter((item) => item.type === 'category' && item.id !== state.line?.categoryId)
    .flatMap((item) => (item.children ?? []).map((child) => child.name)));

  const time = computed(() => {
    const meta = observation.sharedState.currentObservation?.meta;
    const duration = observation.isChronometerMode.value;
    return {
      timeKind: duration
        ? 'duration' as const
        : meta?.timeDisplayFormat === TimeDisplayFormatEnum.DateOnly ? 'date' as const : 'calendar' as const,
      timeZone: getObservationTimeZone(meta) ?? getLocalTimeZone(),
      durationOrigin: duration ? observation.chronometerMethods.getT0() : null,
    };
  });

  return { state, takenNames, time, create, edit, submit, remove, close };
}

export type EventPanelController = ReturnType<typeof useEventPanel>;
