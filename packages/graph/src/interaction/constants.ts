/** Réglages des outils du graphe : gestes, portées et retour visuel. */

// --- Prise en main ------------------------------------------------------------

/**
 * Appui maintenu au doigt et au stylet. Plus court, la sélection n'a pas le
 * temps d'être vue avant le déplacement.
 */
export const GRAB_HOLD_MS = 1000;
/** Tremblement toléré pendant l'appui maintenu. */
export const GRAB_HOLD_TOLERANCE_PX = 12;
export const GRAB_MOUSE_THRESHOLD_PX = 4;
/** Demi-largeur réservée à une cible : deux cibles plus proches sont désactivées toutes les deux. */
export const GRAB_RADIUS_TOUCH_PX = 22;
export const GRAB_RADIUS_MOUSE_PX = 4.5;
/**
 * Autour du point de prise, la cible revient à sa position de départ : ni le
 * tremblement d'un doigt qui se relève, ni un retour au départ n'écrivent rien.
 */
export const GRAB_STILL_TOUCH_PX = 4;
export const GRAB_STILL_MOUSE_PX = 1;

// --- Retour visuel de l'appui -------------------------------------------------

export const TOOL_ACCENT_COLOR = '#1F6FEB';
/** Bord extérieur de l'anneau : à 52 px du centre, il dépasse du doigt. */
export const HOLD_RING_OUTER_RADIUS_PX = 52;
/** Double impulsion courte : la cible est prise. */
export const GRAB_VIBRATION_MS = [15, 40, 15];
export const GRAB_BOUNCE_MS = 180;

// --- Ajuster ------------------------------------------------------------------

/** Au-delà, un segment pris part à l'horizontale ou à la verticale, pour tout le geste. */
export const GRAB_DIRECTION_PX = 8;
/** Largeur libre minimale du corps d'un segment pour qu'il se saisisse. */
export const GRAB_SEGMENT_MIN_TOUCH_PX = 20;
export const GRAB_SEGMENT_MIN_MOUSE_PX = 8;
/** « Agrandir ici » : la période affichée est divisée par ce facteur autour du point touché. */
export const DENSE_ZOOM_FACTOR = 4;
/** Place laissée sous la bulle de temps : la poignée à la souris, l'anneau au doigt. */
export const BUBBLE_CLEARANCE_MOUSE_PX = 26;
export const BUBBLE_CLEARANCE_TOUCH_PX = HOLD_RING_OUTER_RADIUS_PX + 10;

// --- Annoter ------------------------------------------------------------------

/** Portée de la bulle, de la pointe et des bords d'une annotation dans l'outil Annoter. */
export const ANNOTATION_HIT_RADIUS_MOUSE_PX = 10;
export const ANNOTATION_HIT_RADIUS_TOUCH_PX = 22;
/** Portée d'une pastille d'infobulle hors de l'outil Annoter : sans gêner les cibles voisines. */
export const TOOLTIP_HIT_RADIUS_MOUSE_PX = 8;
export const TOOLTIP_HIT_RADIUS_TOUCH_PX = 14;
/** Largeur minimale d'une zone. */
export const ZONE_MIN_WIDTH_PX = 6;
/** Part d'une zone déplacée qui reste dans le tracé visible, pour pouvoir la reprendre. */
export const ZONE_MIN_VISIBLE_PX = 40;
