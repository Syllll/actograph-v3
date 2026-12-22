/**
 * Profils de chronique : préréglages purs, sans logique de rendu.
 *
 * Un profil (`observation.meta.profile`) ne fait que trois choses : il fournit
 * des valeurs par défaut (meta de la chronique et nouvelles catégories
 * continues), il change quelques libellés (côté interface) et il choisit des
 * vues par défaut. Le moteur graphique et les statistiques ne lisent jamais
 * le profil : ils ne connaissent que les options qu'il a posées.
 *
 * Règle : les valeurs par défaut ne remplacent jamais un réglage déjà fait,
 * sauf à l'application explicite du modèle (`buildApplyProfileMetaPatch`).
 */
import { DisplayModeEnum, ProtocolItemActionEnum, TimeDisplayFormatEnum } from '../enums';
import type { IGraphPreferences } from '../types/protocol.types';
import { normalizeGraphColor } from './graph-color';
import { collectProtocolColors, nextDistinctPaletteColor } from './graph-palettes';
import { normalizeProtocolItemAction } from './graph-preferences';
import {
  isStateEndObservable,
  normalizeObservationProfile,
  OBSERVATION_META_KEYS,
  type GraphAxisUnit,
  type GraphFriezeLabelMode,
  type ObservationProfile,
  type ReadingsView,
} from './observation-graph-meta';
import type { ReadingBoundsMode } from './reading-graph-scope';
import type { IReading } from '../types/reading.types';
import { isRecordingActiveFromReadings } from './reading-recording-state';

/** Valeurs de `observation.meta` posées par un profil. */
export interface ProfileObservationMeta {
  profile: ObservationProfile;
  entryMode: 'manual';
  timeDisplayFormat: TimeDisplayFormatEnum;
  graphAxisUnit: GraphAxisUnit;
  graphFriezeLabels: GraphFriezeLabelMode;
  graphFriezeHeight: number;
  readingsView: ReadingsView;
  readingBounds: ReadingBoundsMode;
}

/** Valeurs d'une nouvelle catégorie continue dans une chronique du profil. */
export interface ProfileCategoryDefaults {
  meta: { explicitEnd: true };
  graphPreferences: Pick<IGraphPreferences, 'displayMode'>;
}

export interface ObservationProfileDefaults {
  observationMeta: ProfileObservationMeta;
  continuousCategory: ProfileCategoryDefaults;
  /**
   * Une nouvelle catégorie ou un nouvel observable sans couleur reçoit une
   * couleur distincte de la palette par défaut.
   */
  autoColorNewItems: boolean;
}

const PROFILE_DEFAULTS: Record<ObservationProfile, ObservationProfileDefaults> = {
  parcours: {
    observationMeta: {
      profile: 'parcours',
      entryMode: 'manual',
      timeDisplayFormat: TimeDisplayFormatEnum.DateOnly,
      graphAxisUnit: 'year',
      graphFriezeLabels: 'auto',
      graphFriezeHeight: 26,
      readingsView: 'ranges',
      readingBounds: 'readings',
    },
    continuousCategory: {
      meta: { explicitEnd: true },
      graphPreferences: { displayMode: DisplayModeEnum.Frieze },
    },
    autoColorNewItems: true,
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cloneDefaults(defaults: ObservationProfileDefaults): ObservationProfileDefaults {
  return {
    observationMeta: { ...defaults.observationMeta },
    continuousCategory: {
      meta: { ...defaults.continuousCategory.meta },
      graphPreferences: { ...defaults.continuousCategory.graphPreferences },
    },
    autoColorNewItems: defaults.autoColorNewItems,
  };
}

/** Préréglage d'un profil (copie), `null` pour un profil inconnu ou absent. */
export function getProfileDefaults(profile: unknown): ObservationProfileDefaults | null {
  const known = normalizeObservationProfile(profile);
  return known ? cloneDefaults(PROFILE_DEFAULTS[known]) : null;
}

/** Profil d'une chronique d'après sa `meta`, `null` pour une chronique classique. */
export function getObservationProfile(meta: unknown): ObservationProfile | null {
  return isRecord(meta) ? normalizeObservationProfile(meta[OBSERVATION_META_KEYS.profile]) : null;
}

/**
 * `meta` de création d'une chronique avec profil : les valeurs du préréglage
 * complètent `meta` sans remplacer une clé déjà fournie. Sans profil connu,
 * `meta` est renvoyée telle quelle (copie).
 */
export function withProfileDefaults(
  meta: Record<string, unknown> | null | undefined,
  profile: unknown,
): Record<string, unknown> {
  const source = isRecord(meta) ? { ...meta } : {};
  const defaults = getProfileDefaults(profile);
  if (!defaults) return source;
  return { ...defaults.observationMeta, ...source, profile: defaults.observationMeta.profile };
}

/**
 * `meta` d'une nouvelle chronique en saisie manuelle, classique (`profile`
 * absent) ou avec profil. `readingBounds = 'readings'` y est écrit
 * explicitement : la clé absente vaut `session` (chroniques existantes).
 */
export function buildManualChronicleMeta(profile?: unknown): Record<string, unknown> {
  return withProfileDefaults({ entryMode: 'manual', readingBounds: 'readings' }, profile);
}

/**
 * Valeurs à poser sur une nouvelle catégorie dans une chronique : celles du
 * profil pour une catégorie continue, rien sinon. Une valeur déjà fournie
 * (`meta`, `graphPreferences`) n'est jamais remplacée.
 */
export function getNewCategoryDefaults(
  observationMeta: unknown,
  category: {
    action?: string | null;
    meta?: Record<string, unknown> | null;
    graphPreferences?: IGraphPreferences | null;
  },
): { meta?: Record<string, unknown>; graphPreferences?: IGraphPreferences } {
  const defaults = getProfileDefaults(getObservationProfile(observationMeta));
  const action = normalizeProtocolItemAction(category.action ?? ProtocolItemActionEnum.Continuous);
  const result: { meta?: Record<string, unknown>; graphPreferences?: IGraphPreferences } = {};
  if (category.meta) result.meta = { ...category.meta };
  if (category.graphPreferences) result.graphPreferences = { ...category.graphPreferences };
  if (!defaults || action !== ProtocolItemActionEnum.Continuous) return result;
  result.meta = { ...defaults.continuousCategory.meta, ...(result.meta ?? {}) };
  result.graphPreferences = {
    ...defaults.continuousCategory.graphPreferences,
    ...(result.graphPreferences ?? {}),
  };
  return result;
}

/**
 * Couleur à poser sur une nouvelle catégorie ou un nouvel observable : une
 * couleur de la palette par défaut que le protocole n'utilise pas encore,
 * quand le profil de la chronique le prévoit et que l'élément n'a pas déjà de
 * couleur. `null` sinon (chronique classique : comportement inchangé). Aucune
 * couleur existante n'est modifiée.
 */
export function getNewItemColor(
  observationMeta: unknown,
  protocolItems: Parameters<typeof collectProtocolColors>[0],
  graphPreferences?: { color?: string | null } | null,
): string | null {
  const defaults = getProfileDefaults(getObservationProfile(observationMeta));
  if (!defaults?.autoColorNewItems) return null;
  if (typeof graphPreferences?.color === 'string' && graphPreferences.color.trim()) return null;
  return nextDistinctPaletteColor(collectProtocolColors(protocolItems));
}

/**
 * Patch de `observation.meta` pour appliquer explicitement un profil à une
 * chronique existante : les valeurs du préréglage remplacent les réglages
 * courants (seul cas où elles le font). `null` pour un profil inconnu.
 */
export function buildApplyProfileMetaPatch(profile: unknown): Record<string, unknown> | null {
  const defaults = getProfileDefaults(profile);
  return defaults ? { ...defaults.observationMeta } : null;
}

/** Patch qui retire le profil sans toucher aux autres réglages. */
export function buildRemoveProfileMetaPatch(): Record<string, unknown> {
  return { [OBSERVATION_META_KEYS.profile]: null };
}

/**
 * `meta` complète après application explicite d'un profil : les valeurs du
 * préréglage remplacent les réglages courants, et la valeur précédente de
 * chaque clé écrasée est gardée dans `meta.profilePrevious` (une clé absente y
 * est notée `null`) pour que « Retirer le modèle » la rétablisse. Si un
 * `profilePrevious` existe déjà, il est gardé tel quel. `null` pour un profil
 * inconnu.
 */
export function buildApplyProfileMeta(
  meta: unknown,
  profile: unknown,
): Record<string, unknown> | null {
  const patch = buildApplyProfileMetaPatch(profile);
  if (!patch) return null;
  const source = isRecord(meta) ? meta : {};
  const existing = source[OBSERVATION_META_KEYS.profilePrevious];
  const previous: Record<string, unknown> = {};
  for (const key of Object.keys(patch)) {
    previous[key] = source[key] === undefined ? null : source[key];
  }
  return {
    ...source,
    ...patch,
    [OBSERVATION_META_KEYS.profilePrevious]: isRecord(existing) ? existing : previous,
  };
}

/**
 * `meta` complète après retrait du profil. Avec `meta.profilePrevious`, chaque
 * clé sauvegardée retrouve sa valeur (une valeur `null` retire la clé), puis
 * `profilePrevious` disparaît. Sans sauvegarde (chronique créée directement
 * avec le profil), seul `profile` est remis à vide. Le protocole n'est jamais
 * concerné : frises et observables de fin restent.
 */
export function buildRemoveProfileMeta(meta: unknown): Record<string, unknown> {
  const result: Record<string, unknown> = isRecord(meta) ? { ...meta } : {};
  const previous = result[OBSERVATION_META_KEYS.profilePrevious];
  delete result[OBSERVATION_META_KEYS.profilePrevious];
  if (!isRecord(previous)) {
    return { ...result, ...buildRemoveProfileMetaPatch() };
  }
  for (const [key, value] of Object.entries(previous)) {
    if (value === null || value === undefined) delete result[key];
    else result[key] = value;
  }
  if (result[OBSERVATION_META_KEYS.profile] === undefined) {
    Object.assign(result, buildRemoveProfileMetaPatch());
  }
  return result;
}

/**
 * Vrai si une session d'enregistrement en direct est en cours : chronique
 * hors saisie manuelle dont la dernière session n'a pas de STOP. Appliquer un
 * modèle la ferait passer en saisie manuelle au milieu de l'enregistrement.
 */
export function isLiveRecordingInProgress(
  meta: unknown,
  readings: readonly IReading[],
): boolean {
  if (isRecord(meta) && meta.entryMode === 'manual') return false;
  return isRecordingActiveFromReadings([...readings]);
}

// ---------------------------------------------------------------------------
// Observable existant servant de fin (contournement « observable blanc »)
// ---------------------------------------------------------------------------

const END_NAME_PREFIXES = ['fin', 'vide', 'aucun', 'aucune', 'end', 'none', 'empty'];

function foldName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}

/** Vrai si le nom suggère un observable de fin (« fin », « vide », « aucun »…). */
export function isStateEndLikeName(name: string | null | undefined): boolean {
  if (typeof name !== 'string') return false;
  const folded = foldName(name);
  if (!folded) return false;
  const firstWord = folded.split(/[^a-z0-9]+/).find((part) => part !== '') ?? '';
  return END_NAME_PREFIXES.includes(firstWord);
}

/** Vrai pour une couleur blanche (hex, rgb ou nom). */
export function isWhiteGraphColor(color: string | null | undefined): boolean {
  if (typeof color !== 'string' || color.trim() === '') return false;
  const normalized = normalizeGraphColor(color, '').replace(/\s+/g, '').toLowerCase();
  return normalized === '#ffffff' ||
    normalized === 'rgb(255,255,255)' ||
    /^rgba\(255,255,255,(1|1\.0+)\)$/.test(normalized);
}

interface ObservableLike {
  name?: string | null;
  meta?: Record<string, unknown> | null;
  graphPreferences?: IGraphPreferences | null;
}

/**
 * Observable d'une catégorie continue qui sert probablement de fin d'état :
 * nom commençant par « fin », « vide » ou « aucun » en priorité, sinon couleur
 * blanche. `null` si la catégorie a déjà un observable de fin, si elle n'est
 * pas continue, ou si aucun observable ne le suggère.
 */
export function suggestStateEndObservable<T extends ObservableLike>(category: {
  action?: string | null;
  children?: readonly T[] | null;
}): T | null {
  if (normalizeProtocolItemAction(category.action ?? ProtocolItemActionEnum.Continuous) !==
    ProtocolItemActionEnum.Continuous) return null;
  const children = category.children ?? [];
  if (children.some((child) => isStateEndObservable(child))) return null;
  return children.find((child) => isStateEndLikeName(child.name)) ??
    children.find((child) => isWhiteGraphColor(child.graphPreferences?.color)) ??
    null;
}
