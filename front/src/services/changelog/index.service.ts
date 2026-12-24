import {
  changelogForUpdate,
  changelogHistory,
  parseChangelogEntries,
  type ChangelogEntry,
} from '@actograph/core';
import { isDesktopTest } from 'src/platform/runtime';

let bundled: ChangelogEntry[] | undefined;

function parseJson(text: unknown): unknown {
  if (typeof text !== 'string') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Entrées embarquées dans l'application lors du build (voir `quasar.config.js`). */
function bundledEntries(): ChangelogEntry[] {
  bundled ??= parseChangelogEntries(parseJson(process.env.CHANGELOG));
  return bundled;
}

/** Flux public, lu par le processus principal ; liste vide s'il est indisponible. */
async function feedEntries(): Promise<ChangelogEntry[]> {
  try {
    return parseChangelogEntries(parseJson(await window.api?.invoke('get-changelog-feed')));
  } catch {
    return [];
  }
}

export default {
  bundledEntries,

  /** Nouveautés de la version utilisée et des précédentes, de la plus récente à la plus ancienne. */
  versionHistory: (): ChangelogEntry[] =>
    changelogHistory(bundledEntries(), {
      currentVersion: process.env.APP_VERSION,
      includeTest: isDesktopTest,
    }),

  /** Ce qu'apporte la mise à jour vers `offeredVersion`. Ne lève jamais d'erreur. */
  updateNotes: async (offeredVersion: string): Promise<ChangelogEntry[]> => {
    // En cas de doublon, la première entrée l'emporte : le flux passe avant les entrées embarquées.
    const entries = parseChangelogEntries([...await feedEntries(), ...bundledEntries()]);
    return changelogForUpdate(entries, {
      installedVersion: process.env.APP_VERSION ?? '',
      offeredVersion,
      includeTest: isDesktopTest,
    });
  },
};
