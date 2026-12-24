import { Expose } from 'class-transformer';

export class GeneralStatisticsDto {
  @Expose()
  totalDuration!: number; // Duration in milliseconds

  @Expose()
  totalReadings!: number;

  @Expose()
  pauseCount!: number;

  @Expose()
  pauseDuration!: number; // Total pause duration in milliseconds

  @Expose()
  observationDuration!: number; // Duration minus pauses in milliseconds

  @Expose()
  sessionGapDuration?: number; // Temps entre les séances (ms) ; absent sans séance suivante

  @Expose()
  categories!: CategoryStatisticsSummaryDto[];

  /** Statistiques par groupe de catégories ; absent quand aucune catégorie n'a de groupe. */
  @Expose()
  groups?: CategoryGroupStatisticsDto[];
}

export class CategoryStatisticsSummaryDto {
  @Expose()
  categoryId!: string;

  @Expose()
  categoryName!: string;

  @Expose()
  activeObservablesCount!: number;

  @Expose()
  totalDuration!: number; // Total duration of "on" state for all observables in this category
}

export class CategoryGroupStatisticsDetailDto {
  @Expose()
  categoryId!: string;

  @Expose()
  categoryName!: string;

  @Expose()
  continuous!: boolean; // false : catégorie ponctuelle, durée toujours nulle

  @Expose()
  coveredDuration!: number; // Durée couverte par les états de la catégorie (ms)

  @Expose()
  onCount!: number; // Nombre d'états ou d'occurrences
}

export class CategoryGroupStatisticsDto {
  @Expose()
  groupName!: string | null; // null : catégories sans groupe

  @Expose()
  coveredDuration!: number; // Union des états du groupe, sans double compte (ms)

  @Expose()
  coveredPercentage!: number; // Part de observationDuration (0-100)

  @Expose()
  onCount!: number; // Somme des occurrences des catégories du groupe

  @Expose()
  categories!: CategoryGroupStatisticsDetailDto[];
}
