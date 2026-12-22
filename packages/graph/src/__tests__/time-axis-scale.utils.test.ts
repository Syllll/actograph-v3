import {
  chooseTimeAxisStep,
  clearTimeAxisCaches,
  formatCalendarAxisLabel,
  formatElapsedAxisLabel,
  formatWallDateRange,
  planTimeAxis,
  requiredTickGapPx,
  timeAxisLadder,
  TIME_AXIS_MAX_TICKS,
  TIME_AXIS_MIN_TICK_GAP_PX,
  type TimeAxisPlanInput,
  type TimeAxisStep,
} from '../utils/time-axis-scale.utils';
import * as calendarTicks from '../utils/calendar-ticks.utils';
import { formatDateYear } from '../utils/calendar-ticks.utils';

/** Largeur simulée : 7,2 px par caractère (chiffres de même chasse). */
const measureText = (text: string) => text.length * 7.2;
const ms = (iso: string) => Date.parse(iso);

/** Axe de 650 px, libellés de 12 px inclinés à 45°, fuseau Europe/Paris. */
function plan(start: string, end: string, extra: Partial<TimeAxisPlanInput> = {}) {
  const result = planTimeAxis({
    mode: 'calendar',
    startMs: ms(start),
    endMs: ms(end),
    axisLengthPx: 650,
    timeZone: 'Europe/Paris',
    labelAngleDeg: 45,
    fontSize: 12,
    measureText,
    ...extra,
  });
  if (!result) throw new Error('plan attendu');
  return {
    step: `${result.step.count} ${result.step.unit}`,
    labels: result.ticks.map((tick) => tick.label),
    times: result.ticks.map((tick) => new Date(tick.timeMs).toISOString()),
    priorities: result.ticks.map((tick) => tick.priority),
    context: result.contextLabel,
    ticks: result.ticks,
  };
}

const T0 = Date.UTC(1989, 1, 9);
function elapsedPlan(durationMs: number, extra: Partial<TimeAxisPlanInput> = {}) {
  const result = planTimeAxis({
    mode: 'chronometer',
    startMs: T0,
    endMs: T0 + durationMs,
    t0Ms: T0,
    axisLengthPx: 650,
    labelAngleDeg: 45,
    fontSize: 12,
    measureText,
    ...extra,
  });
  if (!result) throw new Error('plan attendu');
  return { step: `${result.step.count} ${result.step.unit}`, labels: result.ticks.map((tick) => tick.label) };
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

beforeEach(() => clearTimeAxisCaches());

describe('échelle adaptative : mode calendrier, de la seconde aux millénaires', () => {
  it('30 secondes : pas de 5 s, heure avec secondes, date en mention', () => {
    const p = plan('2024-03-12T14:05:10Z', '2024-03-12T14:05:40Z');
    expect(p.step).toBe('5 second');
    expect(p.labels).toEqual(['15:05:10', '15:05:15', '15:05:20', '15:05:25', '15:05:30', '15:05:35', '15:05:40']);
    expect(p.context).toBe('12/03/2024');
  });

  it('10 minutes : une graduation par minute', () => {
    const p = plan('2024-03-12T14:05:00Z', '2024-03-12T14:15:00Z');
    expect(p.step).toBe('1 minute');
    expect(p.labels).toHaveLength(11);
    expect(p.labels[0]).toBe('15:05');
    expect(p.labels[10]).toBe('15:15');
  });

  it('3 heures : demi-heures rondes à l’heure locale', () => {
    const p = plan('2024-03-12T06:00:00Z', '2024-03-12T09:00:00Z');
    expect(p.step).toBe('30 minute');
    expect(p.labels).toEqual(['07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00']);
    expect(p.context).toBe('12/03/2024');
  });

  it('2 jours : toutes les 6 h, minuit porte le jour, la mention donne l’intervalle de dates', () => {
    const p = plan('2024-03-12T08:00:00Z', '2024-03-14T08:00:00Z');
    expect(p.step).toBe('6 hour');
    expect(p.labels).toEqual(['12:00', '18:00', '13/03', '06:00', '12:00', '18:00', '14/03', '06:00']);
    expect(p.times[2]).toBe('2024-03-12T23:00:00.000Z');
    expect(p.context).toBe('12 – 14/03/2024');
    // Quand les libellés doivent être éclaircis : minuit d'abord, puis midi, puis 6 h et 18 h.
    const [noon, evening, midnight] = p.priorities;
    expect(midnight).toBeGreaterThan(noon!);
    expect(noon).toBeGreaterThan(evening!);
    expect(p.priorities[1]).toBe(p.priorities[3]);
  });

  it('3 semaines : jours calés sur le 1er du mois, dates sans heures, sans mention', () => {
    const p = plan('2024-03-04T08:00:00Z', '2024-03-25T08:00:00Z');
    expect(p.step).toBe('5 day');
    expect(p.labels).toEqual(['06/03/2024', '11/03/2024', '16/03/2024', '21/03/2024']);
    expect(p.times[0]).toBe('2024-03-05T23:00:00.000Z');
    expect(p.context).toBeNull();
  });

  it('8 mois : un libellé par mois, au 1er à minuit local malgré le changement d’heure', () => {
    const p = plan('2024-01-15T00:00:00Z', '2024-09-15T00:00:00Z');
    expect(p.step).toBe('1 month');
    expect(p.labels).toEqual(['02/2024', '03/2024', '04/2024', '05/2024', '06/2024', '07/2024', '08/2024', '09/2024']);
    expect(p.times[1]).toBe('2024-02-29T23:00:00.000Z');
    expect(p.times[2]).toBe('2024-03-31T22:00:00.000Z');
  });

  it('12 ans : années paires', () => {
    const p = plan('2012-03-10T00:00:00Z', '2024-03-10T00:00:00Z');
    expect(p.step).toBe('2 year');
    expect(p.labels).toEqual(['2014', '2016', '2018', '2020', '2022', '2024']);
  });

  it('150 ans : tous les 20 ans, au 1er janvier local (heure solaire avant 1911)', () => {
    const p = plan('1875-01-01T00:00:00Z', '2025-01-01T00:00:00Z');
    expect(p.step).toBe('20 year');
    expect(p.labels).toEqual(['1880', '1900', '1920', '1940', '1960', '1980', '2000', '2020']);
    expect(p.times[0]).toBe('1879-12-31T23:50:39.000Z');
    expect(p.times[7]).toBe('2019-12-31T23:00:00.000Z');
  });

  it('4 siècles et 2 000 ans : demi-siècles puis doubles siècles', () => {
    expect(plan('1650-01-01T00:00:00Z', '2024-06-01T00:00:00Z').labels)
      .toEqual(['1700', '1750', '1800', '1850', '1900', '1950', '2000']);
    const p = plan('0025-01-01T00:00:00Z', '2025-01-01T00:00:00Z');
    expect(p.step).toBe('200 year');
    expect(p.labels).toEqual(['200', '400', '600', '800', '1000', '1200', '1400', '1600', '1800', '2000']);
  });

  it('avant notre ère et au-delà : années astronomiques, pas sans borne haute', () => {
    const p = plan('-018000-01-01T00:00:00Z', '2025-01-01T00:00:00Z');
    expect(p.step).toBe('2000 year');
    expect(p.labels).toEqual(['-16000', '-14000', '-12000', '-10000', '-8000', '-6000', '-4000', '-2000', '0', '2000']);
  });

  it('5 millisecondes : une graduation par milliseconde', () => {
    const p = plan('2024-03-12T14:05:10.000Z', '2024-03-12T14:05:10.005Z', { axisLengthPx: 900 });
    expect(p.step).toBe('1 millisecond');
    expect(p.labels[1]).toBe('15:05:10.001');
    expect(p.labels).toHaveLength(6);
  });
});

describe('échelle adaptative : heure locale, changements d’heure, fuseaux anciens', () => {
  it('passage à l’heure d’été : l’heure sautée n’a pas de graduation', () => {
    const p = plan('2024-03-30T21:00:00Z', '2024-03-31T05:00:00Z', { axisLengthPx: 700 });
    expect(p.step).toBe('1 hour');
    expect(p.labels).toEqual(['22:00', '23:00', '31/03', '01:00', '03:00', '04:00', '05:00', '06:00', '07:00']);
    // 01:00 (UTC+1) puis 03:00 (UTC+2) : une heure réelle plus tard.
    expect(p.times[3]).toBe('2024-03-31T00:00:00.000Z');
    expect(p.times[4]).toBe('2024-03-31T01:00:00.000Z');
  });

  it('retour à l’heure d’hiver : l’heure répétée a deux graduations', () => {
    const p = plan('2024-10-26T20:00:00Z', '2024-10-27T08:00:00Z', { axisLengthPx: 700 });
    expect(p.step).toBe('1 hour');
    expect(p.labels).toEqual(['22:00', '23:00', '27/10', '01:00', '02:00', '02:00', '03:00', '04:00', '05:00',
      '06:00', '07:00', '08:00', '09:00']);
    expect(p.times[4]).toBe('2024-10-27T00:00:00.000Z');
    expect(p.times[5]).toBe('2024-10-27T01:00:00.000Z');
  });

  it('fuseau à décalage solaire (Paris 1850, +00:09:21) : minutes rondes à l’heure locale', () => {
    const p = plan('1850-06-15T06:00:00Z', '1850-06-15T09:00:00Z');
    expect(p.step).toBe('30 minute');
    expect(p.labels[0]).toBe('06:30');
    expect(p.times[0]).toBe('1850-06-15T06:20:39.000Z');
    expect(p.context).toBe('15/06/1850');
  });

  it('fuseau à la demi-heure (Calcutta) : heures rondes locales, pas UTC', () => {
    const p = plan('2024-03-12T06:00:00Z', '2024-03-12T12:00:00Z', { timeZone: 'Asia/Kolkata' });
    expect(p.step).toBe('1 hour');
    expect(p.labels[0]).toBe('12:00');
    expect(p.times[0]).toBe('2024-03-12T06:30:00.000Z');
  });

  it('sans fuseau : heure locale de l’appareil, mêmes instants que son fuseau nommé', () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const local = plan('2024-03-12T06:00:00Z', '2024-03-14T09:00:00Z', { timeZone: undefined });
    const named = plan('2024-03-12T06:00:00Z', '2024-03-14T09:00:00Z', { timeZone: zone });
    expect(local.times).toEqual(named.times);
    expect(local.labels).toEqual(named.labels);
  });
});

describe('échelle adaptative : stabilité', () => {
  const start = ms('2026-03-26T08:00:00Z');

  it('une fenêtre de même durée garde son pas et sa forme de libellé en glissant', () => {
    for (const span of [90 * SECOND, HOUR, 6.5 * DAY, 7 * DAY, 14 * DAY, 98 * DAY, 426 * DAY, 30 * 365 * DAY]) {
      const steps = new Set<string>();
      const shapes = new Set<string>();
      for (let shift = 0; shift < 60; shift += 1) {
        const from = start + shift * 5 * HOUR + shift * 7 * SECOND;
        const p = planTimeAxis({ mode: 'calendar', startMs: from, endMs: from + span, axisLengthPx: 650,
          timeZone: 'Europe/Paris', labelAngleDeg: 45, fontSize: 12, measureText })!;
        steps.add(`${p.step.count} ${p.step.unit}`);
        // Hors minuit, qui porte le jour à la place de l'heure.
        for (const tick of p.ticks) if (tick.priority < 1000) shapes.add(tick.label.replace(/\d/g, '9'));
      }
      expect([...steps]).toHaveLength(1);
      expect([...shapes]).toHaveLength(1);
    }
  });

  it('sans mémoire : mêmes entrées, même plan, quel que soit ce qui a été affiché avant', () => {
    const whole = plan('2026-03-26T08:00:00Z', '2027-03-26T08:00:00Z');
    plan('2026-03-26T08:00:00Z', '2026-03-26T09:00:00Z');
    expect(plan('2026-03-26T08:00:00Z', '2027-03-26T08:00:00Z').labels).toEqual(whole.labels);
  });

  it('le pas suit la largeur : plus de graduations sur un axe large', () => {
    const narrow = plan('2024-03-12T06:00:00Z', '2024-03-12T09:00:00Z', { axisLengthPx: 300 });
    const wide = plan('2024-03-12T06:00:00Z', '2024-03-12T09:00:00Z', { axisLengthPx: 1300 });
    expect(narrow.step).toBe('1 hour');
    expect(wide.step).toBe('10 minute');
    expect(wide.labels.length).toBeGreaterThan(narrow.labels.length);
  });

  it('l’écart entre graduations suffit toujours au libellé, à toutes les échelles', () => {
    for (let exponent = 0; exponent <= 14; exponent += 0.25) {
      const span = Math.round(10 ** exponent);
      for (const angle of [0, 45, -45]) {
        const input: TimeAxisPlanInput = { mode: 'calendar', startMs: start, endMs: start + span, axisLengthPx: 650,
          timeZone: 'Europe/Paris', labelAngleDeg: angle, fontSize: 12, measureText };
        const step = chooseTimeAxisStep(input)!;
        const gap = 650 * step.approxMs / span;
        expect(gap).toBeGreaterThanOrEqual(TIME_AXIS_MIN_TICK_GAP_PX);
        const p = planTimeAxis(input)!;
        expect(p.ticks.length).toBeLessThanOrEqual(Math.ceil(650 / TIME_AXIS_MIN_TICK_GAP_PX) + 1);
        expect(p.ticks.length).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('axe étroit : descend d’un pas plutôt que de n’avoir qu’une graduation', () => {
    const p = plan('2024-03-04T08:00:00Z', '2024-03-24T08:00:00Z', { axisLengthPx: 150 });
    expect(p.labels.length).toBeGreaterThanOrEqual(2);
  });

  it('plage ou axe invalides : pas de plan', () => {
    const base: TimeAxisPlanInput = { mode: 'calendar', startMs: 10, endMs: 10, axisLengthPx: 650,
      labelAngleDeg: 45, fontSize: 12, measureText };
    expect(planTimeAxis({ ...base, endMs: 5 })).toBeNull();
    expect(planTimeAxis({ ...base, endMs: NaN })).toBeNull();
    expect(planTimeAxis({ ...base, endMs: 1000, axisLengthPx: 0 })).toBeNull();
  });

  it('ne dépasse jamais le plafond de graduations', () => {
    const p = planTimeAxis({ mode: 'calendar', startMs: start, endMs: start + 30 * 365 * DAY, axisLengthPx: 1e9,
      timeZone: 'UTC', labelAngleDeg: 45, fontSize: 12, measureText })!;
    expect(p.ticks.length).toBeLessThanOrEqual(TIME_AXIS_MAX_TICKS);
  });
});

describe('échelle adaptative : cas limites relevés en revue', () => {
  const base: TimeAxisPlanInput = { mode: 'calendar', startMs: 0, endMs: 1, axisLengthPx: 650, timeZone: 'Europe/Paris',
    labelAngleDeg: 45, fontSize: 12, measureText };

  it('durée nulle (chronique tout juste démarrée) : une graduation à la seconde, date en mention', () => {
    const at = ms('2024-03-12T09:00:07Z');
    const p = planTimeAxis({ ...base, startMs: at, endMs: at })!;
    expect(p.ticks.map((tick) => tick.label)).toEqual(['10:00:07']);
    expect(p.contextLabel).toBe('12/03/2024');
    const chrono = planTimeAxis({ ...base, mode: 'chronometer', timeZone: undefined, t0Ms: T0, startMs: T0, endMs: T0 })!;
    expect(chrono.ticks.map((tick) => tick.label)).toEqual(['0']);
  });

  it('bornes non entières : arrondies, sans boucle sur un changement d’heure fantôme', () => {
    const p = planTimeAxis({ ...base, startMs: 1700000000000, endMs: 1700000000100.25, axisLengthPx: 900 })!;
    expect(p.ticks.length).toBeGreaterThan(1);
    expect(p.ticks.every((tick) => Number.isInteger(tick.timeMs))).toBe(true);
  });

  it('février : les pas de 10 et 15 jours gardent le 21 et le 16', () => {
    expect(plan('2024-01-20T08:00:00Z', '2024-04-20T08:00:00Z', { axisLengthPx: 900 }).labels).toEqual([
      '21/01/2024', '01/02/2024', '11/02/2024', '21/02/2024', '01/03/2024', '11/03/2024', '21/03/2024',
      '01/04/2024', '11/04/2024']);
    expect(plan('2023-01-20T08:00:00Z', '2023-04-20T08:00:00Z', { axisLengthPx: 500 }).labels).toEqual([
      '01/02/2023', '16/02/2023', '01/03/2023', '16/03/2023', '01/04/2023', '16/04/2023']);
  });

  it('pas de 2 jours : le 31 est omis, trop près du 1er ; le 29 reste', () => {
    const p = plan('2024-01-24T08:00:00Z', '2024-02-06T08:00:00Z', { axisLengthPx: 700 });
    expect(p.step).toBe('2 day');
    expect(p.labels).toEqual(['25/01/2024', '27/01/2024', '29/01/2024', '01/02/2024', '03/02/2024', '05/02/2024']);
  });

  it('deux changements d’heure dans la plage (Ramadan, Casablanca) : chaque libellé à son heure locale', () => {
    const p = planTimeAxis({ ...base, timeZone: 'Africa/Casablanca', startMs: ms('2024-03-08T00:00:00Z'),
      endMs: ms('2024-04-16T00:00:00Z'), axisLengthPx: 6000 })!;
    expect(p.step.unit).toBe('hour');
    const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Casablanca', hour: '2-digit',
      minute: '2-digit', hourCycle: 'h23' });
    for (const tick of p.ticks) {
      const local = formatter.format(new Date(tick.timeMs));
      if (/^\d{2}:\d{2}$/.test(tick.label)) expect(tick.label).toBe(local);
      else expect(local).toBe('00:00');
    }
  });

  it('jour civil inexistant (Apia, 30/12/2011) : pas deux graduations au même instant', () => {
    const p = planTimeAxis({ ...base, timeZone: 'Pacific/Apia', startMs: ms('2011-12-27T00:00:00Z'),
      endMs: ms('2012-01-03T00:00:00Z') })!;
    const times = p.ticks.map((tick) => tick.timeMs);
    expect(new Set(times).size).toBe(times.length);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('axe étroit : le pas ne dépend toujours pas du début de la plage', () => {
    for (const [axisLengthPx, spanMs] of [[140, 36 * HOUR], [160, 45 * DAY], [200, 20 * DAY], [120, 3 * HOUR]] as const) {
      const steps = new Set<string>();
      for (let shift = 0; shift < 200; shift += 1) {
        const from = ms('2026-03-26T08:00:00Z') + shift * 7 * HOUR + shift * 13 * MINUTE;
        const step = chooseTimeAxisStep({ ...base, startMs: from, endMs: from + spanMs, axisLengthPx })!;
        steps.add(`${step.count} ${step.unit}`);
      }
      expect([...steps]).toHaveLength(1);
    }
  });

  it('sans fuseau : pas de mémoire des débuts de jour (le fuseau de l’appareil peut changer)', () => {
    const spy = jest.spyOn(calendarTicks, 'startOfCivilDayMs');
    const input = { ...base, timeZone: undefined, startMs: ms('2024-03-04T08:00:00Z'), endMs: ms('2024-03-25T08:00:00Z') };
    planTimeAxis(input);
    const calls = spy.mock.calls.length;
    planTimeAxis(input);
    expect(spy.mock.calls.length).toBe(2 * calls);
    spy.mockRestore();
  });

  it('mention : date seule dans un même jour, sinon l’intervalle sans répéter ce qui est commun', () => {
    const wall = (iso: string) => Date.parse(`${iso}Z`);
    expect(formatWallDateRange(wall('2024-03-12T07:00:00'), wall('2024-03-12T23:00:00'))).toBe('12/03/2024');
    expect(formatWallDateRange(wall('2024-03-12T07:00:00'), wall('2024-03-13T02:00:00'))).toBe('12 – 13/03/2024');
    expect(formatWallDateRange(wall('2024-02-28T07:00:00'), wall('2024-03-02T02:00:00'))).toBe('28/02 – 02/03/2024');
    expect(formatWallDateRange(wall('2023-12-31T07:00:00'), wall('2024-01-01T02:00:00')))
      .toBe('31/12/2023 – 01/01/2024');
    // Une plage qui finit pile à minuit ne déborde pas sur le lendemain.
    expect(plan('2024-03-12T07:00:00Z', '2024-03-12T23:00:00Z').context).toBe('12/03/2024');
  });
});

describe('échelle adaptative : maintien du pas pendant un geste', () => {
  const start = ms('2024-01-01T00:00:00Z');
  const YEAR = 365.2425 * DAY;
  const stepOf = (years: number, previousStep?: TimeAxisStep | null) => {
    const step = chooseTimeAxisStep({ mode: 'calendar', startMs: start, endMs: Math.round(start + years * YEAR),
      axisLengthPx: 650, timeZone: 'UTC', labelAngleDeg: 45, fontSize: 12, measureText, previousStep })!;
    return `${step.count} ${step.unit}`;
  };
  const one: TimeAxisStep = { unit: 'year', count: 1, approxMs: YEAR };
  const two: TimeAxisStep = { unit: 'year', count: 2, approxMs: 2 * YEAR };

  it('sans mémoire, le pas bascule au seuil (650 px / 56 px = 11,6 ans)', () => {
    expect(stepOf(11.5)).toBe('1 year');
    expect(stepOf(11.7)).toBe('2 year');
  });

  it('pendant un geste, une main qui tremble autour du seuil garde le pas affiché', () => {
    for (const years of [11.3, 11.5, 11.7, 11.9, 12.5]) {
      expect(stepOf(years, one)).toBe('1 year');
      expect(stepOf(years, two)).toBe('2 year');
    }
  });

  it('hors de la bande de 25 %, le pas suit de nouveau la durée', () => {
    expect(stepOf(15, one)).toBe('2 year');
    expect(stepOf(9, two)).toBe('1 year');
    // Un pas précédent sans rapport (venu d'une tout autre échelle) est ignoré.
    expect(stepOf(11.5, { unit: 'hour', count: 1, approxMs: HOUR })).toBe('1 year');
    expect(stepOf(11.5, null)).toBe('1 year');
  });

  it('ne garde jamais un pas plus fin que la résolution d’un format fixe', () => {
    const step = chooseTimeAxisStep({ mode: 'calendar', startMs: start, endMs: start + 3 * DAY, axisLengthPx: 650,
      timeZone: 'UTC', labelAngleDeg: 45, fontSize: 12, measureText, minStepMs: DAY,
      previousStep: { unit: 'hour', count: 12, approxMs: 12 * HOUR } })!;
    expect(step.unit).toBe('day');
  });
});

describe('échelle adaptative : formats fixes', () => {
  it('« Date seule » : jamais sous le jour ; sans minuit dans la plage, le début sert de repère', () => {
    const days = plan('2026-03-26T08:00:00Z', '2026-03-29T08:00:00Z', { minStepMs: DAY });
    expect(days.labels).toEqual(['27/03/2026', '28/03/2026', '29/03/2026']);
    const hours = plan('2024-03-12T06:00:00Z', '2024-03-12T12:00:00Z', { minStepMs: DAY });
    expect(hours.labels).toEqual(['12/03/2024']);
    expect(hours.times).toEqual(['2024-03-12T06:00:00.000Z']);
    expect(hours.context).toBeNull();
  });

  it('libellé imposé : positions de l’échelle, texte et largeur du format, sans mention de date', () => {
    const p = plan('2024-03-12T06:00:00Z', '2024-03-12T09:00:00Z', {
      fixedLabel: (timeMs) => `<${new Date(timeMs).toISOString().slice(11, 16)}>`,
      minStepMs: MINUTE,
    });
    expect(p.labels).toEqual(['<06:00>', '<06:30>', '<07:00>', '<07:30>', '<08:00>', '<08:30>', '<09:00>']);
    expect(p.context).toBeNull();
    expect(p.ticks[0]!.labelWidth).toBeCloseTo(7 * 7.2, 6);
  });

  it('le pas ne descend pas sous la résolution du format', () => {
    const p = plan('2024-03-12T14:05:10Z', '2024-03-12T14:05:40Z', { minStepMs: MINUTE, fixedLabel: () => '00:00' });
    expect(p.step).toBe('1 minute');
    expect(p.labels).toHaveLength(1);
  });
});

describe('échelle adaptative : mode chronomètre', () => {
  it('durées rondes depuis T0, sans calendrier', () => {
    expect(elapsedPlan(47 * MINUTE)).toEqual({
      step: '5 minute',
      labels: ['0', '5m', '10m', '15m', '20m', '25m', '30m', '35m', '40m', '45m'],
    });
    expect(elapsedPlan(3 * DAY)).toEqual({
      step: '12 hour',
      labels: ['0', '12h', '1j', '1j 12h', '2j', '2j 12h', '3j'],
    });
    expect(elapsedPlan(20 * SECOND).labels).toEqual(['0', '2s', '4s', '6s', '8s', '10s', '12s', '14s', '16s', '18s', '20s']);
    expect(elapsedPlan(400 * DAY)).toEqual({
      step: '50 day',
      labels: ['0', '50j', '100j', '150j', '200j', '250j', '300j', '350j', '400j'],
    });
  });

  it('plage décalée : les graduations restent des multiples du pas depuis T0', () => {
    const p = planTimeAxis({ mode: 'chronometer', startMs: T0 + 30 * MINUTE + 7 * SECOND, endMs: T0 + 90 * MINUTE,
      t0Ms: T0, axisLengthPx: 650, labelAngleDeg: 45, fontSize: 12, measureText })!;
    expect(p.ticks.map((tick) => tick.label)).toEqual(['40m', '50m', '1h', '1h 10m', '1h 20m', '1h 30m']);
  });

  it('pas de mois ni d’années en durée', () => {
    const units = new Set(timeAxisLadder('chronometer', 5000 * DAY).map((step) => step.unit));
    expect(units.has('month')).toBe(false);
    expect(units.has('year')).toBe(false);
  });
});

describe('libellés', () => {
  const step = (unit: TimeAxisStep['unit'], count = 1): TimeAxisStep => ({ unit, count, approxMs: 1 });
  const wall = (iso: string) => Date.parse(`${iso}Z`);

  it('calendrier : forme minimale par unité', () => {
    expect(formatCalendarAxisLabel(wall('2024-03-12T14:05:30.250'), step('millisecond'))).toBe('14:05:30.250');
    expect(formatCalendarAxisLabel(wall('2024-03-12T14:05:30'), step('second'))).toBe('14:05:30');
    expect(formatCalendarAxisLabel(wall('2024-03-12T14:05:00'), step('minute'))).toBe('14:05');
    expect(formatCalendarAxisLabel(wall('2024-03-12T14:00:00'), step('hour'))).toBe('14:00');
    expect(formatCalendarAxisLabel(wall('2024-03-12T00:00:00'), step('hour'))).toBe('12/03');
    expect(formatCalendarAxisLabel(wall('2024-03-12T00:00:00'), step('day'))).toBe('12/03/2024');
    expect(formatCalendarAxisLabel(wall('2024-03-01T00:00:00'), step('month'))).toBe('03/2024');
    expect(formatCalendarAxisLabel(wall('2024-01-01T00:00:00'), step('year'))).toBe('2024');
  });

  it('années à moins de quatre chiffres : complétées dans une date, nues sur un axe d’années', () => {
    expect(formatDateYear(50)).toBe('0050');
    expect(formatDateYear(-500)).toBe('-0500');
    expect(formatCalendarAxisLabel(wall('0050-06-15T00:00:00'), step('day'))).toBe('15/06/0050');
    expect(formatCalendarAxisLabel(wall('0050-06-01T00:00:00'), step('month'))).toBe('06/0050');
    expect(formatCalendarAxisLabel(wall('0200-01-01T00:00:00'), step('year'))).toBe('200');
  });

  it('chronomètre : de la plus grande unité non nulle à celle du pas, sans zéros de fin', () => {
    expect(formatElapsedAxisLabel(0, step('minute'))).toBe('0');
    expect(formatElapsedAxisLabel(15 * SECOND, step('second'))).toBe('15s');
    expect(formatElapsedAxisLabel(75 * SECOND, step('second'))).toBe('1m 15s');
    expect(formatElapsedAxisLabel(HOUR + 15 * SECOND, step('second'))).toBe('1h 00m 15s');
    expect(formatElapsedAxisLabel(90 * MINUTE, step('minute'))).toBe('1h 30m');
    expect(formatElapsedAxisLabel(6 * HOUR, step('minute'))).toBe('6h');
    expect(formatElapsedAxisLabel(30 * HOUR, step('hour'))).toBe('1j 6h');
    expect(formatElapsedAxisLabel(1200, step('millisecond'))).toBe('1s 200ms');
    expect(formatElapsedAxisLabel(200, step('millisecond'))).toBe('200ms');
    expect(formatElapsedAxisLabel(-90 * SECOND, step('second'))).toBe('-1m 30s');
    // Une durée qui n'est pas un multiple du pas est tronquée à l'unité du pas.
    expect(formatElapsedAxisLabel(59 * SECOND, step('minute'))).toBe('0');
    expect(formatElapsedAxisLabel(-400, step('second'))).toBe('0');
  });

  it('écart nécessaire : plancher, puis empreinte du libellé incliné', () => {
    expect(requiredTickGapPx(10, 12, 45)).toBe(TIME_AXIS_MIN_TICK_GAP_PX);
    // À plat, un blanc d'au moins 0,6 fois la police entre deux libellés.
    expect(requiredTickGapPx(200, 12, 0)).toBeCloseTo((200 + 7.2) * 1.15, 6);
    expect(requiredTickGapPx(200, 12, 45)).toBeCloseTo(((200 + 14.4) * Math.SQRT1_2 + 4) * 1.15, 6);
    expect(requiredTickGapPx(200, 12, -45)).toBeCloseTo(requiredTickGapPx(200, 12, 45), 6);
  });
});
