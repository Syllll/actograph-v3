/** Habillage discret du logo selon la période de l'année. */
export type SeasonalDecoration = 'new-year' | 'easter' | 'halloween' | 'christmas';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dimanche de Pâques du calendrier grégorien (algorithme de Meeus), à minuit UTC. */
export function easterSundayUtc(year: number): number {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

/**
 * Habillage du jour, ou `null` le reste de l'année. Ne dépend que de la date
 * locale de l'appareil : rien n'est demandé au réseau.
 */
export function seasonalDecoration(date: Date): SeasonalDecoration | null {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();

  if (month === 12) return day === 31 ? 'new-year' : day >= 10 ? 'christmas' : null;
  if (month === 1) return day <= 5 ? 'new-year' : null;
  if (month === 10) return day >= 25 ? 'halloween' : null;

  // De la semaine qui précède au lundi de Pâques.
  const offset = (Date.UTC(year, month - 1, day) - easterSundayUtc(year)) / DAY_MS;
  return offset >= -7 && offset <= 1 ? 'easter' : null;
}
