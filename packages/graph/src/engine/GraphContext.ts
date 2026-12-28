import type {
  IGraphPreferences,
  IObservation,
  IPeriod,
  IProtocol,
  IReading,
} from '@actograph/core';
import { DisplayModeEnum } from '@actograph/core';
import type { PatternTextureStore } from '../gpu/PatternTextureStore';
import type { IGraphRenderOptions } from '../types/graph-render-options';
import type { ProtocolItem } from '../utils/protocol.utils';
import type { VisibleXBounds } from '../utils/visible-x-bounds.utils';

export interface GraphAxisBounds {
  bottomLeft: { x: number; y: number };
  topRight: { x: number; y: number };
}

export interface GraphFriezeInfo {
  startY: number;
  endY: number;
  height: number;
  centerY: number;
}

export interface CategoryReadingsEntry {
  readonly category: ProtocolItem;
  readonly readings: readonly IReading[];
}

/**
 * Shared read-only context passed to layers during prepare().
 */
export interface GraphContext {
  readonly observation: IObservation | null;
  readonly protocol: IProtocol | null;
  readonly patternStore: PatternTextureStore;
  readonly graphRenderOptions: IGraphRenderOptions;
  /** `hostScale` : hauteur réduite par un hôte, comprise dans `y`. Les épaisseurs et les motifs ne la suivent pas. */
  readonly axisStretch: { x: number; y: number; hostScale?: number };
  readonly pausePeriods: readonly IPeriod[];
  /** Temps entre deux séances (d'une Fin au Début suivant). */
  readonly sessionGaps: readonly IPeriod[];
  readonly readingsPerCategory: ReadonlyArray<CategoryReadingsEntry>;
  readonly getYPos: (categoryId: string, observableName: string) => number;
  readonly getDateTimePos: (date: Date | string) => number;
  readonly getAxisBounds: () => GraphAxisBounds | null;
  /**
   * Abscisses monde de la plage de temps visible quand elle est active
   * (axe Y → borne de fin de l'axe X), `null` sans plage : les couches
   * bornent alors leur géométrie, sinon elles dessinent comme avant.
   */
  readonly getVisibleXBounds: () => VisibleXBounds | null;
  readonly getFriezeInfo: (categoryId: string) => GraphFriezeInfo | null;
  /** Haut du bandeau de titre d'un groupe, `null` si son titre n'est pas affiché. */
  readonly getGroupTitleTop: (groupName: string) => number | null;
  readonly getObservablePreferences: (
    category: ProtocolItem,
    observableName: string,
  ) => IGraphPreferences | null;
  readonly getCategoryById: (categoryId: string) => ProtocolItem | null;
  readonly getEffectiveDisplayMode: (category: ProtocolItem) => DisplayModeEnum;
}
