import {
  isLegacyEpochStart,
  LEGACY_EPOCH_START_MIN_GAP_MS,
} from '../utils/legacy-epoch-start.utils';

describe('isLegacyEpochStart', () => {
  const y2024 = Date.UTC(2024, 0, 1);

  it('reconnaît un START posé à l’époque Unix, loin avant les relevés', () => {
    expect(isLegacyEpochStart(0, y2024)).toBe(true);
    expect(isLegacyEpochStart(1000, y2024)).toBe(true);
  });

  it('laisse intacte une chronique ancienne légitime (avant 1970)', () => {
    expect(isLegacyEpochStart(Date.UTC(1650, 2, 1), Date.UTC(1789, 6, 14))).toBe(false);
    expect(isLegacyEpochStart(Date.UTC(1905, 0, 1), y2024)).toBe(false);
    expect(isLegacyEpochStart(-1, y2024)).toBe(false);
  });

  it('laisse intacte une chronique qui commence réellement en 1970', () => {
    expect(isLegacyEpochStart(0, 60_000)).toBe(false);
    expect(isLegacyEpochStart(0, LEGACY_EPOCH_START_MIN_GAP_MS)).toBe(false);
    expect(isLegacyEpochStart(0, LEGACY_EPOCH_START_MIN_GAP_MS + 1)).toBe(true);
    expect(isLegacyEpochStart(1001, y2024)).toBe(false);
  });

  it('sans autre relevé : rien à réaligner', () => {
    expect(isLegacyEpochStart(0, null)).toBe(false);
    expect(isLegacyEpochStart(0, NaN)).toBe(false);
  });
});
