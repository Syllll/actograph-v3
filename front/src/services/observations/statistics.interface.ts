export interface IGeneralStatistics {
  totalDuration: number; // Duration in milliseconds
  totalReadings: number;
  pauseCount: number;
  pauseDuration: number; // Total pause duration in milliseconds
  observationDuration: number; // Duration minus pauses in milliseconds
  /** Temps entre les séances (ms) ; absent sans séance suivante. */
  sessionGapDuration?: number;
  categories: ICategoryStatisticsSummary[];
  /** Présent seulement quand au moins une catégorie a un groupe. */
  groups?: ICategoryGroupStatistics[];
}

export interface ICategoryGroupStatisticsDetail {
  categoryId: string;
  categoryName: string;
  continuous: boolean;
  coveredDuration: number; // ms
  onCount: number;
}

export interface ICategoryGroupStatistics {
  /** null : catégories sans groupe. */
  groupName: string | null;
  coveredDuration: number; // Union des états du groupe, sans double compte (ms)
  coveredPercentage: number; // 0-100
  onCount: number;
  categories: ICategoryGroupStatisticsDetail[];
}

export interface ICategoryStatisticsSummary {
  categoryId: string;
  categoryName: string;
  activeObservablesCount: number;
  totalDuration: number; // Total duration of "on" state for all observables in this category
}

export interface ICategoryStatistics {
  categoryId: string;
  categoryName: string;
  observables: IObservableStatistics[];
  pauseDuration?: number; // Total pause duration in milliseconds for this observation
  /** Temps entre les séances (ms) ; absent sans séance suivante. */
  sessionGapDuration?: number;
  totalCategoryDuration?: number; // Total duration of all observables in this category (milliseconds)
  // The window used as the percentage basis (milliseconds): the observation
  // span for category statistics, or the filtered periods' total duration for
  // conditional statistics. Optional for backward compatibility; consumers
  // fall back to totalCategoryDuration (sum of observable on-durations) when
  // it's absent.
  observationDuration?: number;
  windowDuration?: number;
}

export interface IObservableStatistics {
  observableId: string;
  observableName: string;
  onDuration: number; // Duration in milliseconds when observable was "on"
  onPercentage: number; // Percentage within the category (0-100)
  onCount: number; // Number of times the observable was turned "on"
}

export enum ConditionOperatorEnum {
  AND = 'and',
  OR = 'or',
}

export enum ObservableStateEnum {
  ON = 'on',
  OFF = 'off',
}

export interface IObservableCondition {
  observableName: string;
  state: ObservableStateEnum;
}

export interface ITimeRangeCondition {
  startTime?: Date;
  endTime?: Date;
}

export interface IConditionGroup {
  observables: IObservableCondition[];
  timeRange?: ITimeRangeCondition;
  operator: ConditionOperatorEnum; // Operator to combine observables within this group
}

export interface IConditionalStatisticsRequest {
  conditionGroups: IConditionGroup[];
  groupOperator: ConditionOperatorEnum; // Operator to combine groups (AND/OR)
  targetCategoryId: string; // Category to analyze under the conditions
}

export interface IConditionalStatistics {
  conditions: IConditionGroup[];
  targetCategory: ICategoryStatistics;
  filteredDuration: number; // Total duration matching the conditions
}

