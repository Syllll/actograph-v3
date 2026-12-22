/** Longueur d'une graduation de part et d'autre de l'axe (px écran à étirement 1). */
export const AXIS_TICK_LENGTH = 5;
/** Graduation d'une frise sur l'axe Y, plus discrète. */
export const AXIS_FRIEZE_TICK_LENGTH = 3;
/** Écart entre l'axe et l'ancre d'un libellé de graduation (px écran à étirement 1). */
export const AXIS_LABEL_OFFSET = 8;
/** Longueur monde d'une graduation, compensée par l'étirement de l'axe opposé. */
export function worldTickLengthForStretch(baseLength, stretch) {
    const safeStretch = Number.isFinite(stretch) && stretch > 0 ? stretch : 1;
    return baseLength / safeStretch;
}
/**
 * Écart monde entre l'axe et l'ancre d'un libellé : compensé par l'étirement
 * comme les graduations, pour que l'écart vu à l'écran entre la graduation et
 * son libellé reste le même quand l'utilisatrice étire l'axe.
 */
export function worldLabelOffsetForStretch(stretch) {
    return worldTickLengthForStretch(AXIS_LABEL_OFFSET, stretch);
}
//# sourceMappingURL=tick-stretch.utils.js.map