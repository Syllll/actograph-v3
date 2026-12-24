/**
 * Écriture de clés entières de `observation.meta` : l'état local change tout
 * de suite, l'API reçoit le morceau par la file commune
 * (`observationGraphMetaPersistQueue`), à son tour.
 *
 * Contrairement à `schedule`, la promesse rend le résultat réel de
 * l'écriture : la copie des relevés d'origine doit être enregistrée avant le
 * premier ajustement. Elle passe donc par `runExclusive`.
 */
import { toRaw } from 'vue';
import { observationService } from '@services/observations/index.service';
import { useObservation } from 'src/composables/use-observation';
import { useWindowSync } from 'src/composables/use-window-sync';
import { isWeb } from 'src/platform/runtime';
import { isObservationMutationBlocked } from 'src/utils/observation-mutation-guard';
import { observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';

type Observation = Pick<ReturnType<typeof useObservation>, 'sharedState'>;
interface OutstandingValue { value: unknown; token: symbol }

let source: Observation | null = null;
/** Valeurs écrites localement et pas encore enregistrées, par chronique et par clé. */
const outstanding = new Map<number, Map<string, OutstandingValue>>();

/**
 * À appeler dans un `setup` : `useObservation` ne peut pas l'être dans un
 * gestionnaire d'événement. L'état est commun à toute l'app, n'importe quelle
 * instance convient.
 */
export function bindObservationMeta(observation: Observation): void {
  source = observation;
}

function writeLocal(observation: Observation, id: number, values: Iterable<[string, unknown]>): void {
  const { sharedState } = observation;
  const current = sharedState.currentObservation;
  if (current?.id !== id) return;
  const meta: Record<string, unknown> = { ...toRaw(current.meta ?? {}) };
  let changed = false;
  for (const [key, value] of values) {
    if (value == null) {
      if (!(key in meta)) continue;
      delete meta[key];
    } else {
      if (toRaw(meta[key]) === value) continue;
      meta[key] = value;
    }
    changed = true;
  }
  if (changed) sharedState.currentObservation = { ...current, meta } as typeof current;
}

/**
 * Écrit des clés entières de `meta`. `null` retire la clé localement (l'API,
 * qui fusionne `meta` clé par clé, enregistre `null`). Si l'écriture échoue,
 * l'état local est rétabli et la promesse rejetée.
 */
export async function applyObservationMetaPatch(patch: Record<string, unknown>): Promise<void> {
  const observation = source ?? useObservation();
  const current = observation.sharedState.currentObservation;
  const id = current?.id;
  if (!current || !id) throw new Error('No observation loaded');
  if (isObservationMutationBlocked(id) || (isWeb && !useWindowSync().canEdit(id))) {
    throw new Error('Read-only observation');
  }
  const entries = Object.entries(patch).map(([key, value]): [string, unknown] => [key, toRaw(value) ?? null]);
  if (entries.length === 0) return;

  const token = Symbol('meta-patch');
  const meta = toRaw(current.meta ?? {}) as Record<string, unknown>;
  const previous = new Map(entries.map(([key]) => [key, toRaw(meta[key])]));
  const pending = outstanding.get(id) ?? new Map<string, OutstandingValue>();
  outstanding.set(id, pending);
  entries.forEach(([key, value]) => pending.set(key, { value, token }));
  writeLocal(observation, id, entries);

  // La réponse d'une écriture partie avant celle-ci a pu remplacer `meta`.
  const keepLocalValues = () => writeLocal(
    observation, id, [...pending].map(([key, { value }]): [string, unknown] => [key, value]));
  const isLatest = (key: string) => pending.get(key)?.token === token;
  try {
    await observationGraphMetaPersistQueue.runExclusive(id, async () => {
      keepLocalValues();
      await observationService.update(id, { meta: Object.fromEntries(entries) });
      keepLocalValues();
    });
  } catch (error) {
    writeLocal(observation, id, [...previous].filter(([key]) => isLatest(key)));
    throw error;
  } finally {
    for (const [key] of entries) if (isLatest(key)) pending.delete(key);
    if (pending.size === 0 && outstanding.get(id) === pending) outstanding.delete(id);
  }
}

/**
 * Relit une clé de `meta` sur le serveur et la reprend localement si elle y
 * est. À utiliser après une écriture dont l'issue est inconnue. Rend vrai si
 * le serveur a la clé.
 */
export async function adoptServerMetaKey(key: string): Promise<boolean> {
  const observation = source ?? useObservation();
  const id = observation.sharedState.currentObservation?.id;
  if (!id) throw new Error('No observation loaded');
  const { meta } = await observationService.findOne(id);
  const value = (meta as Record<string, unknown> | null | undefined)?.[key];
  if (value == null) return false;
  writeLocal(observation, id, [[key, value]]);
  return true;
}
