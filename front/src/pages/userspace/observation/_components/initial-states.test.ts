import { ReadingTypeEnum } from '@actograph/core';
import { needsInitialState } from './initial-states';

const at = (seconds: number) => new Date(1_800_000_000_000 + seconds * 1000);
const data = (name: string, seconds: number) => ({ type: ReadingTypeEnum.DATA, name, dateTime: at(seconds) });
const place = [{ name: 'Bureau' }, { name: 'Atelier' }];
const start = { type: ReadingTypeEnum.START, name: 'Début', dateTime: at(0) };

it('pose l’état initial au premier démarrage', () => {
  expect(needsInitialState([start], place, +at(0))).toBe(true);
  expect(needsInitialState([start, data('Assis', 0)], place, +at(0))).toBe(true);
});

it('n’ajoute rien à la reprise, même si l’état a changé depuis le début', () => {
  const session = [start, data('Atelier', 0), data('Bureau', 2),
    { type: ReadingTypeEnum.PAUSE_START, name: 'Pause', dateTime: at(5) }];
  expect(needsInitialState(session, place, +at(0))).toBe(false);
  // État initial supprimé à la main : il ne revient pas.
  expect(needsInitialState([start, data('Bureau', 2)], place, +at(0))).toBe(false);
});

it('pose un nouvel état initial pour un nouveau Début', () => {
  expect(needsInitialState([start, data('Atelier', 0), data('Bureau', 2)], place, +at(60))).toBe(true);
});
