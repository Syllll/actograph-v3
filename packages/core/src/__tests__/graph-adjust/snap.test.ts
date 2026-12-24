import { snapAdjustTime, type SnapAdjustTimeOptions } from '../../graph-adjust';

const base: SnapAdjustTimeOptions = {
  msPerPixel: 1, dateOnly: false, magnets: [], magnetPx: 6, min: -Infinity, max: Infinity, timeZone: 'UTC',
};
const T0 = Date.parse('2026-12-24T10:00:00.000Z');
const snap = (offsetMs: number, options: Partial<SnapAdjustTimeOptions>) =>
  snapAdjustTime(T0 + offsetMs, { ...base, ...options }) - T0;

describe('snapAdjustTime', () => {
  it.each([
    [0.2, 1234.4, 1234],
    [1, 1234, 1234],
    [9.9, 1234, 1234],
    [10, 1234, 1230],
    [150, 1260, 1300],
    [1000, 1600, 2000],
    [5000, 12_600, 15_000],
    [12_000, 12_600, 10_000],
    [59_999, 44_000, 30_000],
    [60_000, 44_000, 60_000],
    [3_600_000, 5_500_000, 7_200_000],
    [Number.NaN, 1234, 1234],
  ])('%d ms par pixel : %d → %d', (msPerPixel, offset, expected) => {
    expect(snap(offset, { msPerPixel })).toBe(expected);
  });

  it('les pas partent de zéro en durées, et de l’heure du fuseau en dates', () => {
    expect(snap(1700, { msPerPixel: 1000, originMs: T0 + 300 })).toBe(1300);
    const day = 24 * 3_600_000;
    expect(new Date(snapAdjustTime(T0, { ...base, msPerPixel: day, timeZone: 'Europe/Paris' })).toISOString())
      .toBe('2026-12-23T23:00:00.000Z');
    expect(new Date(snapAdjustTime(T0, { ...base, msPerPixel: 3_600_000, timeZone: 'Asia/Kolkata' })).toISOString())
      .toBe('2026-12-24T10:30:00.000Z');
  });

  it('l’aimant le plus proche l’emporte, s’il est à portée et dans les bornes', () => {
    const options = { msPerPixel: 100, magnets: [T0 + 1111, T0 + 1555, T0 + 5000] };
    expect(snap(1300, options)).toBe(1111);
    expect(snap(1400, options)).toBe(1555);
    expect(snap(2155, options)).toBe(1555);
    expect(snap(2160, options)).toBe(2200);
    expect(snap(1300, { ...options, min: T0 + 1200 })).toBe(1555);
    expect(snap(1300, { ...options, min: T0 + 1200, max: T0 + 1500 })).toBe(1300);
  });

  it('dates seules : midi du jour civil, dans le fuseau de la chronique', () => {
    const iso = (text: string, timeZone: string, extra = {}) => new Date(snapAdjustTime(Date.parse(text), {
      ...base, msPerPixel: 3_600_000, dateOnly: true, timeZone, ...extra,
    })).toISOString();
    expect(iso('2026-07-01T22:30:00.000Z', 'Europe/Paris')).toBe('2026-07-02T10:00:00.000Z');
    expect(iso('2026-07-01T21:30:00.000Z', 'Europe/Paris')).toBe('2026-07-01T10:00:00.000Z');
    expect(iso('2026-07-01T22:30:00.000Z', 'UTC')).toBe('2026-07-01T12:00:00.000Z');
    // Un relevé d'une autre catégorie qui n'est pas à midi n'attire pas.
    expect(iso('2026-07-01T22:30:00.000Z', 'UTC', { magnets: [Date.parse('2026-07-02T01:00:00.000Z')] }))
      .toBe('2026-07-01T12:00:00.000Z');
  });

  it('dates seules : le jour permis le plus proche, sinon l’instant de départ', () => {
    const noon = (day: number) => Date.UTC(2026, 6, day, 12);
    const snapDay = (ms: number, min: number, max: number, extra: Partial<SnapAdjustTimeOptions> = {}) =>
      snapAdjustTime(ms, { ...base, msPerPixel: 3_600_000, dateOnly: true, min, max, ...extra });
    // Voisins le 1er et le 5 : du 2 au 4.
    const [min, max] = [noon(1) + 1, noon(5) - 1];
    expect(snapDay(noon(1) - 3_600_000, min, max)).toBe(noon(2));
    expect(snapDay(noon(1) + 3_600_000, min, max)).toBe(noon(2));
    expect(snapDay(noon(9), min, max)).toBe(noon(4));
    expect(snapDay(noon(5) - 3_600_000, min, max)).toBe(noon(4));
    expect(snapDay(noon(3) + 5, min, max)).toBe(noon(3));
    const [from, low, high] = [noon(1) + 5000, noon(1) + 1, noon(2) - 1];
    expect(snapDay(noon(1) + 9000, low, high, { fromMs: from })).toBe(from);
  });

  it('le résultat reste dans les bornes', () => {
    expect(snap(1600, { msPerPixel: 1000, max: T0 + 1999 })).toBe(1999);
    expect(snap(1400, { msPerPixel: 1000, min: T0 + 1001 })).toBe(1001);
    expect(snap(0, { dateOnly: true, min: T0, max: T0 })).toBe(0);
  });
});
