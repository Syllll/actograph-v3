import { stripOriginalReadings } from '@actograph/core';
import { Observation } from '@core/observations/entities/observation.entity';

/**
 * Chronique d'une liste : sans la copie des relevés d'origine, volumineuse et
 * réservée à l'ouverture. Son `meta` est incomplet : l'enregistrer effacerait
 * cette copie. Le type `unknown` le rend refusé par `save`.
 */
export type ObservationListItem = Omit<Observation, 'meta'> & {
  meta?: unknown;
};

/** Élément de liste joint à sa chronique allégée. */
export type WithListObservation<T> = Omit<T, 'observation'> & {
  observation?: ObservationListItem;
};

/** Copie de même classe avec d'autres valeurs : l'entité chargée n'est pas modifiée. */
function copyWith<T extends object, C extends object>(entity: T, changes: C) {
  const copy = Object.create(Object.getPrototypeOf(entity)) as object;
  return Object.assign(copy, entity, changes);
}

export function toListObservation(
  observation: Observation,
): ObservationListItem {
  const meta = stripOriginalReadings(observation.meta);
  return meta === observation.meta
    ? observation
    : copyWith(observation, { meta });
}

export function toListItem<T extends { observation?: Observation }>(
  item: T,
): WithListObservation<T> {
  return item.observation
    ? copyWith(item, { observation: toListObservation(item.observation) })
    : item;
}
