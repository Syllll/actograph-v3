/** Vrai pour un objet qui n'est ni `null` ni un tableau. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
