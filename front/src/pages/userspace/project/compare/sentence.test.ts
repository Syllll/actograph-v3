import type { ProjectGap, ProjectGapSide } from '@actograph/core';
import { createI18n } from 'vue-i18n';
import en from 'src/i18n/en-US/compare';
import fr from 'src/i18n/fr/compare';
import enProjects from 'src/i18n/en-US/projects';
import frProjects from 'src/i18n/fr/projects';
import { comparisonWriter } from './sentence';

const i18n = createI18n({
  legacy: false,
  locale: 'fr',
  messages: { fr: { compare: fr }, 'en-US': { compare: en } },
});
const writer = (locale: 'fr' | 'en-US') =>
  comparisonWriter(
    (key, params, plural) => i18n.global.t(key, params, { locale, plural }),
    locale
  );
const [F, E] = [writer('fr'), writer('en-US')];
/** No-break spaces are checked once, below. */
const plain = (text?: string) => text?.replace(/[\u00a0\u202f]/g, ' ');

let id = 0;
const side = (name: string | null, ...values: number[]): ProjectGapSide => ({
  key: name,
  name,
  values: values.map((value) => ({ observationId: ++id, value })),
  min: Math.min(...values),
  max: Math.max(...values),
  mean: 0,
});
const gap = (
  sides: ProjectGapSide[],
  more: Partial<ProjectGap> = {}
): ProjectGap => ({
  category: 'cc1',
  code: 'oc1',
  discrete: false,
  sides,
  status: 'few',
  crossing: false,
  pairs: [],
  ...more,
});
beforeEach(() => (id = 0));

it('reads what comes after against what came before', () => {
  const g = gap([
    side('Avant le changement', 4, 5.6),
    side('Après le changement', 55, 57),
  ]);
  expect(plain(F.sentence(g, 'avant', 'Assis'))).toBe(
    'Après le changement, « Assis » occupe 55 à 57 % du temps, contre 4 à 6 % avant.'
  );
  const e = gap([
    side('Before the change', 4, 5.6),
    side('After the change', 55, 57),
  ]);
  expect(E.sentence(e, 'avant', 'Assis')).toBe(
    'After the change, “Assis” takes up 55 to 57% of the time, compared with 4 to 6% before.'
  );
});
it('keeps the order of the other groups and quotes the names the user wrote', () => {
  const g = gap([side('Poste A', 1, 1), side('Poste B', 5, 7)], {
    discrete: true,
  });
  expect(plain(F.sentence(g, 'lieux', 'Appel'))).toBe(
    'Pour « Poste A », « Appel » arrive 1 fois par heure, contre 5 à 7 fois pour « Poste B ».'
  );
  expect(E.sentence(g, 'lieux', 'Appel')).toBe(
    'For “Poste A”, “Appel” happens once per hour, compared with 5 to 7 times for “Poste B”.'
  );
  expect(
    plain(
      F.sentence(gap([side('Lundi', 10), side('Matin', 20)]), 'moment', 'Assis')
    )
  ).toBe('Le lundi, « Assis » occupe 10 % du temps, contre 20 % le matin.');
});
it('gives the whole range beyond two groups, or for chronicles without a group', () => {
  const g = gap([side('A', 10), side('B', 20), side('C', 44)]);
  expect(plain(F.sentence(g, 'lieux', 'Assis'))).toBe(
    'Selon la chronique, « Assis » occupe 10 à 44 % du temps.'
  );
  expect(E.sentence(gap([side(null, 10, 20)]), 'none', 'Assis')).toBe(
    'Depending on the chronicle, “Assis” takes up 10 to 20% of the time.'
  );
});
it('says never only for an exact zero', () => {
  const never = gap([side('Avant', 5, 7), side('Après le changement', 0, 0)]);
  expect(plain(F.sentence(never, 'avant', 'Assis'))).toContain(
    '« Assis » n’a jamais été noté'
  );
  expect(
    plain(F.sentence(gap([side('A', 0), side('B', 0)]), 'lieux', 'Assis'))
  ).toBe('« Assis » n’a jamais été noté dans ces groupes.');
  expect(F.sentence(gap([]), 'lieux', 'Assis')).toBe('');
  expect(plain(F.valueOf(0.01, true))).toBe('moins de 0,1 fois par heure');
  expect(E.valueOf(0.01, true)).toBe('less than 0.1 times per hour');
});
describe('the figures of a group', () => {
  // Values, French share, English share, French rate, English rate.
  const nothing = [
    [[0], '0 %', '0%', '0 fois', '0 times'],
    [[0, 0], '0 %', '0%', '0 fois', '0 times'],
  ] as const;
  const shares = [
    [[0, 0.3], '0 à moins de 1 %', '0 to less than 1%'],
    [[0.2, 0.3], 'moins de 1 %', 'less than 1%'],
    [[0.3], 'moins de 1 %', 'less than 1%'],
    [[0.3, 5], 'jusqu’à 5 %', 'at most 5%'],
    [[0.3, 0.6], 'jusqu’à 1 %', 'at most 1%'],
    [[0, 0.3, 5], '0 à 5 %', '0 to 5%'],
    [[0, 5], '0 à 5 %', '0 to 5%'],
    [[0.5, 1.4], '1 %', '1%'],
    [[20, 20], '20 %', '20%'],
    [[40.1, 40.3], '40 %', '40%'],
    [[5.4, 5.6], '5 à 6 %', '5 to 6%'],
    [[0, 100], '0 à 100 %', '0 to 100%'],
  ] as const;
  const rates = [
    [[0, 0.01], '0 à moins de 0,1 fois', '0 to less than 0.1 times'],
    [[0.01, 0.02], 'moins de 0,1 fois', 'less than 0.1 times'],
    [[0.01, 5], 'jusqu’à 5 fois', 'at most 5 times'],
    [[0.01, 1], 'jusqu’à 1 fois', 'at most once'],
    [[0, 1], '0 à 1 fois', '0 to 1 times'],
    [[1, 1], '1 fois', 'once'],
    [[1.26, 12.4], '1,3 à 12 fois', '1.3 to 12 times'],
    [[4.6, 5.4], '5 fois', '5 times'],
    [[1234, 5678], '1 234 à 5 678 fois', '1,234 to 5,678 times'],
  ] as const;
  const check = (
    discrete: boolean,
    values: readonly number[],
    french: string,
    english: string
  ) => {
    const group = side('A', ...values);
    const texts = [F, E].flatMap((w) => [
      w.span(group, discrete),
      w.spanOf(group, discrete),
    ]);
    expect(texts.map(plain)).toEqual([
      french,
      french + (discrete ? ' par heure' : ' du temps'),
      english,
      english + (discrete ? ' per hour' : ' of the time'),
    ]);
    for (const w of [F, E])
      for (const other of [side('B', 50), side('B', 0), side('B', ...values)])
        for (const sides of [
          [group, other],
          [other, group],
          [group],
          [group, other, other],
        ])
          expect(
            w.sentence(gap(sides, { discrete }), 'lieux', 'Assis')
          ).not.toMatch(/\s\s|undefined|NaN|\{|\|/);
  };
  it.each(nothing)('%j: nothing', (values, a, b, c, d) => {
    check(false, values, a, b);
    check(true, values, c, d);
  });
  it.each(shares)('%j: a share of the time', (values, a, b) =>
    check(false, values, a, b)
  );
  it.each(rates)('%j: times per hour', (values, a, b) =>
    check(true, values, a, b)
  );
});
it('says the same, or never for the second group, instead of repeating or inventing a figure', () => {
  const say = (a: number[], b: number[], w = F, discrete = false) =>
    plain(
      w.sentence(
        gap([side('A', ...a), side('B', ...b)], { discrete }),
        'lieux',
        'Assis'
      )
    );
  expect(say([20, 20.2], [19.8, 20.4])).toBe(
    'Pour « A », « Assis » occupe 20 % du temps, comme pour « B ».'
  );
  expect(say([20], [20], E)).toBe(
    'For “A”, “Assis” takes up 20% of the time, the same as for “B”.'
  );
  expect(say([5], [5], F, true)).toBe(
    'Pour « A », « Assis » arrive 5 fois par heure, comme pour « B ».'
  );
  expect(say([5], [0, 0])).toBe(
    'Pour « A », « Assis » occupe 5 % du temps, mais n’a jamais été noté pour « B ».'
  );
  expect(say([5], [0], E)).toBe(
    'For “A”, “Assis” takes up 5% of the time, but was never recorded for “B”.'
  );
  expect(say([1], [0], E, true)).toBe(
    'For “A”, “Assis” happens once per hour, but was never recorded for “B”.'
  );
  expect(say([0], [5])).toBe(
    'Pour « A », « Assis » n’a jamais été noté, contre 5 % du temps pour « B ».'
  );
  expect(say([0, 0.3], [5])).toBe(
    'Pour « A », « Assis » occupe 0 à moins de 1 % du temps, contre 5 % pour « B ».'
  );
});
it.each([
  ['Avant', 'Après'],
  ['Before', 'After'],
  ['Avant le changement', 'Après le changement'],
  ['Before the change', 'After the change'],
])(
  'reads « %s » and « %s » as a before and an after, in any language',
  (before, after) => {
    const g = gap([side(before, 5), side(after, 55)]);
    expect(plain(F.sentence(g, 'avant', 'Assis'))).toBe(
      'Après le changement, « Assis » occupe 55 % du temps, contre 5 % avant.'
    );
    expect(E.sentence(g, 'avant', 'Assis')).toBe(
      'After the change, “Assis” takes up 55% of the time, compared with 5% before.'
    );
  }
);
it('quotes short names when nothing says there was a change', () => {
  expect(
    plain(
      F.sentence(gap([side('Avant', 5), side('Après', 55)]), 'other', 'Assis')
    )
  ).toBe(
    'Pour « Avant », « Assis » occupe 5 % du temps, contre 55 % pour « Après ».'
  );
});
it('says what separates two groups with their values, and names every exception', () => {
  const low = side('Avant', 5, 6, 41),
    high = side('Après', 50, 51, 52);
  const name = (n: number) => 'Chronique ' + n;
  const of = (more: Partial<ProjectGap>, sides = [low, high], w = F) =>
    plain(w.landmark(gap(sides, more), name)?.text);
  const pair = { high, low, distance: 9, exceptions: [] as number[] };
  const clear = (exceptions: number[] = []) => ({
    status: 'clear' as const,
    pairs: [{ ...pair, exceptions }],
  });
  expect(of(clear())).toBe(
    'La valeur la plus basse de « Après » (50 %) dépasse la plus haute de « Avant » (41 %).'
  );
  expect(of(clear([3]))).toBe(
    'Sans compter « Chronique 3 » (41 %), la valeur la plus basse de « Après » (50 %) dépasse la plus haute de « Avant » (6 %).'
  );
  expect(of(clear(), undefined, E)).toBe(
    'The lowest value of “Après” (50%) is above the highest value of “Avant” (41%).'
  );
  expect(of({ status: 'flat', crossing: true })).toBe(plain(fr.markMixed));
  expect(of({ status: 'flat' })).toBe(plain(fr.markClose));
  expect(of({ status: 'few' })).toBe(plain(fr.markFew));
  expect(of({}, [low])).toBeUndefined();
});
it('lists the pairs of many groups in the order of the groups, not of the gaps', () => {
  const [a, b, c] = [
    side('A', 1, 2, 3),
    side('B', 20, 21, 22),
    side('C', 60, 61, 62),
  ];
  const pairs = [
    { high: c, low: a, distance: 57, exceptions: [] },
    { high: c, low: b, distance: 38, exceptions: [] },
    { high: b, low: a, distance: 17, exceptions: [] },
  ];
  const mark = E.landmark(gap([a, b, c], { status: 'clear', pairs }), String);
  expect(mark?.text).toContain('3 pairs');
  expect(mark?.lines).toEqual([
    '“B” above “A”',
    '“C” above “A”',
    '“C” above “B”',
  ]);
  expect(E.landmark(gap([a, b, c], { status: 'flat' }), String)?.text).toBe(
    en.markNoPair
  );
});
it('groups the pairs by group beyond ten', () => {
  const sides = Array.from({ length: 20 }, (_, i) =>
    side('G' + i, i * 4, i * 4, i * 4)
  );
  const pairs = sides.flatMap((high, i) =>
    sides
      .slice(0, i)
      .map((low) => ({ high, low, distance: 4, exceptions: [] as number[] }))
  );
  const mark = F.landmark(gap(sides, { status: 'clear', pairs }), String);
  expect(mark?.lines).toEqual([]);
  expect(mark?.groups).toHaveLength(20);
  expect(plain(mark?.groups?.[1].text)).toBe(
    '« G1 » : valeurs séparées de celles de 19 groupes'
  );
  expect(mark?.groups?.[1].lines.slice(0, 2).map(plain)).toEqual([
    '« G1 » au-dessus de « G0 »',
    '« G2 » au-dessus de « G1 »',
  ]);
  expect(
    F.landmark(
      gap(sides.slice(0, 5), { status: 'clear', pairs: pairs.slice(0, 10) }),
      String
    )?.lines
  ).toHaveLength(10);
});
it('never says 100 % when two observers differ somewhere', () => {
  expect(plain(F.agreement(0.9999))).toBe('plus de 99 %');
  expect(plain(F.agreement(1))).toBe('100 %');
  expect(E.agreement(0.82)).toBe('82%');
});
it('has the same texts in both languages, with French spacing', () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
  expect(Object.values(en).join()).not.toMatch(/\bnoted\b|landmark|\bmix\b/);
  const wrong = Object.values(fr).filter((x) => /(« | »| [:?!;%])/.test(x));
  expect(wrong).toEqual([]);
});

it('names the choice of the creation window as it is written there', () => {
  for (const [compare, projects] of [
    [fr, frProjects],
    [en, enProjects],
  ])
    for (const key of ['noSecond', 'noSecondNone'] as const)
      expect((projects as typeof frProjects)[key]).toContain((compare as typeof fr).duo);
});
