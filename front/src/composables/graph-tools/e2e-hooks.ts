/**
 * Crochets des essais de bout en bout : le canevas ne dit pas au navigateur ce
 * qu'il montre. Posés sur `window` seulement si la page l'a demandé avant le
 * montage du graphe (`window.__ACTOGRAPH_E2E__ = true`), en lecture seule.
 */
import type { PixiApp } from '@actograph/graph';

interface E2eHooks {
  /** Repères et segments, en coordonnées de la fenêtre. */
  __ACTOGRAPH_ADJUST_TARGETS__: () => ReturnType<PixiApp['getAdjustScreenTargets']>;
  /** Textes des annotations données au graphe, vide si elles sont masquées. */
  __ACTOGRAPH_ANNOTATIONS__: () => string[];
}

/** Pose un crochet ; rend la fonction qui le retire. */
export function exposeE2eHook<K extends keyof E2eHooks>(name: K, read: E2eHooks[K]): () => void {
  const page = window as unknown as Partial<E2eHooks> & { __ACTOGRAPH_E2E__?: boolean };
  if (page.__ACTOGRAPH_E2E__ !== true) return () => undefined;
  page[name] = read;
  return () => { if (page[name] === read) delete page[name]; };
}
