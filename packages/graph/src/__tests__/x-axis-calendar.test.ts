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
    // Six ans en mois dépasseraient le maximum même tous les 6 mois : l'axe
    // monte à l'année alignée plutôt qu'à un pas arbitraire.
    expect(monthly.ticks.map((t) => t.label)).toEqual(['2009', '2010', '2011', '2012', '2013', '2014']);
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

  it('état ouvert : va jusqu’à aujourd’hui, arrondi à la fin de l’unité choisie', () => {
    // Unité auto : dix-sept ans donnent des graduations en années.
    expect(endOf({ openStateEnd: 'axisEnd', timeZone: 'Europe/Paris' })).toBe('2026-12-31T23:00:00.000Z');
    // Un format à heures garde les graduations historiques, sans arrondi.
    expect(endOf({ openStateEnd: 'axisEnd', timeZone: 'Europe/Paris', timeDisplayFormat: TimeDisplayFormatEnum.Full }))
      .toBe(NOW.toISOString());
    expect(endOf({ openStateEnd: 'axisEnd', timeZone: 'Europe/Paris', graphAxisUnit: 'year' }))
      .toBe('2026-12-31T23:00:00.000Z');
    expect(endOf({ openStateEnd: 'axisEnd', timeZone: 'Europe/Paris', graphAxisUnit: 'month' }))
      .toBe('2026-06-30T22:00:00.000Z');
  });

  it('chronique close : s’arrête au STOP, sans arrondi', () => {
    expect(endOf({ openStateEnd: 'axisEnd', timeZone: 'UTC' }, manual(true))).toBe('2021-06-30T10:00:00.000Z');
    expect(endOf({ openStateEnd: 'axisEnd', timeZone: 'UTC', graphAxisUnit: 'year' }, manual(true)))
      .toBe('2021-06-30T10:00:00.000Z');
  });

  it('part toujours du START, même si un relevé le précède', () => {
    for (const openStateEnd of ['lastReading', 'axisEnd'] as const) {
      const axis = makeAxis({ openStateEnd, timeZone: 'UTC' });
      axis.setData(manual());
      expect(axis.getDataTimeBounds()?.start.toISOString()).toBe('2009-01-05T11:00:00.000Z');
    }
  });

  it('lastReading : fin historique inchangée', () => {
    expect(endOf({ timeZone: 'Europe/Paris', graphAxisUnit: 'year' })).toBe('2020-03-01T11:00:00.000Z');
    expect(endOf({ openStateEnd: 'lastReading', timeZone: 'Europe/Paris' })).toBe('2020-03-01T11:00:00.000Z');
  });
});

describe('xAxis : unité automatique', () => {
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

  it('garde les heures sous une semaine', () => {
    for (const label of labels('2026-03-31T08:00:00Z')) expect(label).toMatch(/\d{2}:\d{2}/);
  });

  it('une semaine civile avec changement d’heure (167 h) affiche des jours à minuit local', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(spanning('2026-04-02T07:00:00Z'));
    const { ticks } = snapshot(axis);
    expect(ticks.map((t) => t.label)).toEqual([
      '27/03/2026', '28/03/2026', '29/03/2026', '30/03/2026', '31/03/2026', '01/04/2026', '02/04/2026']);
    expect(ticks[2]!.time).toBe('2026-03-28T23:00:00.000Z');
    expect(ticks[3]!.time).toBe('2026-03-29T22:00:00.000Z');
  });

  it('passe aux lundis, aux mois puis aux années', () => {
    expect(labels('2026-04-26T08:00:00Z')).toEqual(['30/03/2026', '06/04/2026', '13/04/2026', '20/04/2026']);
    expect(labels('2026-08-26T08:00:00Z')).toEqual(['04/2026', '05/2026', '06/2026', '07/2026', '08/2026']);
    expect(labels('2036-08-26T08:00:00Z')[0]).toBe('2027');
  });

  it('un relevé isolé très éloigné : dates sur l’ensemble, heures en zoomant, retour à l’identique', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(spanning('2027-03-26T08:00:00Z'));
    const whole = [...axis.getTickLabels()];
    expect(whole[0]).toBe('04/2026');
    axis.setVisibleTimeRange({ start: START, end: '2026-03-26T09:00:00Z' });
    for (const label of axis.getTickLabels()) expect(label).toMatch(/^26\/03 \d{2}:\d{2}/);
    axis.setVisibleTimeRange(null);
    expect(axis.getTickLabels()).toEqual(whole);
  });

  it('faire glisser une fenêtre de même durée ne change pas d’unité', () => {
    const axis = makeAxis({ timeZone: 'Europe/Paris' });
    axis.setData(spanning('2028-03-26T08:00:00Z'));
    const HOUR = 60 * 60 * 1000;
    for (const days of [6.5, 7, 14, 98, 426]) {
      const shapes = new Set<string>();
      for (let shift = 0; shift < 60; shift += 1) {
        const start = new Date(START).getTime() + shift * 5 * HOUR;
        axis.setVisibleTimeRange({ start: new Date(start), end: new Date(start + days * 24 * HOUR) });
        shapes.add(axis.getTickLabels()[0]!.replace(/\d/g, '9'));
      }
      expect(shapes.size).toBe(1);
    }
  });

  it('un format à heures ou le chronomètre gardent leurs graduations', () => {
    const end = '2027-03-26T08:00:00Z';
    for (const label of labels(end, { timeDisplayFormat: TimeDisplayFormatEnum.HourMinute })) {
      expect(label).toMatch(/^\d{2}:\d{2}$/);
    }
    expect(labels(end, {}, ObservationModeEnum.Chronometer).join()).not.toMatch(/2026|2027/);
  });

  it('« Date seule » ne répète plus la même date sur quelques jours', () => {
    const days = labels('2026-03-29T08:00:00Z', { timeDisplayFormat: TimeDisplayFormatEnum.DateOnly });
    expect(days).toEqual(['27/03/2026', '28/03/2026', '29/03/2026']);
  });

  it('demande un dessin complet seulement si un changement de format déplace les graduations', () => {
    const long = makeAxis({ timeZone: 'Europe/Paris' });
    long.setData(spanning('2027-03-26T08:00:00Z'));
    expect(long.setGraphRenderOptions({ timeZone: 'Europe/Paris', timeDisplayFormat: TimeDisplayFormatEnum.Full })).toBe(true);
    const short = makeAxis({ timeZone: 'Europe/Paris' });
    short.setData(spanning('2026-03-26T09:00:00Z'));
    expect(short.setGraphRenderOptions({ timeZone: 'Europe/Paris', timeDisplayFormat: TimeDisplayFormatEnum.Full })).toBe(false);
  });
});
