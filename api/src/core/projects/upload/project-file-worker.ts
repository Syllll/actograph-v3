/**
 * Fil de lecture d'un fichier de projet. Ne jamais l'importer :
 * `scripts/build-render.js` en fait un fichier à part.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { ProjectError, readProjectFile } from '@actograph/core';
import { tooManyObjects } from './protocol';
import type { ProjectFileJob, ProjectFileReply } from './protocol';

const { bytes, maxReadings } = workerData as ProjectFileJob;

function read(): ProjectFileReply {
  if (tooManyObjects(bytes))
    return { ok: false, code: 'PROJECT_TOO_MANY_READINGS' };
  try {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const file = readProjectFile(content);
    let total = 0;
    for (const chronicle of file.chronicles)
      total += chronicle.readings?.length ?? 0;
    if (total > maxReadings)
      return { ok: false, code: 'PROJECT_TOO_MANY_READINGS' };
    return { ok: true, file };
  } catch (error) {
    return {
      ok: false,
      code: error instanceof ProjectError ? error.code : 'PROJECT_FILE_INVALID',
    };
  }
}

parentPort?.postMessage(read());
