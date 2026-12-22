/**
 * Logique pure de la piste à double poignée de la réglette (TimeRangeTrack).
 *
 * Ce qui est saisi est décidé à l'appui, là où se trouve le pointeur, et ne
 * change plus pendant le geste : une poignée tirée d'un coup sec reste cette
 * poignée, même si le premier déplacement reçu est déjà loin. Les poignées ne
 * se croisent pas : l'une bute contre l'autre.
 *
 * Positions en unités de piste, de 0 à `max`.
 */

export interface TrackPositions {
  min: number;
  max: number;
}

/** `undecided` : poignées confondues, le sens du premier déplacement choisit. */
export type TrackGrab = 'start' | 'end' | 'window' | 'undecided';

export interface TrackGrabResult {
  grab: TrackGrab;
  /** Écart entre le pointeur et le repère saisi, gardé pendant tout le geste (px). */
  offsetPx: number;
  /** Appui hors de la plage : la poignée la plus proche vient sous le pointeur. */
  jump: boolean;
}

/** Sous cet écart, deux poignées sont considérées comme confondues (px). */
const MERGED_THUMBS_PX = 6;
/** Déplacement qui départage deux poignées confondues (px). */
export const UNDECIDED_GRAB_THRESHOLD_PX = 2;

/**
 * Ce qu'un appui saisit : la poignée sous le pointeur (à `grabRadiusPx` près),
 * sinon la fenêtre entre les poignées, sinon la poignée la plus proche, qui
 * vient sous le pointeur.
 */
export function resolveTrackGrab(
  pointerPx: number,
  startPx: number,
  endPx: number,
  grabRadiusPx: number,
): TrackGrabResult {
  const toStart = Math.abs(pointerPx - startPx);
  const toEnd = Math.abs(pointerPx - endPx);
  const nearStart = toStart <= grabRadiusPx;
  const nearEnd = toEnd <= grabRadiusPx;
  if (nearStart && nearEnd) {
    if (endPx - startPx < MERGED_THUMBS_PX) return { grab: 'undecided', offsetPx: pointerPx - startPx, jump: false };
    return toStart <= toEnd
      ? { grab: 'start', offsetPx: pointerPx - startPx, jump: false }
      : { grab: 'end', offsetPx: pointerPx - endPx, jump: false };
  }
  if (nearStart) return { grab: 'start', offsetPx: pointerPx - startPx, jump: false };
  if (nearEnd) return { grab: 'end', offsetPx: pointerPx - endPx, jump: false };
  if (pointerPx > startPx && pointerPx < endPx) return { grab: 'window', offsetPx: pointerPx - startPx, jump: false };
  return { grab: pointerPx <= startPx ? 'start' : 'end', offsetPx: 0, jump: true };
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

/**
 * Positions après déplacement du repère saisi à `targetPx` (pointeur moins
 * l'écart de saisie). Une poignée bute contre l'autre à `minGap` ; la fenêtre
 * garde sa largeur et bute contre les bords de la piste.
 */
export function moveTrackPositions(
  grab: Exclude<TrackGrab, 'undecided'>,
  targetPx: number,
  initial: TrackPositions,
  trackWidthPx: number,
  max: number,
  minGap: number,
): TrackPositions {
  if (!(trackWidthPx > 0) || !Number.isFinite(targetPx)) return { ...initial };
  const value = clamp((targetPx / trackWidthPx) * max, 0, max);
  if (grab === 'start') return { min: Math.min(value, initial.max - minGap), max: initial.max };
  if (grab === 'end') return { min: initial.min, max: Math.max(value, initial.min + minGap) };
  const width = initial.max - initial.min;
  const min = clamp(value, 0, max - width);
  return { min, max: min + width };
}

/** Positions après un pas au clavier sur une poignée ou sur la fenêtre. */
export function stepTrackPositions(
  grab: Exclude<TrackGrab, 'undecided'>,
  delta: number,
  positions: TrackPositions,
  max: number,
  minGap: number,
): TrackPositions {
  if (grab === 'start') {
    return { min: clamp(positions.min + delta, 0, positions.max - minGap), max: positions.max };
  }
  if (grab === 'end') {
    return { min: positions.min, max: clamp(positions.max + delta, positions.min + minGap, max) };
  }
  const width = positions.max - positions.min;
  const min = clamp(positions.min + delta, 0, max - width);
  return { min, max: min + width };
}

/** Pas d'une touche fléchée, en part de la piste ; Page précédente/suivante : dix fois plus. */
export const TRACK_KEY_STEP_RATIO = 0.005;

/**
 * Déplacement demandé par une touche, en unités de piste, ou `null` si la
 * touche ne concerne pas la piste. Début et Fin vont au bout de la course.
 */
export function trackKeyDelta(key: string, max: number): number | null {
  const step = max * TRACK_KEY_STEP_RATIO;
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown': return -step;
    case 'ArrowRight':
    case 'ArrowUp': return step;
    case 'PageDown': return -10 * step;
    case 'PageUp': return 10 * step;
    case 'Home': return -max;
    case 'End': return max;
    default: return null;
  }
}
