import { DateModeEnum, License } from './license.entity';

/** Jour local décalé, tel que SQLite le rend : « AAAA-MM-JJ ». */
function day(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(
    date.getDate(),
  )}`;
}

function license(values: Record<string, unknown>): License {
  return Object.assign(new License(), {
    hasTimeLimit: true,
    dateMode: DateModeEnum.Date,
    startDate: day(-30),
    endDate: day(30),
    duration: null,
    ...values,
  });
}

describe('License.isValid', () => {
  test.each([
    ['en cours', { endDate: day(30) }, true],
    ['le dernier jour', { endDate: day(0) }, true],
    ['expirée la veille', { endDate: day(-1) }, false],
    ['pas encore commencée', { startDate: day(1) }, false],
    ['commencée aujourd’hui', { startDate: day(0) }, true],
  ])('dates relues de SQLite : %s', (_name, values, valid) => {
    expect(license(values).isValid().valid).toBe(valid);
  });

  test('durée comptée depuis un début relu de SQLite', () => {
    const duration = { dateMode: DateModeEnum.Duration, endDate: null };
    expect(license({ ...duration, duration: 31 }).isValid().valid).toBe(true);
    expect(license({ ...duration, duration: 29 }).isValid().valid).toBe(false);
  });

  test('vraies dates, comme dans la réponse du site', () => {
    const now = Date.now();
    const at = (days: number) => new Date(now + days * 86_400_000);
    expect(license({ startDate: at(-1), endDate: at(1) }).isValid().valid).toBe(
      true,
    );
    expect(
      license({ startDate: at(-2), endDate: at(-1) }).isValid().valid,
    ).toBe(false);
  });

  test('sans limite de durée, les dates ne comptent pas', () => {
    expect(
      license({ hasTimeLimit: false, endDate: day(-300) }).isValid().valid,
    ).toBe(true);
  });

  test('ne modifie pas la licence', () => {
    const value = license({});
    const before = { ...value };
    value.isValid();
    expect({ ...value }).toEqual(before);
  });
});
