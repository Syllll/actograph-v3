import fr from 'src/i18n/fr/projects';
import en from 'src/i18n/en-US/projects';

// ExcelJS refuses a sheet name of more than 31 characters, and the export needs a reason for each left-out chronicle.
describe.each([
  ['fr', fr],
  ['en', en],
])(
  'statistics export texts (%s)',
  (_language, texts: Record<string, string>) => {
    it.each(['shared', 'own', 'chronicles'])(
      'sheet name of the %s table',
      (key) => {
        const name = texts['sheet_' + key];
        expect(name.length).toBeGreaterThan(0);
        expect(name.length).toBeLessThanOrEqual(31);
        expect(name).not.toMatch(/[\\/?*[\]:]/);
      }
    );
    it.each(['unset', 'second', 'unfinished', 'empty', 'parcours'])(
      'reason %s has no unfilled parameter',
      (status) => {
        expect(texts['left_' + status]).toBeTruthy();
        expect(texts['left_' + status]).not.toMatch(/[{}]/);
      }
    );
  }
);
