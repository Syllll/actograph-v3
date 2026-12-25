/** Accrochage d'un ajustement quand la chronique n'affiche que les dates. */
import { createAdjustSnap } from './adjust-engine-binding';
import type { AdjustMark } from '@actograph/core';

const at = (iso: string) => Date.parse(iso);
const mark = (iso: string) => ({ categoryId: 'autre', atMs: at(iso) }) as AdjustMark;
const snap = createAdjustSnap(() => ({ timeKind: 'date', timeZone: 'UTC', durationOrigin: null }));
const bounds = { msPerPixel: 60_000, min: at('2026-01-01T00:00:00Z'), max: at('2026-01-31T00:00:00Z') };

it('un relevé daté au jour reste à midi', () => {
  const fromMs = at('2026-01-05T12:00:00Z');
  expect(snap(at('2026-01-08T17:42:10Z'), { ...bounds, fromMs }, 'a', [])).toBe(at('2026-01-08T12:00:00Z'));
});

it('un relevé pris à une heure réelle garde une heure', () => {
  const fromMs = at('2026-01-05T09:31:00Z');
  expect(snap(at('2026-01-05T09:42:10Z'), { ...bounds, fromMs }, 'a', [])).toBe(at('2026-01-05T09:42:00Z'));
});

it('sans relevé déplacé, suit les relevés de la chronique', () => {
  const ms = at('2026-01-08T17:42:10Z');
  expect(snap(ms, bounds, 'a', [mark('2026-01-05T12:00:00Z')])).toBe(at('2026-01-08T12:00:00Z'));
  expect(snap(ms, bounds, 'a', [mark('2026-01-05T09:31:00Z')])).toBe(at('2026-01-08T17:42:00Z'));
});
