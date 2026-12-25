import type { Door } from '../../../contracts/context';
import type { McpToolErrorDetails } from '../../../contracts/errors';
import type { SnapshotReading } from '../../../contracts/snapshot';
import type { OwnedChronicle } from '../../owned-chronicles';
import type { ReadTask } from '../read-task';

/** Échanges avec le fil de calcul. */
export const READ_WORKER_FILE = 'read-worker.js';

/** Donné au lancement : la même tâche pour toutes les chroniques envoyées. */
export interface ReadJob {
  door: Door;
  task: ReadTask;
}

/**
 * Une chronique arrive par lots, dans l'ordre de l'application : l'API ne la
 * tient jamais entière en mémoire. Le fil répond après `end`.
 */
export type ReadMessage =
  | { type: 'chronicle'; chronicle: OwnedChronicle }
  | { type: 'readings'; readings: SnapshotReading[] }
  | { type: 'end' };

/** Une erreur inconnue n'est décrite que par son nom : son texte peut citer des données. */
export type ReadReply =
  | { ok: true; result: unknown }
  | {
      ok: false;
      error: { code: string; message: string; details?: McpToolErrorDetails };
    }
  | { ok: false; errorName: string };
