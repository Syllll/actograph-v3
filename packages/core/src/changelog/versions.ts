const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

/** Vrai pour un numéro `X.Y.Z` sans zéro initial ni suffixe. */
export function isChangelogVersion(value: unknown): value is string {
  return typeof value === 'string' && VERSION.test(value);
}

/**
 * Compare deux numéros `X.Y.Z` : négatif si `a` est plus ancien que `b`,
 * positif s'il est plus récent, zéro s'ils sont égaux.
 * Lève une erreur sur un numéro invalide : l'appelant valide ses entrées.
 */
export function compareChangelogVersions(a: string, b: string): number {
  if (!isChangelogVersion(a) || !isChangelogVersion(b))
    throw new Error(`Invalid version: ${isChangelogVersion(a) ? b : a}`);
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}
