import type { IObservation } from '@services/observations/interface';
import type { Summary } from '@services/projects/index.service';
import { catalogueRows, recentRows } from './catalogue-rows';

const chronicle = (id: number, updatedAt: string, name = '') =>
  ({ id, name, updatedAt } as unknown as IObservation);
const project = (id: number, updatedAt: string) =>
  ({ id, name: '', updatedAt, observationIds: [], secondCodings: 0 } as unknown as Summary);

it('mêle les projets et les chroniques, du plus récent au plus ancien', () => {
  const rows = recentRows(
    [project(1, '2026-12-31T10:00:00.000Z'), project(2, '2026-12-29T10:00:00.000Z')],
    [chronicle(1, '2027-01-01T09:00:00.000Z'), chronicle(2, '2026-12-30T09:00:00.000Z')]
  );
  expect(rows.map(({ key }) => key)).toEqual(['1', 'p1', '2', 'p2']);
});

it('garde le contenu de la chronique active et sa date la plus récente', () => {
  const rows = [chronicle(1, '2027-01-01T09:00:00.000Z', 'avant'), chronicle(2, '2026-12-30T09:00:00.000Z')];
  const [first] = catalogueRows(rows, chronicle(1, '2026-12-01T09:00:00.000Z', 'après'));
  expect(first).toMatchObject({ name: 'après', updatedAt: '2027-01-01T09:00:00.000Z' });
  const active = chronicle(2, '2027-01-02T09:00:00.000Z', 'après');
  expect(catalogueRows(rows, active)[1]).toBe(active);
});
