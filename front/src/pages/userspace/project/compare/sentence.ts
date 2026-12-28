import {
  projectName,
  type ProjectGap,
  type ProjectGapSide,
  type ProjectKind,
} from '@actograph/core';
import en from 'src/i18n/en-US/compare';
import fr from 'src/i18n/fr/compare';

type Translate = (
  key: string,
  params: Record<string, unknown>,
  plural: number
) => string;
/** What separates the groups: the user draws the conclusion. */
export interface Landmark {
  text: string;
  /** One line for each pair of groups whose values do not mix. */
  lines: string[];
  /** Too many pairs to list: the lines of each group instead. */
  groups?: { text: string; lines: string[] }[];
}
/** Beyond, pairs are listed group by group. */
const MAX_PAIRS = 10;

/** Names ActoGraph gives to groups, whatever the language they were created in. */
const names = (key: 'before' | 'after' | 'morning' | 'afternoon' | 'evening') =>
  [fr, en].map((texts) => projectName(texts[key]));
const KNOWN = {
  Before: names('before'),
  After: names('after'),
  Morning: names('morning'),
  Afternoon: names('afternoon'),
  Evening: names('evening'),
};
/** Clear only when the user compares before and after a change. */
const WITH_SHORT = {
  ...KNOWN,
  Before: [...KNOWN.Before, 'avant', 'before'],
  After: [...KNOWN.After, 'après', 'after'].map(projectName),
};
const DAYS = [0, 1, 2, 3, 4, 5, 6].map(
  (d) => (locale: string) =>
    new Date(Date.UTC(2024, 0, 1 + d)).toLocaleDateString(locale, {
      weekday: 'long',
      timeZone: 'UTC',
    })
);

/** Writes the figures of a comparison, in the language of the application. */
export function comparisonWriter(t: Translate, locale: string) {
  const say = (key: string, params = {}, plural = 1) =>
    t('compare.' + key, params, plural);
  const list = (items: string[]) =>
    new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(
      items
    );
  const number = (v: number, digits = 0) =>
    v.toLocaleString(locale, { maximumFractionDigits: digits });
  // Exact values are compared, only the display is rounded. What happened a little
  // is never written 0: no figure then.
  const least = (discrete: boolean) => (discrete ? 0.05 : 0.5);
  const figure = (v: number, discrete: boolean) =>
    v > 0 && v < least(discrete) ? '' : number(v, discrete && v < 3 ? 1 : 0);
  const under = (discrete: boolean) =>
    say(discrete ? 'underTimes' : 'under', { v: number(0.1, 1) });
  const unit = (text: string, discrete: boolean) =>
    say(discrete ? 'times' : 'percent', { v: text }, text === '1' ? 1 : 2);
  const single = (v: number, discrete: boolean) => {
    const text = figure(v, discrete);
    return text ? unit(text, discrete) : under(discrete);
  };
  /** "55 à 57 %", "jusqu’à 5 %", or one figure when both are written the same. */
  function span(values: number[], discrete: boolean) {
    const [min, max] = [Math.min(...values), Math.max(...values)];
    const [a, b] = [figure(min, discrete), figure(max, discrete)];
    if (a === b) return single(max, discrete);
    if (a && b) return unit(say('to', { a, b }), discrete);
    // Zero is exact. Something above it that is too small to write is not zero.
    return a
      ? say('to', { a, b: under(discrete) })
      : say('upTo', { v: single(max, discrete) });
  }
  const full = (text: string, discrete: boolean) =>
    say(discrete ? 'perHour' : 'ofTime', { v: text });

  // The names ActoGraph gives are written inside the sentence. Any other name is
  // quoted, so that the sentence stays correct whatever it is.
  function place(name: string, first: boolean, kind: ProjectKind) {
    const start = first ? 'in' : 'other',
      own = projectName(name);
    const known = kind === 'avant' ? WITH_SHORT : KNOWN;
    const form = Object.entries(known).find(([, list]) =>
      list.includes(own)
    )?.[0];
    if (form) return say(start + form);
    const day = DAYS.find((d) =>
      ['fr', 'en-US'].some((l) => projectName(d(l)) === own)
    );
    return day
      ? say(start + 'Day', { day: day(locale) })
      : say(start + 'Group', { name });
  }

  const values = (side: ProjectGapSide) => side.values.map((v) => v.value);
  const sideOf = (side: ProjectGapSide, discrete: boolean) =>
    span(values(side), discrete);
  const never = (side: ProjectGapSide) => side.max === 0;

  /** The figures of the observable the user chose, every chronicle included. With two
   * groups: "Après le changement, « Assis » occupe 55 à 57 % du temps, contre 4 à 6 %
   * avant." With more, the range, and the figures of each group are listed below. */
  function sentence(
    { discrete, sides }: ProjectGap,
    kind: ProjectKind,
    code: string
  ) {
    if (!sides.length) return '';
    if (sides.every(never)) return say('sayNeverAll', { code });
    const form = discrete ? 'Rate' : 'Share';
    if (sides.length > 2 || sides.some((s) => s.key === null))
      return say('saySpread' + form, {
        code,
        a: span(sides.flatMap(values), discrete),
      });
    // "After" is read against "before". Elsewhere the order of the groups is kept.
    const [first, other] = kind === 'avant' ? [...sides].reverse() : sides;
    const where = place(first.name ?? '', true, kind);
    const a = sideOf(first, discrete);
    if (!other)
      return never(first)
        ? say('sayNeverAll', { code })
        : say('sayOne' + form, { code, where, a });
    const b = sideOf(other, discrete);
    const params = { code, where, other: place(other.name ?? '', false, kind) };
    if (never(first))
      return say('sayNever', { ...params, b: full(b, discrete) });
    if (never(other)) return say('sayOnly' + form, { ...params, a });
    return a === b
      ? say('saySame' + form, { ...params, a })
      : say('say' + form, { ...params, a, b });
  }

  /** What the values of the groups allow to say, and nothing more. `nameOf` names a
   * chronicle: every accepted exception is given with its value. */
  function landmark(
    gap: ProjectGap,
    nameOf: (id: number) => string
  ): Landmark | null {
    const { sides, status, crossing, discrete } = gap;
    if (sides.length < 2) return null;
    const two = sides.length === 2;
    if (status === 'few') return { text: say('markFew'), lines: [] };
    if (status === 'flat')
      return {
        text: say(two ? (crossing ? 'markMixed' : 'markClose') : 'markNoPair'),
        lines: [],
      };
    const all = sides.flatMap((s) => s.values);
    const named = (ids: number[]) =>
      list(
        ids.map((id) =>
          say('exception', {
            name: nameOf(id),
            v: single(
              all.find((v) => v.observationId === id)?.value ?? 0,
              discrete
            ),
          })
        )
      );
    if (two) {
      const [{ high, low, exceptions }] = gap.pairs;
      const kept = (side: ProjectGapSide) =>
        side.values.flatMap((v) =>
          exceptions.includes(v.observationId) ? [] : [v.value]
        );
      const params = {
        a: high.name,
        b: low.name,
        low: single(Math.min(...kept(high)), discrete),
        high: single(Math.max(...kept(low)), discrete),
        names: named(exceptions),
      };
      return {
        text: say(exceptions.length ? 'markAlmost' : 'markApart', params),
        lines: [],
      };
    }
    // In the order of the groups, not from the widest gap.
    const pairs = gap.pairs
      .map(({ high, low, exceptions }) => {
        const ends = [sides.indexOf(high), sides.indexOf(low)].sort(
          (x, y) => x - y
        );
        const pair = say('markPair', { a: high.name, b: low.name });
        const but = exceptions.length
          ? '. ' + say('exceptFor', { names: named(exceptions) })
          : '';
        return { ends, text: pair + but };
      })
      .sort((x, y) => x.ends[0] - y.ends[0] || x.ends[1] - y.ends[1]);
    if (pairs.length > MAX_PAIRS)
      return {
        text: say('markGroups'),
        lines: [],
        groups: sides.flatMap(({ name }, i) => {
          const lines = pairs
            .filter((p) => p.ends.includes(i))
            .map((p) => p.text);
          const n = lines.length;
          return n ? [{ text: say('markGroup', { name, n }, n), lines }] : [];
        }),
      };
    return {
      text: say('markPairs', { n: pairs.length }, pairs.length),
      lines: pairs.map((p) => p.text),
    };
  }

  return {
    sentence,
    landmark,
    list,
    span: (side: ProjectGapSide, discrete: boolean) =>
      span(values(side), discrete),
    /** One value: "32 %", "5 fois". */
    single,
    /** With what it is a share of: "4 à 6 % du temps", "5 à 7 fois par heure". */
    spanOf: (side: ProjectGapSide, discrete: boolean) =>
      full(span(values(side), discrete), discrete),
    valueOf: (v: number, discrete: boolean) =>
      full(single(v, discrete), discrete),
    /** Agreement of two observers. Never "100 %" when they differ somewhere. */
    agreement: (po: number) =>
      po < 1 && po >= 0.995 ? say('over') : single(po * 100, false),
  };
}
export type ComparisonWriter = ReturnType<typeof comparisonWriter>;
