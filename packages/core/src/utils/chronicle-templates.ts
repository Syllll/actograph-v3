/**
 * Valeurs de départ d'une chronique et de ses nouveaux éléments : fonctions
 * pures, sans logique de rendu.
 *
 * Un modèle ne sert qu'à la création : il écrit des options générales dans
 * `observation.meta`, toutes modifiables ensuite. Son nom n'est pas enregistré.
 */
import { DisplayModeEnum, ProtocolItemActionEnum, TimeDisplayFormatEnum } from '../enums';
import type { IGraphPreferences } from '../types/protocol.types';
import { collectProtocolColors, nextDistinctPaletteColor } from './graph-palettes';
import { normalizeProtocolItemAction } from './graph-preferences';
import { isStateEndObservable, normalizeNewCategoryDefaults } from './observation-graph-meta';
import { CHRONICLE_INTERFACE_META_KEY } from './chronicle-interface';

/** Modèles proposés à la création d'une chronique en saisie manuelle. */
export type ChronicleTemplate = 'classic' | 'parcours';

/**
 * `meta` d'une nouvelle chronique en saisie manuelle. `endRequired` y est
 * écrit explicitement : la clé absente laisse les chroniques existantes
 * telles quelles. « Parcours » convient à un récit sur plusieurs années ; il
 * ouvre aussi la chronique dans l'Atelier (`meta.interface`), ce qui ne change
 * que l'écran d'arrivée.
 */
export function buildManualChronicleMeta(template: ChronicleTemplate = 'classic'): Record<string, unknown> {
  const manual = { entryMode: 'manual', endRequired: true };
  if (template !== 'parcours') return manual;
  return {
    ...manual,
    timeDisplayFormat: TimeDisplayFormatEnum.DateOnly,
    graphFriezeLabels: 'auto',
    graphFriezeHeight: 26,
    readingsView: 'ranges',
    newCategoryDefaults: { explicitEnd: true, displayMode: DisplayModeEnum.Frieze },
    [CHRONICLE_INTERFACE_META_KEY]: 'parcours',
  };
}

/**
 * Valeurs à poser sur une nouvelle catégorie : celles de
 * `meta.newCategoryDefaults` pour une catégorie continue, rien sinon. Une
 * valeur déjà fournie n'est jamais remplacée.
 */
export function getNewCategoryDefaults(
  observationMeta: unknown,
  category: {
    action?: string | null;
    meta?: Record<string, unknown> | null;
    graphPreferences?: IGraphPreferences | null;
  },
): { meta?: Record<string, unknown>; graphPreferences?: IGraphPreferences } {
  const { explicitEnd, displayMode } = normalizeNewCategoryDefaults(observationMeta);
  const continuous = normalizeProtocolItemAction(category.action ?? ProtocolItemActionEnum.Continuous) ===
    ProtocolItemActionEnum.Continuous;
  const meta = { ...(continuous && explicitEnd ? { explicitEnd } : {}), ...(category.meta ?? {}) };
  const graphPreferences = {
    ...(continuous && displayMode ? { displayMode } : {}),
    ...(category.graphPreferences ?? {}),
  };
  return {
    ...(Object.keys(meta).length > 0 ? { meta } : {}),
    ...(Object.keys(graphPreferences).length > 0 ? { graphPreferences } : {}),
  };
}

/**
 * Couleur à poser sur une nouvelle catégorie ou un nouvel observable : une
 * couleur de la palette par défaut que le protocole n'utilise pas encore.
 * `null` si l'élément a déjà une couleur ou s'il s'agit d'un observable de
 * fin, jamais dessiné. Aucune couleur existante n'est modifiée.
 */
export function getNewItemColor(
  protocolItems: Parameters<typeof collectProtocolColors>[0],
  item?: {
    meta?: Record<string, unknown> | null;
    graphPreferences?: { color?: string | null } | null;
  } | null,
): string | null {
  if (item && isStateEndObservable(item)) return null;
  const color = item?.graphPreferences?.color;
  if (typeof color === 'string' && color.trim()) return null;
  return nextDistinctPaletteColor(collectProtocolColors(protocolItems));
}
