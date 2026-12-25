import { randomUUID } from 'node:crypto';
import { promises as fs, rmSync } from 'node:fs';
import * as path from 'node:path';

/**
 * Le fichier d'accès dit au pont où joindre ActoGraph. Il est rangé à côté de
 * la base, dans le dossier de données de l'utilisateur : `process.argv[5]` dans
 * l'application, comme `dbPath` (`config/typeorm.config.ts`, qu'on n'importe pas
 * d'ici parce que son chargement lit la configuration et le dossier de test).
 */
export function endpointFilePath(): string {
  const folder =
    process.env.PROD && process.argv[5]
      ? process.argv[5]
      : path.dirname(path.resolve(process.env.DB_NAME || 'actograph.sqlite'));
  return path.join(folder, 'mcp-endpoint.json');
}

/**
 * Écriture atomique : le pont ne lit jamais un fichier à moitié écrit.
 * `secret` entre dans la preuve (`proofOf`) : le fichier reste privé.
 */
export async function writeEndpointFile(
  port: number,
  secret: string,
): Promise<void> {
  const file = endpointFilePath();
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(
      temporary,
      JSON.stringify({
        port,
        secret,
        pid: process.pid,
        startedAt: Date.now(),
      }),
      { flag: 'wx', mode: 0o600 },
    );
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

/** Synchrone : l'arrêt du processus peut suivre immédiatement. */
export function removeEndpointFile(): void {
  rmSync(endpointFilePath(), { force: true });
}
