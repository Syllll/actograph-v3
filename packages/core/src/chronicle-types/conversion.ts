/**
 * Conversion d'une chronique d'un type vers un autre.
 *
 * Les règles sont écrites par axe (base de temps, saisie, vidéo), jamais par
 * paire de types : la conversion est possible si chaque axe qui change
 * l'autorise. Un nouveau type n'ajoute donc aucune règle ici.
 *
 * La saisie ne passe de manuelle à directe que sur une chronique sans relevé :
 * on ne prolonge pas en direct des relevés saisis à la main.
 *
 * `blockers` et `effects` sont des codes que l'interface traduit.
 */
import { TimeDisplayFormatEnum, type ObservationModeEnum } from '../enums';
import { readAnnotations } from '../annotations/read-write';
import { isEndRequired, OBSERVATION_META_KEYS } from '../utils/observation-graph-meta';
import { CHRONICLE_TIME_BASIS_MODES } from './creation';
import {
  CHRONICLE_INTERFACE_META_KEY,
  CHRONICLE_TYPE_META_KEY,
  getChronicleTypeDefinition,
  type ChronicleInterfaceId,
  type ChronicleTimeBasis,
  type ChronicleTypeDefinition,
  type ChronicleTypeId,
} from './registry';
import {
  isVideoFilePath,
  readChronicleFacts,
  readChronicleMeta,
  resolveChronicleInterface,
  resolveChronicleType,
  type ChronicleFacts,
  type ChronicleObservationLike,
} from './resolve';

export const CHRONICLE_CONVERSION_BLOCKERS = [
  /** La chronique est déjà de ce type. */
  'sameType',
  /** Dates ↔ durées : la chronique a des relevés. */
  'timeBasisHasReadings',
  /** Manuelle → en direct : la chronique a des relevés. */
  'entryToLiveHasReadings',
  /** Dates ↔ durées : une vidéo est jointe. */
  'timeBasisHasVideo',
  /** En direct ↔ manuelle : un enregistrement est en cours. */
  'entryWhileRecording',
  /** Joindre une vidéo : l'enregistrement a déjà démarré. */
  'videoRecordingStarted',
  /** Une vidéo jointe ne se retire pas. */
  'videoCannotBeRemoved',
] as const;
export type ChronicleConversionBlocker = (typeof CHRONICLE_CONVERSION_BLOCKERS)[number];

export const CHRONICLE_CONVERSION_EFFECTS = [
  'interfaceToAtelier',
  'interfaceToFull',
  'entryToManual',
  'entryToLive',
  'timeBasisToChronometer',
  'timeBasisToCalendar',
  'videoAttached',
  /** Saisie manuelle : le lecteur n'est plus affiché, le fichier reste joint. */
  'videoHidden',
  /** Vers une saisie manuelle : pas de statistiques tant que la Fin manque. */
  'endReadingRequired',
  /** Le réglage d'affichage « dates seules » reste : heures masquées sur un enregistrement. */
  'hoursStayHidden',
  /** Le même réglage, en durées : le graphe n'affiche que des jours. */
  'durationsShownInDays',
  /** `newCategoryDefaults` posé : les nouvelles catégories sont des frises à fin explicite. */
  'categoryDefaultsSet',
  /** `newCategoryDefaults` retiré. */
  'categoryDefaultsRemoved',
  /** Le Début automatique est supprimé ; l'observation posera le sien au démarrage. */
  'automaticStartRemoved',
  /** Le Début automatique est remplacé par un autre, dans la nouvelle base de temps. */
  'automaticStartReplaced',
  /** Une saisie manuelle sans relevé reçoit un Début automatique. */
  'automaticStartAdded',
  /** Changement de base de temps : les annotations sont décalées avec l'origine. */
  'annotationsMoved',
] as const;
export type ChronicleConversionEffect = (typeof CHRONICLE_CONVERSION_EFFECTS)[number];

/** Pourquoi on ne pourra pas revenir au type de départ. */
export type ChronicleConversionNoReturn =
  /** Une vidéo jointe ne se retire pas. */
  | 'videoAttached'
  /** Des relevés passent en saisie manuelle : ils interdisent de revenir en direct. */
  | 'readingsStayManual';

export interface ChronicleConversionContext {
  /** La chronique a au moins un relevé, sans compter un Début automatique (`hasOnlyAutomaticStart`). */
  hasReadings: boolean;
  /** Le seul relevé est un Début automatique (`hasOnlyAutomaticStart`) ; faux si absent. */
  hasAutomaticStart?: boolean;
  /** Le relevé Fin manque (`hasMissingStopReading`) ; faux si absent. */
  missingEnd?: boolean;
  /** Un enregistrement en direct est en cours. */
  recording: boolean;
  /** La session a déjà démarré, ou du temps s'est écoulé. */
  recordingStarted: boolean;
  /** Fichier choisi, quand la conversion joint une vidéo. */
  videoPath?: string | null;
  /** Dates ou durées, quand le type cible laisse le choix (défaut : la base actuelle). */
  timeBasis?: ChronicleTimeBasis;
}

/** Corps du PATCH de l'observation ; `meta` est fusionné clé par clé, `null` retire une clé. */
export interface ChronicleConversionPatch {
  mode?: ObservationModeEnum;
  videoPath?: string;
  meta: Record<string, unknown>;
}

export interface ChronicleConversionPlan {
  from: ChronicleTypeId;
  to: ChronicleTypeId;
  /** Vrai si rien ne bloque ; il peut encore manquer le fichier vidéo. */
  allowed: boolean;
  blockers: ChronicleConversionBlocker[];
  effects: ChronicleConversionEffect[];
  /**
   * Un Début automatique ne vaut plus après la conversion : la base de temps
   * change, ou la saisie devient directe et « Démarrer » posera le sien.
   * L'appelant le supprime avant d'écrire le PATCH.
   */
  dropsAutomaticStart: boolean;
  /** Faux s'il y a une raison de non-retour (`noReturnReason`). */
  reversible: boolean;
  /**
   * `videoAttached` : la conversion joint une vidéo, ou remet en service un
   * fichier déjà là. `readingsStayManual` : saisie directe → manuelle avec des relevés.
   */
  noReturnReason: ChronicleConversionNoReturn | null;
  /** Vrai si la conversion est possible mais attend `context.videoPath`. */
  needsVideoFile: boolean;
  /** `null` si la conversion est bloquée ou attend un fichier vidéo. */
  patch: ChronicleConversionPatch | null;
}

/** Ce qu'un axe qui change interdit et provoque. */
interface AxisChange {
  blockers: ChronicleConversionBlocker[];
  effects: ChronicleConversionEffect[];
}

const UNCHANGED: Readonly<AxisChange> = { blockers: [], effects: [] };

const TIME_BASIS_EFFECTS: Record<ChronicleTimeBasis, ChronicleConversionEffect> = {
  calendar: 'timeBasisToCalendar',
  chronometer: 'timeBasisToChronometer',
};

const ENTRY_EFFECTS: Record<ChronicleFacts['entry'], ChronicleConversionEffect> = {
  live: 'entryToLive',
  manual: 'entryToManual',
};

const INTERFACE_EFFECTS: Record<ChronicleInterfaceId, ChronicleConversionEffect> = {
  atelier: 'interfaceToAtelier',
  full: 'interfaceToFull',
};

/** Garde les codes dont la condition est vraie, dans l'ordre donné. */
function activeBlockers(
  conditions: ReadonlyArray<readonly [ChronicleConversionBlocker, boolean]>,
): ChronicleConversionBlocker[] {
  return conditions.filter(([, active]) => active).map(([code]) => code);
}

/**
 * Faits de la chronique une fois convertie. `hasVideoFile` : un `videoPath` est
 * enregistré, même sans effet en dates ; passer en durées le remet en service.
 */
function targetFacts(
  facts: ChronicleFacts,
  target: ChronicleTypeDefinition,
  hasVideoFile: boolean,
  context: ChronicleConversionContext,
): ChronicleFacts {
  const timeBasis =
    target.timeBasis === 'any' ? context.timeBasis ?? facts.timeBasis : target.timeBasis;
  return {
    timeBasis,
    entry: target.entry,
    video: target.video === 'required' || (hasVideoFile && timeBasis === 'chronometer'),
  };
}

/** Même règle que la bascule calendrier / chronomètre : ni relevé, ni vidéo jointe. */
function timeBasisChange(
  before: ChronicleFacts,
  after: ChronicleFacts,
  context: ChronicleConversionContext,
): AxisChange {
  if (before.timeBasis === after.timeBasis) return UNCHANGED;
  return {
    blockers: activeBlockers([
      ['timeBasisHasReadings', context.hasReadings],
      ['timeBasisHasVideo', before.video],
    ]),
    effects: [TIME_BASIS_EFFECTS[after.timeBasis]],
  };
}

function entryChange(
  before: ChronicleFacts,
  after: ChronicleFacts,
  context: ChronicleConversionContext,
): AxisChange {
  if (before.entry === after.entry) return UNCHANGED;
  return {
    blockers: activeBlockers([
      // Définitif d'abord : un enregistrement en cours, lui, peut être terminé.
      ['entryToLiveHasReadings', after.entry === 'live' && context.hasReadings],
      ['entryWhileRecording', context.recording],
    ]),
    effects: [ENTRY_EFFECTS[after.entry]],
  };
}

/**
 * Des relevés n'empêchent pas de joindre une vidéo : ils ne comptent que si la
 * base de temps change aussi (voir `timeBasisChange`).
 */
function videoChange(
  before: ChronicleFacts,
  after: ChronicleFacts,
  target: ChronicleTypeDefinition,
  context: ChronicleConversionContext,
): AxisChange {
  if (target.video === 'forbidden' && (before.video || after.video)) {
    return { blockers: ['videoCannotBeRemoved'], effects: [] };
  }
  // Seule la saisie en direct affiche le lecteur.
  const showedPlayer = before.video && before.entry === 'live';
  const showsPlayer = after.video && after.entry === 'live';
  if (before.video) return { blockers: [], effects: showedPlayer && !showsPlayer ? ['videoHidden'] : [] };
  if (!after.video) return UNCHANGED;
  return {
    blockers: activeBlockers([
      ['videoRecordingStarted', context.recordingStarted || context.recording],
    ]),
    effects: showsPlayer ? ['videoAttached'] : [],
  };
}

/**
 * `meta` à fusionner. Les réglages existants ne sont jamais modifiés : une
 * valeur de départ n'est posée que si elle est absente (ou retirée par `null`).
 * Seule exception : `newCategoryDefaults`, réglage de saisie manuelle (nouvelles
 * catégories à fin explicite), est retiré quand la saisie devient directe.
 */
function conversionMetaPatch(
  observation: ChronicleObservationLike | null | undefined,
  before: ChronicleFacts,
  target: ChronicleTypeDefinition,
): Record<string, unknown> {
  const current = readChronicleMeta(observation);
  const startsManualEntry = before.entry !== 'manual' && target.entry === 'manual';
  const startsLiveEntry = before.entry === 'manual' && target.entry === 'live';
  const categoryDefaults = OBSERVATION_META_KEYS.newCategoryDefaults;
  const defaults = {
    ...(startsManualEntry ? { endRequired: true } : {}),
    ...target.conversionMeta(),
  };
  return {
    ...(startsLiveEntry && current[categoryDefaults] != null ? { [categoryDefaults]: null } : {}),
    ...Object.fromEntries(
      Object.entries(defaults).filter(([key]) => current[key] === undefined || current[key] === null),
    ),
    [CHRONICLE_TYPE_META_KEY]: target.id,
    // La chronique prend l'interface par défaut de son nouveau type.
    [CHRONICLE_INTERFACE_META_KEY]: null,
    entryMode: target.entry === 'manual' ? 'manual' : null,
  };
}

/**
 * Conséquences que les axes ne disent pas : relevés déjà là, réglages gardés
 * ou retirés, Début automatique, annotations. `metaPatch` est celui de la
 * conversion : l'annonce ne peut pas s'écarter de ce qui est écrit.
 */
function consequenceEffects(
  observation: ChronicleObservationLike | null | undefined,
  before: ChronicleFacts,
  after: ChronicleFacts,
  metaPatch: Record<string, unknown>,
  context: ChronicleConversionContext,
): ChronicleConversionEffect[] {
  const meta = readChronicleMeta(observation);
  const { hasReadings, hasAutomaticStart = false, missingEnd = false } = context;
  const inDates = after.timeBasis === 'calendar';
  const timeBasisChanges = before.timeBasis !== after.timeBasis;
  const becomesLive = before.entry === 'manual' && after.entry === 'live';
  const becomesManual = before.entry === 'live' && after.entry === 'manual';
  const dateOnly = meta.timeDisplayFormat === TimeDisplayFormatEnum.DateOnly;
  const categoryDefaults = metaPatch[OBSERVATION_META_KEYS.newCategoryDefaults];
  const dropsStart = hasAutomaticStart && (timeBasisChanges || becomesLive);
  const annotations = readAnnotations(meta);

  const conditions: ReadonlyArray<readonly [ChronicleConversionEffect, boolean]> = [
    ['endReadingRequired',
      becomesManual && hasReadings && missingEnd && isEndRequired({ ...meta, ...metaPatch })],
    ['hoursStayHidden', dateOnly && becomesLive && inDates],
    ['durationsShownInDays', dateOnly && timeBasisChanges && !inDates],
    ['categoryDefaultsSet', categoryDefaults != null],
    ['categoryDefaultsRemoved', categoryDefaults === null],
    ['automaticStartRemoved', dropsStart && after.entry === 'live'],
    ['automaticStartReplaced', dropsStart && after.entry === 'manual'],
    ['automaticStartAdded', becomesManual && !hasReadings],
    ['annotationsMoved', timeBasisChanges && !annotations.readOnly && annotations.items.length > 0],
  ];
  return conditions.filter(([, active]) => active).map(([code]) => code);
}

/**
 * Prépare la conversion sans rien écrire : ce qui la bloque, ce qu'elle
 * change, et le PATCH à envoyer. Protocole et relevés saisis ne sont jamais touchés.
 */
export function planChronicleConversion(
  observation: ChronicleObservationLike | null | undefined,
  targetTypeId: ChronicleTypeId,
  context: ChronicleConversionContext,
): ChronicleConversionPlan {
  const from = resolveChronicleType(observation);
  if (from === targetTypeId) {
    return {
      from,
      to: targetTypeId,
      allowed: false,
      blockers: ['sameType'],
      effects: [],
      dropsAutomaticStart: false,
      reversible: true,
      noReturnReason: null,
      needsVideoFile: false,
      patch: null,
    };
  }

  const target = getChronicleTypeDefinition(targetTypeId);
  const before = readChronicleFacts(observation);
  const hasVideoFile = isVideoFilePath(observation?.videoPath);
  const after = targetFacts(before, target, hasVideoFile, context);
  const changes = [
    timeBasisChange(before, after, context),
    entryChange(before, after, context),
    videoChange(before, after, target, context),
  ];

  const blockers = changes.flatMap((change) => change.blockers);
  // Le PATCH retire la préférence : la cible s'ouvre dans son interface par défaut.
  const nextInterface = target.interfaces[0];
  const interfaceChanges = resolveChronicleInterface(observation) !== nextInterface;
  const metaPatch = conversionMetaPatch(observation, before, target);
  const effects = [
    ...(interfaceChanges ? [INTERFACE_EFFECTS[nextInterface]] : []),
    ...changes.flatMap((change) => change.effects),
    ...consequenceEffects(observation, before, after, metaPatch, context),
  ];

  const allowed = blockers.length === 0;
  const attachesVideo = !before.video && after.video;
  const videoPath = attachesVideo && isVideoFilePath(context.videoPath) ? context.videoPath : null;
  const needsVideoFile = allowed && attachesVideo && videoPath === null && !hasVideoFile;

  const readingsStayManual =
    before.entry === 'live' && after.entry === 'manual' && context.hasReadings;
  const noReturnReason: ChronicleConversionNoReturn | null = attachesVideo
    ? 'videoAttached'
    : readingsStayManual ? 'readingsStayManual' : null;

  return {
    from,
    to: targetTypeId,
    allowed,
    blockers,
    effects,
    dropsAutomaticStart:
      before.timeBasis !== after.timeBasis || (before.entry === 'manual' && after.entry === 'live'),
    reversible: noReturnReason === null,
    noReturnReason,
    needsVideoFile,
    patch:
      allowed && !needsVideoFile
        ? {
            ...(before.timeBasis !== after.timeBasis
              ? { mode: CHRONICLE_TIME_BASIS_MODES[after.timeBasis] }
              : {}),
            ...(videoPath !== null ? { videoPath } : {}),
            meta: metaPatch,
          }
        : null,
  };
}
