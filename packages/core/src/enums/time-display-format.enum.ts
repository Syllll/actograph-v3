/**
 * Formats d'affichage du temps sur le graphe (axe X et label de survol).
 *
 * `Auto` : la granularité affichée s'adapte à la durée visible, de la
 * milliseconde aux millénaires (voir time-axis-scale.utils dans
 * @actograph/graph).
 * Les autres valeurs forcent une granularité fixe, choisie par l'utilisateur.
 */
export enum TimeDisplayFormatEnum {
  Auto = 'auto',
  /** JJ.MM.AAAA hh:mn:sec:ms */
  Full = 'full',
  /** JJ.MM.AAAA */
  DateOnly = 'dateOnly',
  /** hh:mn */
  HourMinute = 'hourMinute',
  /** hh:mn:sec */
  HourMinuteSecond = 'hourMinuteSecond',
  /** mn:sec */
  MinuteSecond = 'minuteSecond',
  /** sec (secondes seules, sans ms) */
  Second = 'second',
  /** mn:sec:ms */
  MinuteSecondMs = 'minuteSecondMs',
}
