import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

/** Autant de fichiers du même nom dans la même seconde : autre chose cloche. */
const MAX_TRIES = 50;

/**
 * Enregistre un fichier dans le dossier d'export du bureau et rend son chemin,
 * ou `null` si le dossier n'est pas donné ou ne peut pas recevoir de fichier.
 * `name` vient de `fileBase` : il ne contient aucun séparateur.
 */
export async function writeExport(
  { name, extension }: { name: string; extension: string },
  content: Uint8Array,
): Promise<string | null> {
  const folder = process.env.ACTOGRAPH_MCP_EXPORT_DIR;
  if (!folder || !isAbsolute(folder)) return null;
  try {
    await mkdir(folder, { recursive: true });
    // Un lien à la place du dossier enverrait les fichiers ailleurs.
    if (!(await lstat(folder)).isDirectory()) return null;
    const target = await realpath(folder);
    for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
      const suffix = attempt === 1 ? '' : `-${attempt}`;
      const path = join(target, `${name}${suffix}.${extension}`);
      // `O_EXCL` ne remplace aucun fichier et ne suit aucun lien.
      const file = await open(
        path,
        constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
        0o600,
      ).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'EEXIST') return null;
        throw error;
      });
      if (!file) continue;
      try {
        await file.writeFile(content);
      } finally {
        await file.close();
      }
      return path;
    }
    return null;
  } catch (error) {
    // Le message porterait le chemin : seul le code est noté.
    console.error(
      `MCP export folder unavailable: ${(error as NodeJS.ErrnoException).code}`,
    );
    return null;
  }
}
