import { easterSundayUtc, seasonalDecoration } from '../../utils/seasonal-decoration';

const on = (year: number, month: number, day: number) =>
  seasonalDecoration(new Date(year, month - 1, day, 12));

describe('easterSundayUtc', () => {
  it.each([
    [2024, '2024-03-31'],
    [2025, '2025-04-20'],
    [2026, '2026-04-05'],
    [2027, '2027-03-28'],
    [2038, '2038-04-25'],
    [2285, '2285-03-22'],
  ])('gives Easter %i', (year, expected) => {
    expect(new Date(easterSundayUtc(year)).toISOString().slice(0, 10)).toBe(expected);
  });
});

describe('seasonalDecoration', () => {
  it.each([
    [2026, 12, 9, null],
    [2026, 12, 10, 'christmas'],
    [2026, 12, 25, 'christmas'],
    [2026, 12, 30, 'christmas'],
    [2026, 12, 31, 'new-year'],
    [2027, 1, 5, 'new-year'],
    [2027, 1, 6, null],
    [2027, 3, 20, null],
    [2027, 3, 21, 'easter'],
    [2027, 3, 29, 'easter'],
    [2027, 3, 30, null],
    [2026, 7, 14, null],
    [2026, 10, 24, null],
    [2026, 10, 25, 'halloween'],
    [2026, 10, 31, 'halloween'],
    [2026, 11, 1, null],
  ])('on %i-%i-%i is %s', (year, month, day, expected) => {
    expect(on(year, month, day)).toBe(expected);
  });

  it('follows the local day, whatever the hour', () => {
    expect(seasonalDecoration(new Date(2026, 11, 31, 0, 0))).toBe('new-year');
    expect(seasonalDecoration(new Date(2026, 11, 30, 23, 59))).toBe('christmas');
  });
});
