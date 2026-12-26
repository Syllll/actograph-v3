import type { ProjectFile } from '@actograph/core';

/** Fichier du fil, produit par `scripts/build-render.js`. */
export const PROJECT_FILE_WORKER = 'project-file-worker.js';

export interface ProjectFileJob {
  bytes: Uint8Array;
  maxReadings: number;
}

export type ProjectFileReply =
  | { ok: true; file: ProjectFile }
  | { ok: false; code: string };

/**
 * Objets et tableaux JSON au plus dans un fichier valide : les relevés, puis les
 * éléments de protocole et leurs rapprochements (5 000 par chronique). Au-delà, un `{}` ou un `[]` répété 8 millions
 * de fois tiendrait en 25 Mio et demanderait plus de mémoire que ce que le fil a droit.
 */
const MAX_OBJECTS = 3_000_000;
export function tooManyObjects(bytes: Uint8Array): boolean {
  let count = 0;
  for (let i = 0; i < bytes.length; i++)
    if ((bytes[i] === 0x7b || bytes[i] === 0x5b) && ++count > MAX_OBJECTS)
      return true;
  return false;
}
