import { sumTargetCategoryOccurrences } from '../conditional-statistics.utils';

describe('conditional-statistics.utils', () => {
  it('sums onCount across target category observables', () => {
    expect(
      sumTargetCategoryOccurrences([
        { onCount: 2 },
        { onCount: 3 },
        { onCount: 0 },
      ]),
    ).toBe(5);
  });
});
