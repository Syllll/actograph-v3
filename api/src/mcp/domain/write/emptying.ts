/**
 * Quand une écriture vide-t-elle une chronique ? Jugé sur ce qui SURVIT de
 * l'état de départ, relevé par relevé, jamais sur des totaux : ajouter des
 * commentaires avant de tout effacer garde le total, pas les observations.
 *
 * Un relevé survit s'il existe toujours, avec le même observable. Il ne survit
 * pas s'il est supprimé, changé en commentaire, donné à un autre observable, ou
 * si c'est un commentaire dont le texte est remplacé. Renommer l'observable
 * dans le protocole ne change rien : le relevé suit le même identifiant.
 *
 * Il faut un accord si, par rapport à l'état de départ :
 * 1. moins de la moitié des relevés survivent ;
 * 2. ou plus aucune catégorie ne reste ;
 * 3. ou moins de la moitié des observables utilisés gardent un relevé : cinq
 *    observables fondus en un seul, même si le plus fréquent domine.
 *
 * Sous `SMALL` relevés, seules les suppressions comptent : corriger l'unique
 * relevé d'une chronique n'est pas la vider.
 *
 * Ce qui reste possible sans accord, par choix : retirer la moitié au plus,
 * attendre 30 minutes que la fenêtre se referme (`EMPTYING_WINDOW_MS`), et
 * recommencer ; changer les heures ou les notes de tous les relevés. Chaque pas
 * s'annule tant que sa photographie est gardée (voir `Interventions.prune`).
 */
import { ReadingTypeEnum } from '@actograph/core';
import type { SnapshotLike } from '../../contracts/snapshot';

const SMALL = 4;

interface Observation {
  name: string;
  /** Observables du protocole qui portent ce nom ; aucun pour un commentaire. */
  observables: readonly string[];
}

/** Ce qu'une chronique contient d'observations. */
export interface ChronicleContent {
  /** Relevés de données, par identifiant : ni Début, ni Fin, ni pauses. */
  readings: ReadonlyMap<number, Observation>;
  /** Identifiants des catégories. */
  categories: ReadonlySet<string>;
}

export const NO_CONTENT: ChronicleContent = {
  readings: new Map(),
  categories: new Set(),
};

type State = Pick<SnapshotLike, 'protocol' | 'readings'>;

export function contentOf({ protocol, readings }: State): ChronicleContent {
  const categories = new Set<string>();
  const byName = new Map<string, string[]>();
  for (const item of itemsOf(protocol?.items)) {
    if (item?.type !== 'observable') {
      categories.add(String(item?.id ?? item?.name));
    }
    for (const child of Array.isArray(item?.children) ? item.children : []) {
      const name = String(child?.name ?? '');
      const ids = byName.get(name) ?? [];
      ids.push(String(child?.id ?? name));
      byName.set(name, ids);
    }
  }
  const data = new Map<number, Observation>();
  for (const { id, type, name } of readings) {
    if (type !== ReadingTypeEnum.DATA || id === undefined) continue;
    data.set(id, {
      name: name ?? '',
      observables: byName.get(name ?? '') ?? [],
    });
  }
  return { readings: data, categories };
}

/** Relevés de données d'une chronique. */
export const countData = (readings: State['readings']): number =>
  readings.filter(({ type }) => type === ReadingTypeEnum.DATA).length;

function itemsOf(items: string | undefined): any[] {
  try {
    const parsed: unknown = JSON.parse(items ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Ce qui survit d'un état de départ. */
export interface Survival {
  readings: { before: number; kept: number };
  categories: { before: number; kept: number };
  /** Observables qui avaient au moins un relevé. */
  observables: { before: number; kept: number };
}

export function survivalOf(
  baseline: ChronicleContent,
  after: ChronicleContent,
): Survival {
  const small = baseline.readings.size < SMALL;
  const used = new Set<string>();
  const alive = new Set<string>();
  let kept = 0;
  for (const [id, observation] of baseline.readings) {
    const key = observation.name.startsWith('#')
      ? undefined
      : observation.observables[0] ?? observation.name;
    if (key !== undefined) used.add(key);
    const now = after.readings.get(id);
    if (!now || !(small || same(observation, now))) continue;
    kept += 1;
    if (key !== undefined) alive.add(key);
  }
  return {
    readings: { before: baseline.readings.size, kept },
    categories: {
      before: baseline.categories.size,
      kept: [...baseline.categories].filter((id) => after.categories.has(id))
        .length,
    },
    observables: small
      ? { before: 0, kept: 0 }
      : { before: used.size, kept: alive.size },
  };
}

const same = (before: Observation, now: Observation): boolean =>
  before.name === now.name ||
  before.observables.some((id) => now.observables.includes(id));

/**
 * Vrai si passer de `current` à `after` vide la chronique telle qu'elle était
 * dans `baseline`. Chaque mesure ne compte que si cette écriture l'aggrave :
 * compléter ou retoucher une chronique déjà vidée n'est pas la vider.
 */
export function wouldEmpty(current: Survival, after: Survival): boolean {
  const { readings, categories, observables } = after;
  return (
    (readings.kept < current.readings.kept &&
      readings.kept * 2 < readings.before) ||
    (categories.kept < current.categories.kept && categories.kept === 0) ||
    (observables.kept < current.observables.kept &&
      observables.kept * 2 < observables.before)
  );
}
