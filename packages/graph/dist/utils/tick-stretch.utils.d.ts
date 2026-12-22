/** Longueur d'une graduation de part et d'autre de l'axe (px écran à étirement 1). */
export declare const AXIS_TICK_LENGTH = 5;
/** Graduation d'une frise sur l'axe Y, plus discrète. */
export declare const AXIS_FRIEZE_TICK_LENGTH = 3;
/** Écart entre l'axe et l'ancre d'un libellé de graduation (px écran à étirement 1). */
export declare const AXIS_LABEL_OFFSET = 8;
/** Longueur monde d'une graduation, compensée par l'étirement de l'axe opposé. */
export declare function worldTickLengthForStretch(baseLength: number, stretch: number): number;
/**
 * Écart monde entre l'axe et l'ancre d'un libellé : compensé par l'étirement
 * comme les graduations, pour que l'écart vu à l'écran entre la graduation et
 * son libellé reste le même quand l'utilisatrice étire l'axe.
 */
export declare function worldLabelOffsetForStretch(stretch: number): number;
//# sourceMappingURL=tick-stretch.utils.d.ts.map