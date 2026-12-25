/** Lettres gardées du nom de la chronique : le reste du chemin compte aussi. */
const MAX_LETTERS = 80;
/** Un nom de fichier est limité à 255 octets, date et extension comprises. */
const MAX_BYTES = 180;

/** Noms de périphériques, que Windows refuse avec ou sans extension. */
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i;

/**
 * Nom de fichier tiré d'un titre libre, valable sur Windows, macOS et Linux.
 * Accents, majuscules et autres écritures restent : seuls partent les
 * caractères interdits et ceux qui ne se voient pas. Le sens d'écriture forcé,
 * par exemple, ferait passer une extension pour une autre.
 */
export function fileBase(title: string): string {
  const clean = title
    .normalize('NFC')
    .replace(/[\p{Cs}\p{Cf}\p{Co}\p{Cn}]/gu, '')
    .replace(/[<>:"/\\|?*\p{Cc}\p{Zl}\p{Zp}]+/gu, '_')
    .replace(/\s+/g, ' ');
  let base = '';
  for (const letter of [...clean].slice(0, MAX_LETTERS)) {
    if (Buffer.byteLength(base + letter) > MAX_BYTES) break;
    base += letter;
  }
  // Un point en tête cache le fichier, en queue Windows le retire.
  base = base.replace(/^[\s.]+|[\s.]+$/g, '');
  if (!/[\p{L}\p{N}\p{S}]/u.test(base)) return 'chronique';
  return RESERVED.test(base) ? `_${base}` : base;
}

/**
 * Nom montré dans l'adresse d'un lien. En lettres simples : une adresse avec
 * accents ou parenthèses se coupe quand elle est recopiée dans une discussion.
 * Le nom exact est donné par l'en-tête du téléchargement.
 */
export function urlName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9.-]+/g, '_')
    .replace(/^[_.]+/, '');
}

/**
 * `Content-Disposition` d'un téléchargement (RFC 6266) : le nom exact en UTF-8,
 * et une forme ASCII pour les anciens lecteurs.
 */
export function attachment(name: string): string {
  const ascii = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7e]|["\\%]/gu, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (letter) => `%${letter.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
