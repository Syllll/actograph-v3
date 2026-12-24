/**
 * Lecture du type et de l'interface d'une chronique.
 *
 * Les **faits** enregistrés (base de temps, saisie, vidéo) restent la vérité ;
 * le type déclaré (`meta.chronicleType`) n'est retenu que s'il est compatible
 * avec eux. Une chronique sans déclaration a donc un type sans migration, et
 * une ancienne version de l'app qui change un fait ne rend pas le type faux.
 *
 * Le paramètre `registry` sert aux tests ; l'app utilise toujours `CHRONICLE_TYPES`.
 */
import { ObservationModeEnum, ReadingTypeEnum } from '../enums';
import {
  CHRONICLE_INTERFACE_IDS,
  CHRONICLE_INTERFACE_META_KEY,
  CHRONICLE_TYPES,
  CHRONICLE_TYPE_META_KEY,
  getChronicleTypeDefinition,
  isChronicleTypeId,
  type ChronicleEntry,
  type ChronicleGraphEditing,
  type ChronicleInterfaceId,
  type ChronicleTimeBasis,
  type ChronicleTypeDefinition,
  type ChronicleTypeId,
  type ChronicleTypeRegistry,
} from './registry';

/** Forme minimale d'une observation ; `meta` peut être invalide. */
export interface ChronicleObservationLike {
  mode?: string | null;
  videoPath?: string | null;
  meta?: unknown;
}

export interface ChronicleFacts {
  timeBasis: ChronicleTimeBasis;
  entry: ChronicleEntry;
  /** Vrai si une vidéo est jointe et que l'app s'en sert (voir `readChronicleFacts`). */
  video: boolean;
}

/** `meta` de l'observation, ou un objet vide s'il est absent ou invalide. */
export function readChronicleMeta(
  observation: { meta?: unknown } | null | undefined,
): Readonly<Record<string, unknown>> {
  const meta = observation?.meta;
  return meta && typeof meta === 'object' && !Array.isArray(meta)
    ? (meta as Record<string, unknown>)
    : {};
}

export function isVideoFilePath(path: unknown): path is string {
  return typeof path === 'string' && path.trim() !== '';
}

/** Vrai pour une chronique en saisie manuelle (`meta.entryMode`). */
export function isManualEntry(observation: { meta?: unknown } | null | undefined): boolean {
  return readChronicleMeta(observation).entryMode === 'manual';
}

/**
 * Vrai si le seul relevé d'une saisie manuelle est son Début. L'app le pose à
 * l'ouverture et le reposera : il ne compte pas comme un relevé saisi.
 */
export function hasOnlyAutomaticStart(
  observation: { meta?: unknown } | null | undefined,
  readings: ReadonlyArray<{ type?: string | null }>,
): boolean {
  return isManualEntry(observation) && readings.length === 1 && readings[0].type === ReadingTypeEnum.START;
}

/**
 * Lit les faits ; un `mode` nul ou absent (vieilles chroniques) vaut dates.
 * Une vidéo ne compte qu'en durées, comme à l'écran : en dates, un `videoPath`
 * resté là (import, ancienne bascule de mode) est sans effet.
 */
export function readChronicleFacts(
  observation: ChronicleObservationLike | null | undefined,
): ChronicleFacts {
  const timeBasis = observation?.mode === ObservationModeEnum.Chronometer ? 'chronometer' : 'calendar';
  return {
    timeBasis,
    entry: isManualEntry(observation) ? 'manual' : 'live',
    video: timeBasis === 'chronometer' && isVideoFilePath(observation?.videoPath),
  };
}

/** Vrai si les faits remplissent les exigences du type. */
export function chronicleFactsMatchType(
  facts: ChronicleFacts,
  definition: ChronicleTypeDefinition,
): boolean {
  return (
    (definition.timeBasis === 'any' || definition.timeBasis === facts.timeBasis) &&
    definition.entry === facts.entry &&
    (definition.video === 'any' || (definition.video === 'required') === facts.video)
  );
}

/** Type déduit des faits seuls. Un type à déclarer n'est jamais rendu ici. */
function deduceChronicleType(facts: ChronicleFacts): ChronicleTypeId {
  if (facts.entry === 'manual') return 'manual';
  if (facts.video) return 'video';
  return facts.timeBasis === 'chronometer' ? 'chronometer' : 'direct';
}

/**
 * Les versions 3.1.12 et 3.1.13 n'écrivaient que `meta.interface === 'parcours'` :
 * cette valeur déclare le type Parcours et préfère l'Atelier.
 */
function hasLegacyParcoursInterface(meta: Readonly<Record<string, unknown>>): boolean {
  return meta[CHRONICLE_INTERFACE_META_KEY] === 'parcours';
}

/** Type déclaré, sans vérifier les faits. */
function readDeclaredChronicleType(meta: Readonly<Record<string, unknown>>): ChronicleTypeId | null {
  const declared = meta[CHRONICLE_TYPE_META_KEY];
  if (isChronicleTypeId(declared)) return declared;
  return hasLegacyParcoursInterface(meta) ? 'parcours' : null;
}

export function resolveChronicleType(
  observation: ChronicleObservationLike | null | undefined,
  registry: ChronicleTypeRegistry = CHRONICLE_TYPES,
): ChronicleTypeId {
  const facts = readChronicleFacts(observation);
  const declared = readDeclaredChronicleType(readChronicleMeta(observation));
  return declared && chronicleFactsMatchType(facts, getChronicleTypeDefinition(declared, registry))
    ? declared
    : deduceChronicleType(facts);
}

/** Interfaces proposées par le type de la chronique ; la première est celle par défaut. */
export function chronicleInterfaces(
  observation: ChronicleObservationLike | null | undefined,
  registry: ChronicleTypeRegistry = CHRONICLE_TYPES,
): ChronicleTypeDefinition['interfaces'] {
  return getChronicleTypeDefinition(resolveChronicleType(observation, registry), registry).interfaces;
}

export function chronicleOffersInterface(
  observation: ChronicleObservationLike | null | undefined,
  interfaceId: ChronicleInterfaceId,
  registry: ChronicleTypeRegistry = CHRONICLE_TYPES,
): boolean {
  return chronicleInterfaces(observation, registry).includes(interfaceId);
}

/** Interface préférée ; l'ancienne valeur `'parcours'` se lit `'atelier'`. */
function readPreferredInterface(
  meta: Readonly<Record<string, unknown>>,
): ChronicleInterfaceId | undefined {
  if (hasLegacyParcoursInterface(meta)) return 'atelier';
  return CHRONICLE_INTERFACE_IDS.find((id) => id === meta[CHRONICLE_INTERFACE_META_KEY]);
}

/** La préférence si le type la propose, sinon l'interface par défaut du type. */
export function resolveChronicleInterface(
  observation: ChronicleObservationLike | null | undefined,
  registry: ChronicleTypeRegistry = CHRONICLE_TYPES,
): ChronicleInterfaceId {
  const interfaces = chronicleInterfaces(observation, registry);
  const preferred = readPreferredInterface(readChronicleMeta(observation));
  return preferred && interfaces.includes(preferred) ? preferred : interfaces[0];
}

/**
 * Morceau de `meta` à écrire pour choisir une interface, ou `null` si le type
 * ne la propose pas ou si elle est déjà choisie. Quand le type n'est déclaré
 * que par l'ancienne clé `interface`, il est écrit en même temps : remplacer
 * cette clé seule ferait perdre le type.
 */
export function chronicleInterfaceMetaPatch(
  observation: ChronicleObservationLike | null | undefined,
  interfaceId: ChronicleInterfaceId,
  registry: ChronicleTypeRegistry = CHRONICLE_TYPES,
): Record<string, unknown> | null {
  if (!chronicleOffersInterface(observation, interfaceId, registry)) return null;
  if (resolveChronicleInterface(observation, registry) === interfaceId) return null;
  const type = resolveChronicleType(observation, registry);
  const declarationMissing =
    getChronicleTypeDefinition(type, registry).mustBeDeclared &&
    readChronicleMeta(observation)[CHRONICLE_TYPE_META_KEY] !== type;
  return {
    [CHRONICLE_INTERFACE_META_KEY]: interfaceId,
    ...(declarationMissing ? { [CHRONICLE_TYPE_META_KEY]: type } : {}),
  };
}

/** Règles d'ajustement des relevés sur le graphe. */
export interface GraphEditingPolicy {
  /** Avertissement à accepter avant le premier ajustement. */
  consent: boolean;
  /** Copie des relevés d'origine au premier ajustement. */
  keepOriginal: boolean;
  /** Ce qu'ouvre un toucher sur un segment. */
  tap: 'menu' | 'editor';
  /** Outil actif à l'ouverture de la chronique. */
  defaultTool: 'view' | 'adjust';
}

const GRAPH_EDITING_POLICIES: Readonly<Record<ChronicleGraphEditing, Readonly<GraphEditingPolicy>>> = {
  guarded: { consent: true, keepOriginal: true, tap: 'menu', defaultTool: 'view' },
  free: { consent: false, keepOriginal: false, tap: 'editor', defaultTool: 'adjust' },
};

/** Règles d'ajustement du type de la chronique (objet neuf à chaque appel). */
export function resolveGraphEditingPolicy(
  observation: ChronicleObservationLike | null | undefined,
  registry: ChronicleTypeRegistry = CHRONICLE_TYPES,
): GraphEditingPolicy {
  const { graphEditing } = getChronicleTypeDefinition(resolveChronicleType(observation, registry), registry);
  return { ...GRAPH_EDITING_POLICIES[graphEditing] };
}
