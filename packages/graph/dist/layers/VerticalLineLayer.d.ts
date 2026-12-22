import { Application, Container } from 'pixi.js';
import type { GraphContext } from '../engine/GraphContext';
import type { LayerPrepareOptions } from '../engine/types';
import type { PatternTextureStore } from '../gpu/PatternTextureStore';
import { BaseLayer } from './Layer';
/**
 * Traits verticaux des catégories ponctuelles en mode « Trait vertical ».
 * Placée au-dessus des arrière-plans et sous les frises et les séries.
 * Sans catégorie dans ce mode, la couche reste vide.
 */
export declare class VerticalLineLayer extends BaseLayer {
    readonly container: Container;
    private readonly doubleBuffer;
    private readonly graphicsStore;
    constructor(app: Application, patternStore: PatternTextureStore);
    prepare(ctx: GraphContext, options?: LayerPrepareOptions): void;
    commit(): void;
    clearCategory(categoryId: string): void;
    pruneStaleCategories(activeCategoryIds: Set<string>): void;
    clearAll(): void;
    private drawCategoryLines;
}
//# sourceMappingURL=VerticalLineLayer.d.ts.map