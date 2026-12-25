/**
 * Jour d'une date, dans la langue de l'interface : « Aujourd'hui », « Hier »,
 * sinon `JJ/MM/AAAA`. Le jour est celui de l'appareil, pas celui de l'instant
 * UTC envoyé par l'API.
 */
import { date as qDate } from 'quasar';
import { useI18n } from 'vue-i18n';

export const useRelativeDay = () => {
  const { t } = useI18n();

  /** `inSentence` : minuscule, pour suivre un autre mot (« modifié aujourd'hui »). */
  return (value: Date | string | null | undefined, { inSentence = false } = {}): string => {
    if (!value) return '';
    const day = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(day.getTime())) return '';
    const daysAgo = qDate.getDateDiff(new Date(), day, 'days');
    if (daysAgo !== 0 && daysAgo !== 1) return qDate.formatDate(day, 'DD/MM/YYYY');
    const text = t(daysAgo === 0 ? 'common.today' : 'common.yesterday');
    return inSentence ? text : text.charAt(0).toUpperCase() + text.slice(1);
  };
};
