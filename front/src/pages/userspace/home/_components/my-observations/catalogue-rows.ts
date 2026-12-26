import type { IObservation } from '@services/observations/interface';
import { isObservationStale } from 'src/utils/observation-mutation-guard';

// Une conversion modifie la chronique active sans recharger le catalogue.
// Les puces, les filtres et les menus doivent tous utiliser la même version.
export function catalogueRows(rows: IObservation[], active: IObservation | null): IObservation[] {
  if (!active || isObservationStale(active.id)) return rows;
  return rows.map((row) => row.id === active.id ? active : row);
}
