/**
 * Lien vers un fichier préparé par l'assistant IA (`/#/ai-file/<id>`). Une
 * session expirée recharge la page sur la connexion et perd l'adresse : elle est
 * donc gardée dans cet onglet jusqu'à ce que la page ait donné sa réponse.
 */
const FILE_PATH = /^\/ai-file\/([A-Za-z0-9_-]{22,})$/;
const FILE_KEY = 'actograph_ai_file';

/** Identifiant du fichier, ou null pour toute autre adresse. */
export const aiFileId = (path: unknown): string | null =>
  (typeof path === 'string' && FILE_PATH.exec(path)?.[1]) || null;

export function rememberAiFile(path: string | null): void {
  try {
    if (path && aiFileId(path)) sessionStorage.setItem(FILE_KEY, path);
    else sessionStorage.removeItem(FILE_KEY);
  } catch {
    // Sans stockage, il faudra rouvrir le lien après la connexion.
  }
}

export function pendingAiFile(): string | null {
  try {
    const path = sessionStorage.getItem(FILE_KEY);
    return aiFileId(path) ? path : null;
  } catch {
    return null;
  }
}

/** À appeler avant la création du routeur, comme `captureConnectRequest`. */
export function captureAiFile(): void {
  const path = window.location.hash.slice(1);
  if (aiFileId(path)) rememberAiFile(path);
}
