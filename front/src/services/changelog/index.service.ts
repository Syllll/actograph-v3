import {
  changelogForUpdate,
  changelogHistory,
  parseChangelogEntries,
  type ChangelogEntry,
  type ChangelogTarget,
} from '@actograph/core';
import { isDesktop, isDesktopTest } from 'src/platform/runtime';

/**
 * La cible de cette application. Elle ne montre que les versions publiées pour
 * elle : ActoGraph Test ses versions de test, le bureau diffusé à tous les
 * siennes, l'application web les versions web.
 */
const target: Exclude<ChangelogTarget, 'mobile'> =
  isDesktopTest ? 'desktop-test' : isDesktop ? 'desktop' : 'web';

let bundled: ChangelogEntry[] | undefined;
/** Nouveautés déjà lues, par version proposée : rouvrir la fenêtre ne relit pas le flux. */
const notesByVersion = new Map<string, ChangelogEntry[]>();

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
  target,
  bundledEntries,

  /** Nouveautés de la version utilisée et des précédentes de la même cible, de la plus récente à la plus ancienne. */
  versionHistory: (): ChangelogEntry[] =>
    changelogHistory(bundledEntries(), {
      currentVersion: process.env.APP_VERSION,
      target,
    }),

  /** Ce qu'apporte la mise à jour vers `offeredVersion`. Ne lève jamais d'erreur. */
  updateNotes: async (offeredVersion: string): Promise<ChangelogEntry[]> => {
    const known = notesByVersion.get(offeredVersion);
    if (known) return known;
    const feed = await feedEntries();
    // En cas de doublon, la première entrée l'emporte : le flux passe avant les entrées embarquées.
    const entries = parseChangelogEntries([...feed, ...bundledEntries()]);
    const notes = changelogForUpdate(entries, {
      installedVersion: process.env.APP_VERSION ?? '',
      offeredVersion,
      target,
    });
    // Flux indisponible, ou pas encore à jour pour cette version : la prochaine ouverture réessaie.
    if (feed.some(({ version }) => version === offeredVersion)) notesByVersion.set(offeredVersion, notes);
    return notes;
  },
};
