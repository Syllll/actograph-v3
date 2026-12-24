/**
 * Valeurs de départ des nouveaux éléments d'une chronique : fonctions pures,
 * sans logique de rendu. Celles de la chronique elle-même dépendent de son
 * type (voir `chronicle-types/`).
 */
import { buildChronicleCreation } from '../chronicle-types/creation';
import type { ChronicleTypeId } from '../chronicle-types/registry';
import { ProtocolItemActionEnum } from '../enums';
import type { IGraphPreferences } from '../types/protocol.types';
import { collectProtocolColors, nextDistinctPaletteColor } from './graph-palettes';
import { normalizeProtocolItemAction } from './graph-preferences';
import { isStateEndObservable, normalizeNewCategoryDefaults } from './observation-graph-meta';

/**
 * Modèles d'une chronique en saisie manuelle.
 * @deprecated Utiliser `ChronicleTypeId`.
 */
export type ChronicleTemplate = 'classic' | 'parcours';

const TEMPLATE_TYPES: Readonly<Record<ChronicleTemplate, ChronicleTypeId>> = {
  classic: 'manual',
  parcours: 'parcours',
};

/**
 * `meta` d'une nouvelle chronique en saisie manuelle.
 * @deprecated Utiliser `buildChronicleCreation`, qui donne aussi `mode`.
 */
export function buildManualChronicleMeta(template: ChronicleTemplate = 'classic'): Record<string, unknown> {
  return buildChronicleCreation(TEMPLATE_TYPES[template]).meta;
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
