/** Longueurs acceptées de l'IA ; les DTO de l'application n'en ont pas. */
export const TEXT_LIMITS = {
  /** Règle de `validateObservationName`. */
  chronicleName: 255,
  itemName: 200,
  comment: 1_000,
  description: 5_000,
} as const;

/**
 * Moitié d'un caractère coupé en deux, un emoji par exemple. La base la remplace
 * par « � » dans les relevés mais la garde dans le JSON du protocole : le relevé
 * ne retrouverait plus son observable.
 */
const LONE_SURROGATES =
  /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

export const dropHalfCharacters = (text: string): string =>
  text.replace(LONE_SURROGATES, '');

/** Un nom tient sur une ligne, sans caractère invisible, en Unicode composé. */
export function cleanName(text: string | undefined): string {
  return dropHalfCharacters(text ?? '')
    .normalize('NFC')
    .replace(/[\s\u0000-\u001f\u007f\u200b\u2028\u2029\ufeff]+/g, ' ')
    .trim();
}

/** Texte libre : les retours à la ligne restent. Vide vaut absent. */
export function cleanText(text: string | undefined): string | null {
  return (
    dropHalfCharacters(text ?? '')
      .replace(/\r\n?/g, '\n')
      // PostgreSQL refuse le caractère nul.
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .trim() || null
  );
}

/**
 * Texte à montrer à l'utilisateur dans une phrase d'ActoGraph : une ligne, ni
 * caractère invisible, ni guillemet qui fermerait la citation.
 */
export const plainText = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/["“”«»„‟]/g, "'")
    .trim();
