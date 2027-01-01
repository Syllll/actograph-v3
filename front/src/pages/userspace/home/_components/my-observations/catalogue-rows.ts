import type { IObservation } from '@services/observations/interface';
import type { Summary } from '@services/projects/index.service';
import { isObservationStale } from 'src/utils/observation-mutation-guard';

const timeOf = (row: { updatedAt?: Date | string }) => (row.updatedAt ? +new Date(row.updatedAt) : 0);

// Une conversion modifie la chronique active sans recharger le catalogue.
// Les puces, les filtres et les menus doivent tous utiliser la même version.
// Sa date est la plus récente des deux : la chronique active garde celle de son ouverture.
export function catalogueRows(rows: IObservation[], active: IObservation | null): IObservation[] {
  if (!active || isObservationStale(active.id)) return rows;
  return rows.map((row) => {
    if (row.id !== active.id) return row;
    return timeOf(row) > timeOf(active) ? { ...active, updatedAt: row.updatedAt } : active;
  });
}

export type RecentRow =
  | { key: string; project: Summary; chronicle?: undefined }
  | { key: string; chronicle: IObservation; project?: undefined };

/** Projets et chroniques dans une seule liste, du plus récent au plus ancien. */
export function recentRows(projects: Summary[], chronicles: IObservation[]): RecentRow[] {
  return [
    ...projects.map((project) => ({ key: 'p' + project.id, project, at: timeOf(project) })),
    ...chronicles.map((chronicle) => ({ key: String(chronicle.id), chronicle, at: timeOf(chronicle) })),
  ].sort((a, b) => b.at - a.at);
}
