/**
 * Distinction entre un clic simple et un geste de navigation (pan, pinch) sur
 * le canvas du graphe. Pur et sans DOM : PixiApp lui passe les champs utiles
 * des PointerEvent.
 */
/** Déplacement maximal (px écran) entre l'appui et le relâchement d'un clic. */
export declare const PLOT_CLICK_MAX_MOVE_PX = 4;
export interface PlotClickPointer {
    pointerId: number;
    pointerType: string;
    clientX: number;
    clientY: number;
    /** Bouton de la souris (0 = principal) ; ignoré hors souris. */
    button?: number;
    /** Faux pour un second doigt : le geste devient un pinch. */
    isPrimary?: boolean;
}
export declare class PlotClickTracker {
    private candidate;
    /** Appui : un clic candidat, sauf bouton secondaire ou second pointeur. */
    down(pointer: PlotClickPointer): void;
    /** Mouvement : au-delà du seuil, le geste est un glissement (pan). */
    move(pointer: PlotClickPointer): void;
    /** Pinch, sortie du canvas, pointercancel : plus de clic possible. */
    cancel(): void;
    /** Relâchement : position du clic, ou `null` si le geste n'en était pas un. */
    up(pointer: PlotClickPointer): {
        clientX: number;
        clientY: number;
    } | null;
    get pending(): boolean;
}
//# sourceMappingURL=plot-click.utils.d.ts.map