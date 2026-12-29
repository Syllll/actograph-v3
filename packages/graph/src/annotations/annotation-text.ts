/** Mise en lignes et troncature du texte des annotations. Module pur, sans Pixi. */

const ELLIPSIS = '…';

type Measure = (text: string) => number;

/**
 * Nombre de premiers caractères qui tiennent dans `maxWidth`, `suffix` compris.
 * Le préfixe mesuré ne dépasse jamais le double de ce qui tient, quelle que
 * soit la longueur du texte.
 */
function countFitting(chars: readonly string[], suffix: string, maxWidth: number, measure: Measure): number {
  const fits = (count: number) => measure(chars.slice(0, count).join('') + suffix) <= maxWidth;
  let fitting = 0;
  let tooLong = 1;
  while (tooLong <= chars.length && fits(tooLong)) {
    fitting = tooLong;
    tooLong = fitting === chars.length ? fitting + 1 : Math.min(2 * fitting, chars.length);
  }
  while (tooLong - fitting > 1) {
    const middle = Math.floor((fitting + tooLong) / 2);
    if (fits(middle)) fitting = middle;
    else tooLong = middle;
  }
  return fitting;
}

function withEllipsis(text: string, maxWidth: number, measure: Measure): string {
  const chars = Array.from(text.trimEnd());
  const kept = chars.slice(0, countFitting(chars, ELLIPSIS, maxWidth, measure));
  const result = kept.join('').trimEnd() + ELLIPSIS;
  return kept.length > 0 || measure(result) <= maxWidth ? result : '';
}

/** Texte sur une ligne, coupé par des points de suspension s'il dépasse. */
export function truncateText(text: string, maxWidth: number, measure: Measure): string {
  const line = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(line);
  if (countFitting(chars, '', maxWidth, measure) === chars.length) return line;
  return withEllipsis(line, maxWidth, measure);
}

/** Retour à la ligne par mots (un mot trop long est coupé), `maxLines` lignes au plus. */
export function wrapText(text: string, maxWidth: number, maxLines: number, measure: Measure): string[] {
  const lines: string[] = [];
  for (const paragraph of text.trim().split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      let rest = Array.from(word);
      let count = Math.max(1, countFitting(rest, '', maxWidth, measure));
      while (count < rest.length && lines.length <= maxLines) {
        lines.push(rest.slice(0, count).join(''));
        rest = rest.slice(count);
        count = Math.max(1, countFitting(rest, '', maxWidth, measure));
      }
      line = rest.join('');
      if (lines.length > maxLines) break;
    }
    lines.push(line);
    if (lines.length > maxLines) break;
  }
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = withEllipsis(kept[maxLines - 1]!, maxWidth, measure);
  return kept;
}

/** Lignes d'une bulle et largeur de la plus longue. */
export interface WrappedText {
  lines: string[];
  width: number;
  /** Rang de la place choisie. */
  room: number;
}

/** Place proposée à un texte. */
export interface TextRoom {
  maxWidth: number;
  maxLines: number;
  /** Refuse la place si un mot doit y être coupé. */
  wholeWords?: boolean;
}

/** Libellé sur une ligne et sa largeur. */
export interface TruncatedText {
  label: string;
  width: number;
}

/**
 * Textes déjà mis en forme, par annotation : une reprojection ne remesure un
 * texte que si la place disponible a changé.
 */
export class AnnotationTextCache {
  private readonly wrapped = new Map<string, WrappedText & { key: string }>();
  private readonly truncated = new Map<string, TruncatedText & { key: string }>();

  constructor(private readonly measure: (text: string, fontSize: number) => number) {}

  /** Dans la première place où le texte tient en entier ; coupé à la dernière. */
  public wrapToFit(id: string, text: string, fontSize: number, rooms: readonly TextRoom[]): WrappedText {
    const key = `${fontSize}|${rooms.map(({ maxWidth, maxLines, wholeWords }) => `${maxWidth}x${maxLines}${wholeWords ? 'w' : ''}`).join()}|${text}`;
    let entry = this.wrapped.get(id);
    if (entry?.key !== key) {
      const measure = (part: string) => this.measure(part, fontSize);
      let lines: string[] = [];
      let room = 0;
      for (const [index, { maxWidth, maxLines, wholeWords }] of rooms.entries()) {
        room = index;
        const cut = wholeWords && text.split(/\s+/).some((word) => measure(word) > maxWidth);
        // Une ligne de plus que permis : le texte ne tient pas.
        lines = wrapText(text, maxWidth, maxLines + 1, measure);
        if (lines.length <= maxLines && !cut) break;
        lines = wrapText(text, maxWidth, maxLines, measure);
      }
      entry = { key, lines, room, width: Math.max(0, ...lines.map(measure)) };
      this.wrapped.set(id, entry);
    }
    return entry;
  }

  public truncate(id: string, text: string, fontSize: number, maxWidth: number): TruncatedText {
    // Au pixel : l'arrondi d'un déplacement ne refait pas la mesure.
    const room = Math.floor(maxWidth);
    const key = `${fontSize}|${room}|${text}`;
    let entry = this.truncated.get(id);
    if (entry?.key !== key) {
      const measure = (part: string) => this.measure(part, fontSize);
      const label = truncateText(text, room, measure);
      entry = { key, label, width: label ? measure(label) : 0 };
      this.truncated.set(id, entry);
    }
    return entry;
  }

  /** Oublie les annotations disparues. */
  public keepOnly(ids: ReadonlySet<string>): void {
    for (const cache of [this.wrapped, this.truncated]) {
      for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
    }
  }
}
