import { ReadingTypeEnum } from '../../enums';
import { assignSortOrders, mergeOrders, type OrderedReading } from '../../utils/simultaneous-order';

const { DATA, STOP } = ReadingTypeEnum;
const stored = (key: string, sortOrder: number | null, id: number, type = DATA): OrderedReading =>
  ({ key, type, current: { sortOrder, id } });
const placed = (key: string): OrderedReading => ({ key, type: DATA, current: null });
const assign = (...readings: OrderedReading[]) => Object.fromEntries(assignSortOrders(readings));

describe('assignSortOrders', () => {
  it('n’écrit rien quand l’ordre est déjà le bon', () => {
    expect(assign(stored('a', null, 2), stored('b', null, 3), stored('c', 7, 1))).toEqual({});
  });

  it('place un relevé avant, entre et après les autres, sans déplacer ceux qui conviennent', () => {
    expect(assign(placed('x'), stored('a', 5, 1), stored('b', 6, 2))).toEqual({ x: 4 });
    expect(assign(placed('x'), stored('a', 0, 1), stored('b', 1, 2))).toEqual({ x: 0, a: 1, b: 2 });
    expect(assign(stored('a', 5, 1), placed('x'), stored('b', 6, 2))).toEqual({ x: 6, b: 7 });
    expect(assign(stored('a', 5, 1), stored('b', 6, 2), placed('x'))).toEqual({ x: 7 });
    expect(assign(placed('x'), placed('y'))).toEqual({ x: 0, y: 1 });
  });

  it('écrit le rang de ceux que l’interface laisserait passer derrière', () => {
    expect(assign(stored('a', null, 2), placed('x'), stored('b', null, 9))).toEqual({ a: 2, x: 3 });
    expect(assign(stored('s', 4, 1, STOP), stored('a', 5, 2), placed('x'))).toEqual({ a: 5, x: 6 });
  });
});

it('mergeOrders : un relevé inconnu reste après celui qu’il suit', () => {
  expect(mergeOrders(['x', 'gone', 'a', 'b'], ['new', 'a', 'after-a', 'b', 'x'])).toEqual(['new', 'x', 'a', 'after-a', 'b']);
});
