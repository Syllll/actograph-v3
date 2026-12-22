import type { TilingSprite } from 'pixi.js';
import type { BackgroundPatternEnum } from '@actograph/core';
export interface PatternDescriptor {
    pattern: BackgroundPatternEnum;
    color: string;
}
export declare function registerPatternDescriptor(sprite: TilingSprite, descriptor: PatternDescriptor): void;
export declare function getPatternDescriptor(sprite: TilingSprite): PatternDescriptor | undefined;
//# sourceMappingURL=pattern-descriptor.d.ts.map