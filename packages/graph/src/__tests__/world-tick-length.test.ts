import {
  AXIS_FRIEZE_TICK_LENGTH,
  AXIS_LABEL_OFFSET,
  AXIS_TICK_LENGTH,
  worldLabelOffsetForStretch,
  worldTickLengthForStretch,
} from '../utils/tick-stretch.utils';

describe('worldTickLengthForStretch', () => {
  it('keeps the base length at stretch 1', () => {
    expect(worldTickLengthForStretch(10, 1)).toBe(10);
  });

  it('shortens ticks when the opposite axis is stretched', () => {
    expect(worldTickLengthForStretch(10, 2)).toBe(5);
  });

  it('lengthens ticks when the opposite axis is compacted', () => {
    expect(worldTickLengthForStretch(10, 0.5)).toBe(20);
  });

  it('falls back to 1 for invalid stretch values', () => {
    expect(worldTickLengthForStretch(10, 0)).toBe(10);
    expect(worldTickLengthForStretch(10, Number.NaN)).toBe(10);
    expect(worldTickLengthForStretch(10, -1)).toBe(10);
  });
});

describe('longueurs et écart des libellés', () => {
  it('garde des graduations courtes et un libellé juste après la graduation', () => {
    expect(AXIS_TICK_LENGTH).toBe(5);
    expect(AXIS_FRIEZE_TICK_LENGTH).toBe(3);
    expect(AXIS_LABEL_OFFSET).toBeGreaterThan(AXIS_TICK_LENGTH);
  });

  it('compense l\'étirement : l\'écart écran graduation-libellé reste constant', () => {
    for (const stretch of [0.5, 1, 2, 4]) {
      const screenTick = worldTickLengthForStretch(AXIS_TICK_LENGTH, stretch) * stretch;
      const screenLabel = worldLabelOffsetForStretch(stretch) * stretch;
      expect(screenLabel - screenTick).toBeCloseTo(AXIS_LABEL_OFFSET - AXIS_TICK_LENGTH);
    }
  });
});
