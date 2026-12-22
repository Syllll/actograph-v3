// Pixi checks the user agent on import, including under Node 20.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import type { Application } from 'pixi.js';
import {
  ObservationModeEnum,
  ReadingTypeEnum,
  type IObservation,
} from '@actograph/core';
import { xAxis } from '../pixi-app/axis/x-axis';
import type { YAxis } from '../pixi-app/axis/y-axis';
import { clampTimeRangeToData, toTimeRangeMs } from '../utils/time-range.utils';
import { computeWorldClipRect } from '../engine/GraphEngine';

const AXIS_ORIGIN = { x: 50, y: 400 };
const SCREEN_WIDTH = 800;
// Historique : flèche à 90 % de la largeur, borne de fin 20 px avant.
const TIME_END_X = SCREEN_WIDTH * 0.9 - 20;

function iso(value: string): Date {
  return new Date(value);
}

/** Chronique inventée : 06:00 → 09:00 (3 h). */
function makeObservation(mode = ObservationModeEnum.Calendar): IObservation {
  return {
    id: 1,
    name: 'Chronique de test',
    mode,
    readings: [
      { type: ReadingTypeEnum.START, dateTime: iso('2024-01-01T06:00:00Z'), name: 'start' },
      { type: ReadingTypeEnum.DATA, dateTime: iso('2024-01-01T07:00:00Z'), name: 'On' },
      { type: ReadingTypeEnum.DATA, dateTime: iso('2024-01-01T08:00:00Z'), name: 'Off' },
      { type: ReadingTypeEnum.STOP, dateTime: iso('2024-01-01T09:00:00Z'), name: 'stop' },
    ],
  } as IObservation;
}

function makeAxis(): xAxis {
  const yAxis = { getAxisStart: () => ({ ...AXIS_ORIGIN }) } as unknown as YAxis;
  return new xAxis({ screen: { width: SCREEN_WIDTH, height: 600 } } as Application, yAxis);
}

function drawnTicks(axis: xAxis): Array<{ time: string; pos: number | undefined }> {
  const ticks = (axis as unknown as { ticks: Array<{ dateTime: Date; pos?: number }> }).ticks;
  return ticks.map((tick) => ({ time: tick.dateTime.toISOString(), pos: tick.pos }));
}

function render(axis: xAxis): void {
  axis.beginPaint();
  axis.draw();
  axis.commitPaint();
}

describe('xAxis : plage de temps visible', () => {
  describe('sans plage (non-régression)', () => {
    it('garde les graduations et positions historiques', () => {
      const axis = makeAxis();
      axis.setData(makeObservation());
      render(axis);

      // 3 h / 5 = 36 min → pas de 30 min, graduations alignées de 06:00 à 09:00.
      const ticks = drawnTicks(axis);
      expect(ticks.map((tick) => tick.time)).toEqual([
        '2024-01-01T06:00:00.000Z',
        '2024-01-01T06:30:00.000Z',
        '2024-01-01T07:00:00.000Z',
        '2024-01-01T07:30:00.000Z',
        '2024-01-01T08:00:00.000Z',
        '2024-01-01T08:30:00.000Z',
        '2024-01-01T09:00:00.000Z',
      ]);
      const pxPerHalfHour = (TIME_END_X - AXIS_ORIGIN.x) / 6;
      ticks.forEach((tick, index) => {
        expect(tick.pos).toBeCloseTo(AXIS_ORIGIN.x + index * pxPerHalfHour, 6);
      });
      expect(axis.getPosFromDateTime(iso('2024-01-01T09:00:00Z'))).toBeCloseTo(TIME_END_X, 6);
      expect(axis.getVisibleTimeRange()).toBeNull();
      expect(axis.isTimeRangeActive()).toBe(false);
      expect(axis.getDataTimeBounds()).toEqual({
        start: iso('2024-01-01T06:00:00Z'),
        end: iso('2024-01-01T09:00:00Z'),
      });
    });

    it('donne le même axe avec null ou une plage couvrant toutes les données', () => {
      const reference = makeAxis();
      reference.setData(makeObservation());
      render(reference);

      for (const range of [
        null,
        { start: '2024-01-01T06:00:00Z', end: '2024-01-01T09:00:00Z' },
        { start: '2020-01-01T00:00:00Z', end: '2030-01-01T00:00:00Z' },
      ]) {
        const axis = makeAxis();
        axis.setVisibleTimeRange(range);
        axis.setData(makeObservation());
        render(axis);
        expect(drawnTicks(axis)).toEqual(drawnTicks(reference));
        expect(axis.getTickLabels()).toEqual(reference.getTickLabels());
        expect(axis.getVisibleTimeRange()).toBeNull();
      }
    });
  });

  describe('avec une plage', () => {
    it('recalcule bornes, graduations et conversions sur la plage', () => {
      const axis = makeAxis();
      axis.setData(makeObservation());
      const effective = axis.setVisibleTimeRange({
        start: iso('2024-01-01T07:00:00Z'),
        end: iso('2024-01-01T08:00:00Z'),
      });
      render(axis);

      expect(effective).toEqual({
        start: iso('2024-01-01T07:00:00Z'),
        end: iso('2024-01-01T08:00:00Z'),
      });
      expect(axis.isTimeRangeActive()).toBe(true);

      const ticks = drawnTicks(axis);
      expect(ticks[0]?.time).toBe('2024-01-01T07:00:00.000Z');
      expect(ticks[ticks.length - 1]?.time).toBe('2024-01-01T08:00:00.000Z');
      // 1 h / 5 = 12 min → pas de 10 min.
      expect(ticks).toHaveLength(7);
      for (const tick of ticks) {
        const ms = Date.parse(tick.time);
        expect(ms).toBeGreaterThanOrEqual(Date.parse('2024-01-01T07:00:00Z'));
        expect(ms).toBeLessThanOrEqual(Date.parse('2024-01-01T08:00:00Z'));
      }

      expect(axis.getPosFromDateTime(iso('2024-01-01T07:00:00Z'))).toBeCloseTo(AXIS_ORIGIN.x, 6);
      expect(axis.getPosFromDateTime(iso('2024-01-01T08:00:00Z'))).toBeCloseTo(TIME_END_X, 6);
      // Hors plage : à gauche de l'axe Y (découpé par le masque du monde).
      expect(axis.getPosFromDateTime(iso('2024-01-01T06:00:00Z'))).toBeLessThan(AXIS_ORIGIN.x);
      const mid = axis.getPosFromDateTime(iso('2024-01-01T07:30:00Z'));
      expect(axis.getDateTimeFromPos(mid).toISOString()).toBe('2024-01-01T07:30:00.000Z');
      expect(axis.getTimeEndPos()).toBeCloseTo(TIME_END_X, 6);
    });

    it('ramène une plage partiellement hors données dans les bornes', () => {
      const axis = makeAxis();
      axis.setData(makeObservation());
      expect(axis.setVisibleTimeRange({
        start: '2023-12-31T00:00:00Z',
        end: '2024-01-01T07:30:00Z',
      })).toEqual({ start: iso('2024-01-01T06:00:00Z'), end: iso('2024-01-01T07:30:00Z') });
    });

    it('refuse une plage nulle, inversée, invalide ou hors données', () => {
      const axis = makeAxis();
      axis.setData(makeObservation());
      for (const range of [
        { start: '2024-01-01T07:00:00Z', end: '2024-01-01T07:00:00Z' },
        { start: '2024-01-01T08:00:00Z', end: '2024-01-01T07:00:00Z' },
        { start: 'pas une date', end: '2024-01-01T07:00:00Z' },
        { start: '2025-01-01T00:00:00Z', end: '2025-02-01T00:00:00Z' },
      ]) {
        expect(axis.setVisibleTimeRange(range)).toBeNull();
        expect(axis.isTimeRangeActive()).toBe(false);
      }
    });

    it('applique une plage demandée avant les données, et la conserve au rechargement', () => {
      const axis = makeAxis();
      expect(axis.setVisibleTimeRange({
        start: '2024-01-01T07:00:00Z',
        end: '2024-01-01T08:00:00Z',
      })).toBeNull();
      axis.setData(makeObservation());
      expect(axis.getVisibleTimeRange()?.start.toISOString()).toBe('2024-01-01T07:00:00.000Z');
      axis.setData(makeObservation());
      expect(axis.getVisibleTimeRange()?.end.toISOString()).toBe('2024-01-01T08:00:00.000Z');
    });

    it('suspend la plage pour un export de toute la chronique sans la perdre', () => {
      const reference = makeAxis();
      reference.setData(makeObservation());
      render(reference);

      const axis = makeAxis();
      axis.setData(makeObservation());
      axis.setVisibleTimeRange({ start: '2024-01-01T07:00:00Z', end: '2024-01-01T08:00:00Z' });
      expect(axis.setTimeRangeSuspended(true)).toBe(true);
      render(axis);
      expect(axis.isTimeRangeActive()).toBe(false);
      expect(drawnTicks(axis)).toEqual(drawnTicks(reference));

      expect(axis.setTimeRangeSuspended(false)).toBe(true);
      render(axis);
      expect(axis.isTimeRangeActive()).toBe(true);
      expect(drawnTicks(axis)[0]?.time).toBe('2024-01-01T07:00:00.000Z');
    });

    it('fonctionne en mode chronomètre', () => {
      const axis = makeAxis();
      axis.setData(makeObservation(ObservationModeEnum.Chronometer));
      axis.setVisibleTimeRange({ start: '2024-01-01T06:30:00Z', end: '2024-01-01T07:30:00Z' });
      render(axis);
      expect(axis.getPosFromDateTime(iso('2024-01-01T06:30:00Z'))).toBeCloseTo(AXIS_ORIGIN.x, 6);
      expect(axis.getTickLabels().every((label) => typeof label === 'string')).toBe(true);
    });
  });
});

describe('clampTimeRangeToData', () => {
  const data = { startMs: 1000, endMs: 5000 };

  it('borne la plage et rejette les cas dégénérés', () => {
    expect(clampTimeRangeToData({ startMs: 2000, endMs: 3000 }, data)).toEqual({ startMs: 2000, endMs: 3000 });
    expect(clampTimeRangeToData({ startMs: 0, endMs: 3000 }, data)).toEqual({ startMs: 1000, endMs: 3000 });
    expect(clampTimeRangeToData({ startMs: 0, endMs: 9000 }, data)).toBeNull();
    expect(clampTimeRangeToData({ startMs: 3000, endMs: 3000 }, data)).toBeNull();
    expect(clampTimeRangeToData({ startMs: 6000, endMs: 9000 }, data)).toBeNull();
    expect(clampTimeRangeToData(null, data)).toBeNull();
    expect(clampTimeRangeToData({ startMs: 2000, endMs: 3000 }, null)).toBeNull();
    expect(clampTimeRangeToData({ startMs: 2000, endMs: 3000 }, { startMs: 1, endMs: 1 })).toBeNull();
  });

  it('convertit les entrées Date, chaîne ou nombre', () => {
    expect(toTimeRangeMs({ start: new Date(10), end: '1970-01-01T00:00:00.020Z' })).toEqual({ startMs: 10, endMs: 20 });
    expect(toTimeRangeMs({ start: 'x', end: 20 })).toBeNull();
    expect(toTimeRangeMs(null)).toBeNull();
  });
});

describe('computeWorldClipRect', () => {
  it('découpe de l’axe Y à la borne de fin, avec marge verticale', () => {
    expect(computeWorldClipRect(
      { bottomLeft: { x: 50, y: 400 }, topRight: { x: 720, y: 20 } },
      700,
      380,
    )).toEqual({ x: 50, y: -360, width: 650, height: 1140 });
  });

  it('refuse un rectangle vide ou non fini', () => {
    expect(computeWorldClipRect(
      { bottomLeft: { x: 50, y: 400 }, topRight: { x: 720, y: 20 } }, 50, 0,
    )).toBeNull();
    expect(computeWorldClipRect(
      { bottomLeft: { x: Number.NaN, y: 400 }, topRight: { x: 720, y: 20 } }, 700, 0,
    )).toBeNull();
  });
});
