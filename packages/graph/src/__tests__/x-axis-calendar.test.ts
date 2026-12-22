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
  it('auto ou absente : graduations et positions identiques au pixel près', () => {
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

  it('change d\'unité à chaud sans setData, et revient au calcul historique', () => {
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

describe('xAxis : fin de l’axe en bornes readings', () => {
  const NOW = new Date('2026-06-15T09:00:00Z');
  /** Saisie manuelle inventée : START à la création (2020), états depuis 2009, sans STOP. */
  const manual = (withStop = false): IObservation => ({
    id: 8,
    name: 'Parcours ouvert',
    mode: ObservationModeEnum.Calendar,
    readings: [
      { type: ReadingTypeEnum.DATA, dateTime: new Date('2009-01-05T11:00:00Z'), name: 'Master' },
      { type: ReadingTypeEnum.DATA, dateTime: new Date('2015-09-01T10:00:00Z'), name: 'Poste' },
      { type: ReadingTypeEnum.START, dateTime: new Date('2020-03-01T11:00:00Z'), name: 'start' },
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
    expect(endOf({ readingBounds: 'readings', timeZone: 'Europe/Paris' })).toBe(NOW.toISOString());
    expect(endOf({ readingBounds: 'readings', timeZone: 'Europe/Paris', graphAxisUnit: 'year' }))
      .toBe('2026-12-31T23:00:00.000Z');
    expect(endOf({ readingBounds: 'readings', timeZone: 'Europe/Paris', graphAxisUnit: 'month' }))
      .toBe('2026-06-30T22:00:00.000Z');
  });

  it('chronique close : dernier relevé, arrondi seulement', () => {
    expect(endOf({ readingBounds: 'readings', timeZone: 'UTC' }, manual(true))).toBe('2021-06-30T10:00:00.000Z');
    expect(endOf({ readingBounds: 'readings', timeZone: 'UTC', graphAxisUnit: 'year' }, manual(true)))
      .toBe('2022-01-01T00:00:00.000Z');
  });

  it('bornes session : fin historique inchangée', () => {
    expect(endOf({ timeZone: 'Europe/Paris', graphAxisUnit: 'year' })).toBe('2020-03-01T11:00:00.000Z');
    expect(endOf({ readingBounds: 'session', timeZone: 'Europe/Paris' })).toBe('2020-03-01T11:00:00.000Z');
  });
});
