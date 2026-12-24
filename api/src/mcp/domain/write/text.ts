/** Longueurs acceptées de l'IA ; les DTO de l'application n'en ont pas. */
export const TEXT_LIMITS = {
  /** Règle de `validateObservationName`. */
  chronicleName: 255,
  itemName: 200,
  comment: 1_000,
  description: 5_000,
} as const;

/** Un nom tient sur une ligne, sans caractère invisible, en Unicode composé. */
export function cleanName(text: string | undefined): string {
  return (text ?? '')
    .normalize('NFC')
    .replace(/[\s\u0000-\u001f\u007f\u200b\u2028\u2029\ufeff]+/g, ' ')
    .trim();
}

/** Texte libre : les retours à la ligne restent. Vide vaut absent. */
export function cleanText(text: string | undefined): string | null {
  return (
    (text ?? '')
      .replace(/\r\n?/g, '\n')
      // PostgreSQL refuse le caractère nul.
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .trim() || null
  );
}
