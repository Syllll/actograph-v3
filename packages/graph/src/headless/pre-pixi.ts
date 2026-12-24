/**
 * À importer AVANT 'pixi.js' : au chargement, Pixi lit `navigator` (détection
 * Safari), absent de Node 20. Posé le temps du chargement, retiré par `restoreNavigator`.
 */
const added = typeof navigator === 'undefined';
if (added) {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'headless' }, configurable: true });
}
export function restoreNavigator(): void {
  if (added) delete (globalThis as { navigator?: unknown }).navigator;
}
