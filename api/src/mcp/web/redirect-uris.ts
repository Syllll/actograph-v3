const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const LOOPBACK =
  /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::([1-9]\d{0,4}))?(\/[A-Za-z0-9/_.~-]*)?$/;
const MAX_LENGTH = 512;

/** `custom` : schéma propre à une application, jamais accordé (voir plus bas). */
export type RedirectKind = 'hosted' | 'local' | 'custom' | 'invalid';

/**
 * Classe une adresse de retour déclarée. Un schéma propre (`cursor://…`) peut
 * être capté par n'importe quelle application installée : il n'est pas accordé.
 */
export function redirectKind(uri: unknown, ownHost: string): RedirectKind {
  if (typeof uri !== 'string' || uri.length > MAX_LENGTH) return 'invalid';
  // ASCII imprimable, sans fragment ni caractère que les analyseurs d'URL
  // n'interprètent pas tous de la même façon.
  if (!/^[\x21-\x7e]+$/.test(uri) || /[#\\"<>^`{|}]/.test(uri)) {
    return 'invalid';
  }
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return 'invalid';
  }
  if (!/^https?:$/.test(url.protocol)) {
    return /^(javascript|data|vbscript|file|blob|about|ftp|wss?):$/.test(
      url.protocol,
    )
      ? 'invalid'
      : 'custom';
  }
  if (!/^https?:\/\/[^/]/i.test(uri) || url.username || url.password) {
    return 'invalid';
  }
  if (/^[^/]*\/\/[^/?]*@/.test(uri)) return 'invalid';
  // Un point final mène au même serveur sous un autre nom : aucune application
  // n'en a besoin, et les comparaisons qui suivent ne le verraient pas.
  if (url.hostname.endsWith('.')) return 'invalid';
  // L'écran d'accord dirait que l'accès va à ActoGraph, quel que soit le port.
  // Sauf en local, où d'autres programmes ont leur port sur la même adresse.
  const own = ownHost.replace(/:\d+$/, '');
  if (
    url.host === ownHost ||
    (url.hostname === own && !LOOPBACK_HOSTS.includes(own)) ||
    url.hostname === 'actograph.io' ||
    url.hostname.endsWith('.actograph.io')
  ) {
    return 'invalid';
  }
  if (isLocalRedirect(uri)) return 'local';
  return url.protocol === 'https:' ? 'hosted' : 'invalid';
}

export function isLocalRedirect(uri: string): boolean {
  return LOOPBACK_HOSTS.includes(new URL(uri).hostname);
}

/**
 * Comparaison exacte. Seul le port d'une adresse locale peut différer (RFC 8252,
 * 7.3) : l'application prend celui qui est libre au moment de l'ouvrir.
 */
export function redirectMatches(requested: string, allowed: string): boolean {
  if (requested === allowed) return true;
  const a = LOOPBACK.exec(requested);
  const b = LOOPBACK.exec(allowed);
  return (
    !!a && !!b && a[1] === b[1] && a[3] === b[3] && Number(a[2] ?? 80) <= 65535
  );
}

/** Ajoute la réponse à l'adresse de retour, sans toucher à ses paramètres. */
export function callbackUrl(
  uri: string,
  params: Record<string, string | undefined>,
): string {
  const url = new URL(uri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  return url.href;
}
