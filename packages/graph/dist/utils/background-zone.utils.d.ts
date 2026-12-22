import type { ProtocolItem } from './protocol.utils';
import type { GraphContext } from '../engine/GraphContext';
/** Lectures du contexte nécessaires au calcul d'une cible verticale. */
export type SupportZoneContext = Pick<GraphContext, 'readingsPerCategory' | 'graphRenderOptions' | 'getYPos' | 'getFriezeInfo' | 'getCategoryById' | 'getEffectiveDisplayMode'>;
export interface BackgroundZone {
    topY: number;
    height: number;
}
/** Cible d'un arrière-plan : tout le graphe, un groupe ou une catégorie. */
export type BackgroundTargetKind = 'all' | 'group' | 'category';
/**
 * `supportCategoryId` et `supportGroupName` sont exclusifs à l'écriture (le
 * dernier réglé gagne). Si les deux sont présents (donnée ancienne ou
 * importée), la catégorie, plus précise, l'emporte.
 */
export declare function getBackgroundTargetKind(category: ProtocolItem): BackgroundTargetKind;
/**
 * Ordre de dessin des arrière-plans, du plus large au plus étroit : tout le
 * graphe, puis les groupes, puis les catégories ; ordre du protocole à
 * égalité (tri stable).
 */
export declare function sortBackgroundsForDrawing<T extends {
    category: ProtocolItem;
}>(entries: readonly T[]): T[];
/**
 * Bande verticale d'un arrière-plan ou d'un trait vertical (même cible).
 * - sans cible : tout le graphe (toutes les autres catégories)
 * - cible groupe (`supportGroupName`) : l'étendue des catégories du groupe ;
 *   groupe disparu ou sans catégorie dessinée : tout le graphe
 * - cible catégorie : uniquement la bande Y de cette catégorie
 * - catégorie cible introuvable / sans ligne (arrière-plan, trait vertical) /
 *   sans ticks : hauteur 0
 *   (jamais de repli silencieux sur tout le graphe)
 */
export declare function getBackgroundZoneForCategory(ctx: SupportZoneContext, category: ProtocolItem, fullZoneTopY: number, fullZoneBottomY: number): BackgroundZone;
//# sourceMappingURL=background-zone.utils.d.ts.map