import { isWeb } from 'src/platform/runtime';
import { loadPreferences } from './preferences.utils';

export function openPanelWindow(url: string, name: string, features: string): Window | null {
  if (isWeb && loadPreferences().panelTarget === 'tab') return window.open(url, name);
  return window.open(url, name, features);
}

// Un onglet ouvert peut échouer au démarrage (réseau, module indisponible).
// Seul le premier échange a une échéance absolue, indépendante des battements.
export const initialPanelTimeout = (openedAt: number, timeout = 20000) =>
  isWeb && Date.now() - openedAt > timeout;

// Une référence Window reste fiable même si le navigateur suspend les minuteries.
export function panelGone(peer: Window | null, lastSeen: number, desktopTimeout: number): boolean {
  if (isWeb && peer) return peer.closed;
  return !!peer?.closed || Date.now() - lastSeen > (isWeb ? 150000 : desktopTimeout);
}
