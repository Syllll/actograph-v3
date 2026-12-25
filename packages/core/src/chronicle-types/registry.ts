/**
 * Registre des types de chronique.
 *
 * Deux notions distinctes :
 * - le **type** dit ce qu'est la chronique (base de temps, saisie, vidéo) ;
 * - l'**interface** dit comment on la travaille (Atelier ou interface complète).
 *
 * Chaque type est entièrement décrit ici. Le reste du code interroge les
 * fonctions de ce dossier et ne compare jamais un identifiant de type : ouvrir
 * l'Atelier à un autre type revient à ajouter `'atelier'` à ses `interfaces`.
 */
import { DisplayModeEnum, ObservationModeEnum, TimeDisplayFormatEnum } from '../enums';

/** Types de chronique, dans l'ordre du registre. */
export const CHRONICLE_TYPE_IDS = ['direct', 'chronometer', 'video', 'manual', 'parcours'] as const;
export type ChronicleTypeId = (typeof CHRONICLE_TYPE_IDS)[number];

/** Interfaces de travail : l'Atelier, ou l'interface complète. */
export const CHRONICLE_INTERFACE_IDS = ['atelier', 'full'] as const;
export type ChronicleInterfaceId = (typeof CHRONICLE_INTERFACE_IDS)[number];

/** Clé de `observation.meta` qui porte le type déclaré. */
export const CHRONICLE_TYPE_META_KEY = 'chronicleType' as const;

/**
 * Ancienne clé de `observation.meta` : interface choisie (jusqu'à la 3.3.0), ou
 * type Parcours des versions 3.1.12 et 3.1.13. Plus jamais écrite, sauf pour la retirer.
 */
export const CHRONICLE_INTERFACE_META_KEY = 'interface' as const;

/** Base de temps, mêmes valeurs que `observation.mode` : dates ou durées. */
export type ChronicleTimeBasis = `${ObservationModeEnum}`;

/** Saisie des relevés : enregistrés en direct, ou écrits à la main. */
export type ChronicleEntry = 'live' | 'manual';

/** Place de la vidéo dans un type : exigée, exclue, ou indifférente. */
export type ChronicleVideoRule = 'required' | 'forbidden' | 'any';

/**
 * Ajustement des relevés sur le graphe : `guarded` protège une observation
 * enregistrée (avertissement, copie d'origine), `free` laisse modifier
 * directement des relevés déjà écrits à la main.
 */
export type ChronicleGraphEditing = 'guarded' | 'free';

export interface ChronicleTypeDefinition {
  readonly id: ChronicleTypeId;
  /** Base de temps exigée ; `'any'` : dates ou durées, au choix. */
  readonly timeBasis: ChronicleTimeBasis | 'any';
  readonly entry: ChronicleEntry;
  readonly video: ChronicleVideoRule;
  /** Interfaces proposées, au moins une ; la première est celle par défaut. */
  readonly interfaces: readonly [ChronicleInterfaceId, ...ChronicleInterfaceId[]];
  readonly graphEditing: ChronicleGraphEditing;
  /** Vrai si les faits seuls ne suffisent pas à reconnaître le type : il doit être déclaré. */
  readonly mustBeDeclared: boolean;
  /** Valeurs de départ d'une nouvelle chronique. */
  readonly creation: {
    /** Base de temps proposée ; seul un type `'any'` accepte un autre choix. */
    readonly timeBasis: ChronicleTimeBasis;
    /** Options générales de `meta`, toutes modifiables ensuite (objet neuf à chaque appel). */
    readonly meta: () => Record<string, unknown>;
  };
  /** Options de `meta` posées en convertissant vers ce type, seulement si elles sont absentes. */
  readonly conversionMeta: () => Record<string, unknown>;
}

export type ChronicleTypeRegistry = Readonly<Record<ChronicleTypeId, ChronicleTypeDefinition>>;

const noMeta = (): Record<string, unknown> => ({});

/** Une nouvelle ligne d'un Parcours est une frise dont la fin est explicite. */
const parcoursCategoryDefaults = (): Record<string, unknown> => ({
  newCategoryDefaults: { explicitEnd: true, displayMode: DisplayModeEnum.Frieze },
});

export const CHRONICLE_TYPES: ChronicleTypeRegistry = {
  direct: {
    id: 'direct',
    timeBasis: 'calendar',
    entry: 'live',
    video: 'forbidden',
    interfaces: ['full'],
    graphEditing: 'guarded',
    mustBeDeclared: false,
    creation: { timeBasis: 'calendar', meta: noMeta },
    conversionMeta: noMeta,
  },
  chronometer: {
    id: 'chronometer',
    timeBasis: 'chronometer',
    entry: 'live',
    video: 'forbidden',
    interfaces: ['full'],
    graphEditing: 'guarded',
    mustBeDeclared: false,
    creation: { timeBasis: 'chronometer', meta: noMeta },
    conversionMeta: noMeta,
  },
  video: {
    id: 'video',
    timeBasis: 'chronometer',
    entry: 'live',
    video: 'required',
    interfaces: ['full'],
    graphEditing: 'guarded',
    mustBeDeclared: false,
    creation: { timeBasis: 'chronometer', meta: noMeta },
    conversionMeta: noMeta,
  },
  manual: {
    id: 'manual',
    timeBasis: 'any',
    entry: 'manual',
    video: 'any',
    interfaces: ['full'],
    graphEditing: 'free',
    mustBeDeclared: false,
    // `endRequired` est écrit explicitement : la clé absente laisse les
    // chroniques plus anciennes telles quelles.
    creation: { timeBasis: 'calendar', meta: () => ({ endRequired: true }) },
    conversionMeta: noMeta,
  },
  parcours: {
    id: 'parcours',
    timeBasis: 'calendar',
    entry: 'manual',
    video: 'forbidden',
    interfaces: ['atelier', 'full'],
    graphEditing: 'free',
    mustBeDeclared: true,
    creation: {
      timeBasis: 'calendar',
      meta: () => ({
        endRequired: true,
        timeDisplayFormat: TimeDisplayFormatEnum.DateOnly,
        graphFriezeLabels: 'auto',
        graphFriezeHeight: 26,
        readingsView: 'ranges',
        ...parcoursCategoryDefaults(),
      }),
    },
    conversionMeta: parcoursCategoryDefaults,
  },
};

export function isChronicleTypeId(value: unknown): value is ChronicleTypeId {
  return (CHRONICLE_TYPE_IDS as readonly unknown[]).includes(value);
}

export function getChronicleTypeDefinition(
  id: ChronicleTypeId,
  registry: ChronicleTypeRegistry = CHRONICLE_TYPES,
): ChronicleTypeDefinition {
  return registry[id];
}
