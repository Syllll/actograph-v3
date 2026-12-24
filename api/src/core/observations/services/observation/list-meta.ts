import { stripOriginalReadings } from '@actograph/core';
import { Observation } from '@core/observations/entities/observation.entity';

/**
 * Chronique telle que renvoyée dans une liste : sans la copie des relevés
 * d'origine, volumineuse et réservée à l'ouverture. L'entité chargée n'est pas
 * modifiée.
 */
export function toListObservation(observation: Observation): Observation {
  const meta = stripOriginalReadings(observation.meta);
  return meta === observation.meta
    ? observation
    : Object.assign(new Observation(), observation, { meta });
}

/** Même règle pour un élément de liste joint à sa chronique. */
export function toListItem<T extends { observation?: Observation }>(
  item: T,
): T {
  if (!item.observation) return item;
  const observation = toListObservation(item.observation);
  return observation === item.observation
    ? item
    : Object.assign(Object.create(Object.getPrototypeOf(item)), item, {
        observation,
      });
}
