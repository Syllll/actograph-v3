// Pixi checks the user agent on import, including under Node 20.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import type { Application } from 'pixi.js';
import {
  ObservationModeEnum,
  ReadingTypeEnum,
  TimeDisplayFormatEnum,
  type IObservation,
} from '@actograph/core';
import { xAxis } from '../pixi-app/axis/x-axis';
import * as timeAxisScale from '../utils/time-axis-scale.utils';
import type { YAxis } from '../pixi-app/axis/y-axis';
import {
  hasGraphRenderOptionsChanged,
  isTimeFormatOnlyChange,
  normalizeGraphRenderOptions,
  type IGraphRenderOptions,
} from '../types/graph-render-options';

const AXIS_ORIGIN = { x: 50, y: 400 };
const SCREEN_WIDTH = 800;

/** Chronique inventée sur plusieurs années (relevés à midi, Paris). */
function makeLongObservation(mode = ObservationModeEnum.Calendar): IObservation {
  return {
    id: 7,
    name: 'Parcours inventé',
    mode,
    readings: [
      { type: ReadingTypeEnum.START, dateTime: new Date('2008-03-10T11:00:00Z'), name: 'start' },
      { type: ReadingTypeEnum.DATA, dateTime: new Date('2008-03-10T11:00:00Z'), name: 'Emploi A' },
      { type: ReadingTypeEnum.DATA, dateTime: new Date('2012-09-01T10:00:00Z'), name: 'Emploi B' },
      { type: ReadingTypeEnum.STOP, dateTime: new Date('2014-06-30T10:00:00Z'), name: 'stop' },
    ],
  } as IObservation;
}

function makeAxis(options: IGraphRenderOptions = {}): xAxis {
  const yAxis = { getAxisStart: () => ({ ...AXIS_ORIGIN }) } as unknown as YAxis;
  const axis = new xAxis({ screen: { width: SCREEN_WIDTH, height: 600 } } as Application, yAxis);
  axis.setGraphRenderOptions(options);
  return axis;
}

function snapshot(axis: xAxis) {
  axis.beginPaint();
  axis.draw();
  axis.commitPaint();
  const ticks = (axis as unknown as { ticks: Array<{ dateTime: Date; label: string; pos?: number }> }).ticks;
  return {
    ticks: ticks.map((t) => ({ time: t.dateTime.toISOString(), label: t.label, pos: t.pos })),
    xOfData: axis.getPosFromDateTime(new Date('2012-09-01T10:00:00Z')),
    bounds: axis.getDataTimeBounds(),
  };
}

describe('xAxis : unité d\'axe calendaire', () => {
  it('auto ou absente : même axe', () => {
    const reference = makeAxis({ timeZone: 'Europe/Paris' });
    reference.setData(makeLongObservation());
    const explicitAuto = makeAxis({ timeZone: 'Europe/Paris', graphAxisUnit: 'auto', graphAxisOrigin: null });
    explicitAuto.setData(makeLongObservation());
    expect(snapshot(explicitAuto)).toEqual(snapshot(reference));
  });

  it('mode chronomètre : unité et origine ignorées', () => {
    const reference = makeAxis();
    reference.setData(makeLongObservation(ObservationModeEnum.Chronometer));
    const withOptions = makeAxis({ graphAxisUnit: 'year', graphAxisOrigin: '2000-01-01' });
    withOptions.setData(makeLongObservation(ObservationModeEnum.Chronometer));
    expect(snapshot(withOptions)).toEqual(snapshot(reference));
  });

  it('année : graduations au 1er janvier dans le fuseau, libellés 2009…2014', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris', graphAxisUnit: 'year' });
    axis.setData(makeLongObservation());
    const { ticks } = snapshot(axis);
    expect(ticks.map((t) => t.label)).toEqual(['2009', '2010', '2011', '2012', '2013', '2014']);
    expect(ticks[0]!.time).toBe('2008-12-31T23:00:00.000Z');
    for (const tick of ticks) expect(tick.pos).toBeGreaterThan(AXIS_ORIGIN.x);
  });

  it('un format fixe ne remplace pas les libellés de l\'unité et n\'ajoute pas de mention', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris', graphAxisUnit: 'year' });
    axis.setData(makeLongObservation());
    axis.setGraphRenderOptions({ timeZone: 'Europe/Paris', graphAxisUnit: 'year',
      timeDisplayFormat: TimeDisplayFormatEnum.DateOnly });
    snapshot(axis);
    expect(axis.getTickLabels()[0]).toBe('2009');
    expect(axis.getLabelDescriptors().some((d) => d.kind === 'format-mention')).toBe(false);
  });

  it('change d\'unité à chaud sans setData, et revient à l’automatique', () => {
    const reference = makeAxis({ timeZone: 'Europe/Paris' });
    reference.setData(makeLongObservation());
    const referenceSnapshot = snapshot(reference);

    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(makeLongObservation());
    axis.setGraphRenderOptions({ timeZone: 'Europe/Paris', graphAxisUnit: 'month' });
    const monthly = snapshot(axis);
    // Six ans en mois : l'unité choisie est gardée, un trait tous les deux mois
    // (les libellés en trop sont éclaircis au dessin).
    const monthlyLabels = monthly.ticks.map((t) => t.label);
    expect(monthlyLabels).toHaveLength(37);
    expect(monthlyLabels.slice(0, 3)).toEqual(['05/2008', '07/2008', '09/2008']);
    expect(monthlyLabels[36]).toBe('05/2014');
    axis.setGraphRenderOptions({ timeZone: 'Europe/Paris', graphAxisUnit: 'auto' });
    expect(snapshot(axis)).toEqual(referenceSnapshot);
  });

  it('suit la plage visible', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris', graphAxisUnit: 'month' });
    axis.setData(makeLongObservation());
    axis.setVisibleTimeRange({ start: '2010-01-15T00:00:00Z', end: '2010-06-15T00:00:00Z' });
    const { ticks } = snapshot(axis);
    expect(ticks.map((t) => t.label)).toEqual(['02/2010', '03/2010', '04/2010', '05/2010', '06/2010']);
  });
});

describe('xAxis : origine d\'axe', () => {
  it('remplace la borne de début quand elle précède les données', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris', graphAxisOrigin: '2006-01-01' });
    axis.setData(makeLongObservation());
    const { bounds } = snapshot(axis);
    expect(bounds?.start.toISOString()).toBe('2005-12-31T23:00:00.000Z');
    expect(bounds?.end.toISOString()).toBe('2014-06-30T10:00:00.000Z');
    expect(axis.getPosFromDateTime(new Date('2005-12-31T23:00:00Z'))).toBeCloseTo(AXIS_ORIGIN.x, 6);
  });

  it('est ignorée quand elle est postérieure au premier relevé', () => {
    const reference = makeAxis({ timeZone: 'Europe/Paris' });
    reference.setData(makeLongObservation());
    const axis = makeAxis({ timeZone: 'Europe/Paris', graphAxisOrigin: '2010-01-01' });
    axis.setData(makeLongObservation());
    expect(snapshot(axis)).toEqual(snapshot(reference));
  });

  it('s\'applique à chaud et la plage visible est bornée aux nouvelles bornes', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(makeLongObservation());
    axis.setVisibleTimeRange({ start: '2000-01-01T00:00:00Z', end: '2009-01-01T00:00:00Z' });
    expect(axis.getVisibleTimeRange()?.start.toISOString()).toBe('2008-03-10T11:00:00.000Z');
    axis.setGraphRenderOptions({ timeZone: 'Europe/Paris', graphAxisOrigin: '2006-01-01' });
    expect(axis.getVisibleTimeRange()?.start.toISOString()).toBe('2005-12-31T23:00:00.000Z');
    expect(axis.getDataTimeBounds()?.start.toISOString()).toBe('2005-12-31T23:00:00.000Z');
  });
});

describe('options de rendu : unité et origine', () => {
  it('normalise les valeurs invalides vers le comportement historique', () => {
    expect(normalizeGraphRenderOptions({})).toMatchObject({ graphAxisUnit: 'auto', graphAxisOrigin: null });
    expect(normalizeGraphRenderOptions({ graphAxisUnit: 'decade' as never, graphAxisOrigin: '2006-13-40' }))
      .toMatchObject({ graphAxisUnit: 'auto', graphAxisOrigin: null });
  });

  it('détecte les changements et impose une reconstruction', () => {
    expect(hasGraphRenderOptionsChanged({}, { graphAxisUnit: 'auto' })).toBe(false);
    expect(hasGraphRenderOptionsChanged({}, { graphAxisUnit: 'year' })).toBe(true);
    expect(hasGraphRenderOptionsChanged({}, { graphAxisOrigin: '2006-01-01' })).toBe(true);
    expect(isTimeFormatOnlyChange({ graphAxisUnit: 'year', timeZone: 'Europe/Paris' },
      { graphAxisUnit: 'year', timeZone: 'America/Toronto' })).toBe(false);
    expect(isTimeFormatOnlyChange({ timeZone: 'Europe/Paris' }, { timeZone: 'America/Toronto' })).toBe(true);
  });
});

describe('xAxis : fin de l’axe avec un état ouvert', () => {
  const NOW = new Date('2026-06-15T09:00:00Z');
  /** Saisie manuelle inventée : START en 2009, sans STOP ; un relevé précède le START. */
  const manual = (withStop = false): IObservation => ({
    id: 8,
    name: 'Parcours ouvert',
    mode: ObservationModeEnum.Calendar,
    readings: [
      { type: ReadingTypeEnum.DATA, dateTime: new Date('2005-01-05T11:00:00Z'), name: 'Lycée' },
      { type: ReadingTypeEnum.START, dateTime: new Date('2009-01-05T11:00:00Z'), name: 'start' },
      { type: ReadingTypeEnum.DATA, dateTime: new Date('2009-01-05T11:00:00Z'), name: 'Master' },
      { type: ReadingTypeEnum.DATA, dateTime: new Date('2020-03-01T11:00:00Z'), name: 'Poste' },
      ...(withStop ? [{ type: ReadingTypeEnum.STOP, dateTime: new Date('2021-06-30T10:00:00Z'), name: 'stop' }] : []),
    ],
  } as IObservation);
  const endOf = (options: IGraphRenderOptions, observation = manual()) => {
    const axis = makeAxis(options);
    axis.setData(observation);
    return axis.getDataTimeBounds()?.end.toISOString();
  };

  beforeEach(() => jest.useFakeTimers({ now: NOW }));
  afterEach(() => jest.useRealTimers());

  it('état ouvert : s’arrête au dernier relevé, jamais à aujourd’hui', () => {
    for (const drawOpenStates of [false, true]) {
      expect(endOf({ drawOpenStates, timeZone: 'Europe/Paris' })).toBe('2020-03-01T11:00:00.000Z');
      expect(endOf({ drawOpenStates, timeZone: 'Europe/Paris', graphAxisUnit: 'year' })).toBe('2020-03-01T11:00:00.000Z');
    }
  });

  it('chronique close : s’arrête au STOP, sans arrondi', () => {
    expect(endOf({ drawOpenStates: true, timeZone: 'UTC', graphAxisUnit: 'year' }, manual(true)))
      .toBe('2021-06-30T10:00:00.000Z');
  });

  it('part toujours du START, même si un relevé le précède', () => {
    const axis = makeAxis({ timeZone: 'UTC' });
    axis.setData(manual());
    expect(axis.getDataTimeBounds()?.start.toISOString()).toBe('2009-01-05T11:00:00.000Z');
  });
});

describe('xAxis : échelle adaptative (unité automatique)', () => {
  const START = '2026-03-26T08:00:00Z';
  const spanning = (end: string, mode = ObservationModeEnum.Calendar): IObservation => ({
    id: 9,
    name: 'Durée inventée',
    mode,
    readings: [
      { type: ReadingTypeEnum.START, dateTime: new Date(START), name: 'start' },
      { type: ReadingTypeEnum.DATA, dateTime: new Date('2026-03-26T08:20:00Z'), name: 'A' },
      { type: ReadingTypeEnum.STOP, dateTime: new Date(end), name: 'stop' },
    ],
  } as IObservation);
  const labels = (end: string, options: IGraphRenderOptions = {}, mode?: ObservationModeEnum) => {
    const axis = makeAxis({ timeZone: 'Europe/Paris', ...options });
    axis.setData(spanning(end, mode));
    return [...axis.getTickLabels()];
  };
  const mention = (axis: xAxis) => {
    snapshot(axis);
    return axis.getLabelDescriptors().find((d) => d.kind === 'format-mention');
  };

  it('sous la semaine : heures locales rondes, minuit porte le jour, date en mention', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(spanning('2026-03-28T08:00:00Z'));
    const { ticks } = snapshot(axis);
    expect(ticks.map((t) => t.label)).toEqual(['12:00', '18:00', '27/03', '06:00', '12:00', '18:00', '28/03', '06:00']);
    // Minuit à Paris (UTC+1), pas minuit UTC.
    expect(ticks[2]!.time).toBe('2026-03-26T23:00:00.000Z');
    expect(mention(axis)).toMatchObject({ text: '26 – 28/03/2026', anchorX: 1, angleDeg: 0 });
    // Sur sa propre ligne, sous les libellés inclinés.
    expect(mention(axis)!.offsetYPx).toBeGreaterThan(20);
  });

  it('une semaine civile avec changement d’heure (167 h) affiche des jours à minuit local', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(spanning('2026-04-02T07:00:00Z'));
    const { ticks } = snapshot(axis);
    // Un trait toutes les 12 h, un libellé par jour : midi reste un trait nu.
    expect(ticks.map((t) => t.label)).toEqual([
      '', '27/03', '', '28/03', '', '29/03', '', '30/03', '', '31/03', '', '01/04', '', '02/04']);
    expect(ticks[3]!.time).toBe('2026-03-27T23:00:00.000Z');
    expect(ticks[5]!.time).toBe('2026-03-28T23:00:00.000Z');
    expect(ticks[7]!.time).toBe('2026-03-29T22:00:00.000Z');
    expect(mention(axis)?.text).toBe('26/03 – 02/04/2026');
  });

  it('passe aux jours du mois, aux mois puis aux années, sans heures', () => {
    // Jours : `JJ/MM`, l'année passe en mention.
    const month = makeAxis({ timeZone: 'Europe/Paris' });
    month.setData(spanning('2026-04-26T08:00:00Z'));
    expect(month.getTickLabels()).toEqual(['01/04', '06/04', '11/04', '16/04', '21/04', '26/04']);
    expect(mention(month)?.text).toBe('2026');
    // Cinq mois : quinzaines ; neuf mois : mois.
    expect(labels('2026-08-26T08:00:00Z')).toEqual(['01/04', '16/04', '01/05', '16/05', '01/06', '16/06',
      '01/07', '16/07', '01/08', '16/08']);
    expect(labels('2026-12-26T08:00:00Z')).toEqual(['04/2026', '05/2026', '06/2026', '07/2026', '08/2026',
      '09/2026', '10/2026', '11/2026', '12/2026']);
    expect(labels('2036-08-26T08:00:00Z')[0]).toBe('2027');
    expect(labels('2326-08-26T08:00:00Z')).toEqual(['2050', '2100', '2150', '2200', '2250', '2300']);
  });

  it('un relevé isolé très éloigné : dates sur l’ensemble, heures en zoomant, retour à l’identique', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(spanning('2027-03-26T08:00:00Z'));
    const whole = [...axis.getTickLabels()];
    expect(whole).toEqual(['05/2026', '07/2026', '09/2026', '11/2026', '01/2027', '03/2027']);
    axis.setVisibleTimeRange({ start: START, end: '2026-03-26T09:00:00Z' });
    expect(axis.getTickLabels()).toEqual(['09:00', '09:05', '09:10', '09:15', '09:20', '09:25', '09:30',
      '09:35', '09:40', '09:45', '09:50', '09:55', '10:00']);
    expect(mention(axis)?.text).toBe('26/03/2026');
    axis.setVisibleTimeRange(null);
    expect(axis.getTickLabels()).toEqual(whole);
  });

  it('faire glisser une fenêtre de même durée ne change ni de pas ni de forme de libellé', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(spanning('2028-03-26T08:00:00Z'));
    const HOUR = 60 * 60 * 1000;
    for (const days of [1 / 24, 0.5, 6.5, 7, 14, 98, 426]) {
      const steps = new Set<string>();
      const shapes = new Set<string>();
      for (let shift = 0; shift < 60; shift += 1) {
        const start = new Date(START).getTime() + shift * 5 * HOUR;
        axis.setVisibleTimeRange({ start: new Date(start), end: new Date(start + days * 24 * HOUR) });
        const step = axis.getTimeAxisStep()!;
        steps.add(`${step.count} ${step.unit}`);
        // Sous le jour, minuit porte le jour (`27/03`) à la place de l'heure :
        // hors comparaison. Les traits sans libellé (midi sur plusieurs jours) aussi.
        const subDay = step.unit !== 'day' && step.unit !== 'month' && step.unit !== 'year';
        for (const label of axis.getTickLabels()) {
          if (label === '' || (subDay && step.count < 12 && /^\d{2}\/\d{2}$/.test(label))) continue;
          shapes.add(label.replace(/\d/g, '9'));
        }
      }
      expect([...steps]).toHaveLength(1);
      expect([...shapes]).toHaveLength(1);
    }
  });

  it('la densité suit la longueur de l’axe, recalculée au dessin', () => {
    const screen = { width: 400, height: 600 };
    const yAxis = { getAxisStart: () => ({ ...AXIS_ORIGIN }) } as unknown as YAxis;
    const axis = new xAxis({ screen } as Application, yAxis);
    axis.setGraphRenderOptions({ timeZone: 'Europe/Paris' });
    axis.setData(spanning('2026-03-26T11:00:00Z'));
    // Axe étroit : toutes les 30 min.
    expect(snapshot(axis).ticks).toHaveLength(7);
    screen.width = 800;
    const wide = snapshot(axis).ticks;
    expect(wide).toHaveLength(13);
    expect(wide.every((tick) => typeof tick.pos === 'number')).toBe(true);
    // Au-delà, le nombre de libellés est plafonné : un axe très long ne se charge pas.
    screen.width = 1600;
    expect(snapshot(axis).ticks).toHaveLength(13);
    // Étirement du temps : même effet qu'un axe plus long.
    screen.width = 400;
    axis.setAxisStretch({ x: 2, y: 1 });
    expect(snapshot(axis).ticks).toHaveLength(13);
  });

  it('ne recalcule les graduations qu’à la lecture, pas à chaque mouvement de la réglette', () => {
    const spy = jest.spyOn(timeAxisScale, 'planTimeAxis');
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(spanning('2028-03-26T08:00:00Z'));
    snapshot(axis);
    spy.mockClear();
    const start = new Date(START).getTime();
    for (let step = 1; step <= 50; step += 1) {
      axis.setVisibleTimeRange({ start: new Date(start + step * 3_600_000), end: new Date(start + (step + 200) * 3_600_000) });
    }
    expect(spy).not.toHaveBeenCalled();
    snapshot(axis);
    snapshot(axis);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('un format à heures garde ses libellés et sa mention tant qu’il distingue les graduations', () => {
    const end = '2027-03-26T08:00:00Z';
    // Sur un an, « hh:mn » écrirait partout la même heure : l'axe reprend les
    // libellés de l'échelle, sans mention de notation.
    const yearLong = makeAxis({ timeZone: 'Europe/Paris', timeDisplayFormat: TimeDisplayFormatEnum.HourMinute });
    yearLong.setData(spanning(end));
    expect(yearLong.getTickLabels()).toEqual(['05/2026', '07/2026', '09/2026', '11/2026', '01/2027', '03/2027']);
    expect(mention(yearLong)).toBeUndefined();
    const fixed = makeAxis({ timeZone: 'Europe/Paris', timeDisplayFormat: TimeDisplayFormatEnum.HourMinute });
    fixed.setData(spanning('2026-03-26T11:00:00Z'));
    expect(mention(fixed)?.text).toBe('(hh:mn)');
    // Le format fixe ne change que le texte : graduations aux mêmes instants ronds.
    expect(fixed.getTickLabels()).toEqual(['09:00', '09:15', '09:30', '09:45', '10:00', '10:15', '10:30',
      '10:45', '11:00', '11:15', '11:30', '11:45', '12:00']);
    const chrono = labels(end, {}, ObservationModeEnum.Chronometer);
    expect(chrono.join()).not.toMatch(/2026|2027|\//);
    expect(chrono.join()).toMatch(/j/);
  });

  it('« Date seule » ne répète plus la même date sur quelques jours', () => {
    const days = makeAxis({ timeZone: 'Europe/Paris', timeDisplayFormat: TimeDisplayFormatEnum.DateOnly });
    days.setData(spanning('2026-03-29T08:00:00Z'));
    expect(days.getTickLabels()).toEqual(['27/03', '28/03', '29/03']);
    expect(mention(days)?.text).toBe('2026');
    const hours = makeAxis({ timeZone: 'Europe/Paris', timeDisplayFormat: TimeDisplayFormatEnum.DateOnly });
    hours.setData(spanning('2026-03-26T11:00:00Z'));
    expect(hours.getTickLabels()).toEqual(['26/03']);
    expect(mention(hours)?.text).toBe('2026');
  });

  it('demande un dessin complet seulement si un changement de format déplace les graduations', () => {
    const short = makeAxis({ timeZone: 'Europe/Paris' });
    short.setData(spanning('2026-03-26T09:00:00Z'));
    const before = [...short.getTickLabels()];
    // Même largeur de libellé : mêmes instants, seul le texte est relu.
    expect(short.setGraphRenderOptions({ timeZone: 'Europe/Paris', timeDisplayFormat: TimeDisplayFormatEnum.HourMinute }))
      .toBe(false);
    expect(short.getTickLabels()).toEqual(before);
    // Libellés plus larges : moins de graduations.
    expect(short.setGraphRenderOptions({ timeZone: 'Europe/Paris', timeDisplayFormat: TimeDisplayFormatEnum.Full }))
      .toBe(true);
    expect(short.getTickLabels().length).toBeLessThan(before.length);
    // Le fuseau déplace les heures rondes d'un fuseau à la demi-heure.
    expect(short.setGraphRenderOptions({ timeZone: 'Asia/Kolkata' })).toBe(true);
  });
});

describe('xAxis : graduations dessinées et plan recalculé', () => {
  const session = (end = '2026-03-26T11:00:00Z'): IObservation => ({
    id: 11,
    name: 'Séance inventée',
    mode: ObservationModeEnum.Calendar,
    readings: [
      { type: ReadingTypeEnum.START, dateTime: new Date('2026-03-26T08:00:00Z'), name: 'start' },
      { type: ReadingTypeEnum.DATA, dateTime: new Date('2026-03-26T08:20:00Z'), name: 'A' },
      { type: ReadingTypeEnum.STOP, dateTime: new Date(end), name: 'stop' },
    ],
  } as IObservation);
  const xTicks = (axis: xAxis) => axis.getLabelDescriptors()
    .filter((d) => d.kind === 'x-tick')
    .map((d) => ({ text: d.text, x: d.worldX }));

  it('changer de format sans déplacer les graduations relibelle l’axe dessiné, sans le vider', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(session());
    snapshot(axis);
    const before = xTicks(axis);
    expect(before).toHaveLength(13);
    for (const format of [TimeDisplayFormatEnum.HourMinute, TimeDisplayFormatEnum.Auto]) {
      expect(axis.setGraphRenderOptions({ timeZone: 'Europe/Paris', timeDisplayFormat: format })).toBe(false);
      // Aucun dessin entre-temps : mêmes positions, textes du nouveau format.
      expect(xTicks(axis).map((tick) => tick.x)).toEqual(before.map((tick) => tick.x));
    }
    expect(axis.setGraphRenderOptions({ timeZone: 'Europe/Paris', timeDisplayFormat: TimeDisplayFormatEnum.HourMinute }))
      .toBe(false);
    expect(axis.getLabelDescriptors().find((d) => d.kind === 'format-mention')?.text).toBe('(hh:mn)');
    // Fuseau de même décalage : même axe, toujours libellé.
    expect(axis.setGraphRenderOptions({ timeZone: 'Europe/Berlin', timeDisplayFormat: TimeDisplayFormatEnum.HourMinute }))
      .toBe(false);
    expect(xTicks(axis)).toHaveLength(13);
  });

  it('un plan recalculé avant le dessin (réglette, marge, options identiques) laisse l’axe affiché intact', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(session());
    snapshot(axis);
    const before = xTicks(axis);
    axis.setVisibleTimeRange({ start: '2026-03-26T08:30:00Z', end: '2026-03-26T09:30:00Z' });
    axis.getRequiredBottomMargin();
    axis.getTickLabels();
    axis.hasTicks();
    expect(xTicks(axis)).toEqual(before);
    axis.setVisibleTimeRange(null);
    axis.setGraphRenderOptions({ timeZone: 'Europe/Paris' });
    expect(xTicks(axis)).toEqual(before);
    // Le dessin suivant montre la plage demandée.
    axis.setVisibleTimeRange({ start: '2026-03-26T08:30:00Z', end: '2026-03-26T09:30:00Z' });
    snapshot(axis);
    expect(xTicks(axis).map((tick) => tick.text)).toEqual(['09:30', '09:35', '09:40', '09:45', '09:50', '09:55',
      '10:00', '10:05', '10:10', '10:15', '10:20', '10:25', '10:30']);
  });

  it('poignée tenue : le pas est gardé autour d’un seuil ; au relâchement l’axe reste tel qu’on le voit', () => {
    const axis = makeAxis({ timeZone: 'UTC' });
    axis.setData(session('2076-03-26T08:00:00Z'));
    const start = '2026-03-26T08:00:00Z';
    const yearsLater = (years: number) => new Date(Date.parse(start) + years * 365.2425 * 24 * 3600 * 1000);
    const stepAt = (years: number, interactive: boolean) => {
      axis.setVisibleTimeRange({ start, end: yearsLater(years) }, { interactive });
      snapshot(axis);
      const step = axis.getTimeAxisStep()!;
      return `${step.count} ${step.unit}`;
    };
    // Sans geste, le pas bascule entre 13,9 et 14,1 ans (650 px / 14 libellés).
    expect(stepAt(14.1, false)).toBe('2 year');
    expect(stepAt(13.9, false)).toBe('1 year');
    // Geste : parti de 13,9 ans, la poignée tremble de part et d'autre du seuil.
    expect(stepAt(13.9, true)).toBe('1 year');
    expect(stepAt(14.1, true)).toBe('1 year');
    expect(stepAt(13.9, true)).toBe('1 year');
    expect(stepAt(14.1, true)).toBe('1 year');
    // Relâchement sur la même plage : pas de saut, l'axe reste celui du geste.
    axis.setVisibleTimeRange({ start, end: yearsLater(14.1) });
    snapshot(axis);
    expect(axis.getTimeAxisStep()).toMatchObject({ unit: 'year', count: 1 });
    // Tout autre réglage (champ, « Élargir », rechargement) recalcule sans mémoire.
    axis.setVisibleTimeRange({ start, end: yearsLater(14.2) });
    snapshot(axis);
    expect(axis.getTimeAxisStep()).toMatchObject({ unit: 'year', count: 2 });
    // Loin de la bande de maintien, le pas suit la durée même pendant un geste.
    expect(stepAt(13.9, true)).toBe('2 year');
    expect(stepAt(9, true)).toBe('1 year');
    expect(axis.consumeTimeRangeSettle()).toBe(false);
  });

  it('poignée lâchée sur un pas maintenu trop large : l’axe est rejoué une fois, sans mémoire', () => {
    // Chronomètre : les libellés sont larges (`1s 250ms`), le maintien peut
    // garder un pas qui ne tient plus 4,5 fois dans la plage.
    const startMs = Date.parse('2026-03-26T08:00:00Z');
    const chronometer = (): xAxis => {
      const made = makeAxis();
      made.setData({
        id: 12,
        name: 'Chronomètre inventé',
        mode: ObservationModeEnum.Chronometer,
        readings: [
          { type: ReadingTypeEnum.START, dateTime: new Date(startMs), name: 'start' },
          { type: ReadingTypeEnum.DATA, dateTime: new Date(startMs + 500), name: 'A' },
          { type: ReadingTypeEnum.STOP, dateTime: new Date(startMs + 3000), name: 'stop' },
        ],
      } as IObservation);
      return made;
    };
    const axis = chronometer();
    const reference = chronometer();
    const show = (target: xAxis, spanMs: number, interactive: boolean) => {
      target.setVisibleTimeRange({ start: new Date(startMs + 1000), end: new Date(startMs + 1000 + spanMs) }, { interactive });
      snapshot(target);
      return target.getTimeAxisStep()!;
    };
    // Resserre la plage poignée tenue jusqu'à un pas maintenu trop large,
    // alors que le plan sans mémoire (axe de référence) est plus fin.
    let heldSpan = 0;
    let held = show(axis, 2000, true);
    for (let spanMs = 2000; spanMs >= 100; spanMs -= 10) {
      held = show(axis, spanMs, true);
      if (spanMs / held.approxMs < 4.5 && show(reference, spanMs, false).approxMs < held.approxMs) {
        heldSpan = spanMs;
        break;
      }
    }
    expect(heldSpan).toBeGreaterThan(0);
    expect(heldSpan / held.approxMs).toBeLessThan(4.5);
    // Relâchement sur la même plage : un dessin est demandé, le pas devient plus fin.
    axis.setVisibleTimeRange({ start: new Date(startMs + 1000), end: new Date(startMs + 1000 + heldSpan) });
    expect(axis.consumeTimeRangeSettle()).toBe(true);
    expect(axis.consumeTimeRangeSettle()).toBe(false);
    snapshot(axis);
    expect(axis.getTimeAxisStep()!.approxMs).toBeLessThan(held.approxMs);
  });

  it('marge basse stable : passer des années aux jours puis aux heures ne change pas la place réservée', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(session('2046-03-26T08:00:00Z'));
    const margins = new Set<number>();
    for (const end of ['2046-03-26T08:00:00Z', '2028-03-26T08:00:00Z', '2026-05-26T08:00:00Z',
      '2026-03-30T08:00:00Z', '2026-03-26T12:00:00Z', '2026-03-26T08:10:00Z', '2026-03-26T08:00:20Z']) {
      axis.setVisibleTimeRange({ start: '2026-03-26T08:00:00Z', end });
      snapshot(axis);
      expect(axis.getStableBottomMargin()).toBeGreaterThanOrEqual(axis.getRequiredBottomMargin());
      margins.add(axis.getStableBottomMargin());
    }
    expect([...margins]).toHaveLength(1);
    // Libellés plus longs qu'une date (format complet) : la marge suit.
    axis.setGraphRenderOptions({ timeZone: 'Europe/Paris', timeDisplayFormat: TimeDisplayFormatEnum.Full });
    expect(axis.getStableBottomMargin()).toBeGreaterThan([...margins][0]!);
    expect(axis.getStableBottomMargin()).toBe(axis.getRequiredBottomMargin());
  });

  it('chronique tout juste démarrée (durée nulle) : l’origine reste libellée', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData({ ...session(), readings: session().readings!.slice(0, 1) } as IObservation);
    snapshot(axis);
    expect(xTicks(axis).map((tick) => tick.text)).toEqual(['09:00:00']);
    expect(axis.getRequiredBottomMargin()).toBeGreaterThan(0);
  });

  it('la graduation de fin de plage est gardée malgré l’arrondi flottant', () => {
    const axis = makeAxis({ timeZone: 'UTC' });
    axis.setData(session('2026-03-27T00:00:00Z'));
    const { ticks } = snapshot(axis);
    expect(ticks[ticks.length - 1]).toMatchObject({ time: '2026-03-27T00:00:00.000Z', label: '27/03' });
    expect(xTicks(axis).map((tick) => tick.text)).toContain('27/03');
  });

  it('orientation automatique : la mention se cale sous des libellés à plat comme sous des libellés inclinés', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris', xAxisLabelOrientation: 'auto' });
    axis.setData(session());
    snapshot(axis);
    const mention = axis.getLabelDescriptors().find((d) => d.kind === 'format-mention')!;
    expect(mention.offsetYPxWhenFlat).toBeGreaterThan(0);
    expect(mention.offsetYPxWhenFlat!).toBeLessThan(mention.offsetYPx!);
    // La mention suit la taille des libellés, un point en dessous.
    axis.setGraphRenderOptions({ timeZone: 'Europe/Paris', xAxisFontSize: 20 });
    snapshot(axis);
    expect(axis.getLabelDescriptors().find((d) => d.kind === 'format-mention')!.fontSize).toBe(19);
  });
});

describe('xAxis : chroniques anciennes', () => {
  const at = (iso: string) => new Date(iso);
  const old = (start: string, readings: string[], stop: string): IObservation => ({
    id: 10,
    name: 'Chronique ancienne inventée',
    mode: ObservationModeEnum.Calendar,
    readings: [
      { type: ReadingTypeEnum.START, dateTime: at(start), name: 'start' },
      ...readings.map((dateTime, index) => ({ type: ReadingTypeEnum.DATA, dateTime: at(dateTime), name: `R${index}` })),
      { type: ReadingTypeEnum.STOP, dateTime: at(stop), name: 'stop' },
    ],
  } as IObservation);

  it('un START antérieur à 1970 reste le début de l’axe', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(old('1650-03-01T12:00:00Z', ['1789-07-14T12:00:00Z', '1905-12-09T12:00:00Z'], '2024-06-01T12:00:00Z'));
    expect(axis.getDataTimeBounds()?.start.toISOString()).toBe('1650-03-01T12:00:00.000Z');
    expect(axis.getTickLabels()).toEqual(['1700', '1750', '1800', '1850', '1900', '1950', '2000']);
  });

  it('START et STOP seuls, à des siècles d’écart : l’axe couvre toute la durée', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(old('1650-03-01T12:00:00Z', [], '2024-06-01T12:00:00Z'));
    expect(axis.getDataTimeBounds()).toEqual({ start: at('1650-03-01T12:00:00Z'), end: at('2024-06-01T12:00:00Z') });
  });

  it('seul le START hérité posé à l’époque Unix est réaligné sur le premier relevé', () => {
    const legacy = makeAxis({ timeZone: 'Europe/Paris' });
    legacy.setData(old('1970-01-01T00:00:00Z', ['2024-01-01T07:00:00Z'], '2024-01-01T09:00:00Z'));
    expect(legacy.getDataTimeBounds()?.start.toISOString()).toBe('2024-01-01T07:00:00.000Z');
    const real = makeAxis({ timeZone: 'UTC' });
    real.setData(old('1970-01-01T00:00:00Z', ['1970-01-01T00:01:00Z'], '1970-01-01T01:00:00Z'));
    expect(real.getDataTimeBounds()?.start.toISOString()).toBe('1970-01-01T00:00:00.000Z');
    // Un axe qui commence exactement à l'époque reste utilisable (survol, clic).
    snapshot(real);
    const middle = real.getPosFromDateTime(at('1970-01-01T00:30:00Z'));
    expect(real.getDateTimeFromPos(middle).toISOString()).toBe('1970-01-01T00:30:00.000Z');
  });

  it('années à moins de quatre chiffres et zoom sur un jour ancien', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(old('0025-03-01T12:00:00Z', ['0500-07-14T12:00:00Z'], '2024-06-01T12:00:00Z'));
    expect(axis.getTickLabels()).toEqual(['200', '400', '600', '800', '1000', '1200', '1400', '1600', '1800', '2000']);
    axis.setVisibleTimeRange({ start: '0500-07-01T00:00:00Z', end: '0500-08-15T00:00:00Z' });
    expect(axis.getTickLabels()).toEqual(['06/07', '11/07', '16/07', '21/07', '26/07', '01/08', '06/08', '11/08']);
    snapshot(axis);
    expect(axis.getLabelDescriptors().find((d) => d.kind === 'format-mention')?.text).toBe('0500');
  });
});
