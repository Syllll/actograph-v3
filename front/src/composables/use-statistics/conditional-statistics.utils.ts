import {
  ConditionOperatorEnum,
  ObservableStateEnum,
  type IConditionGroup,
} from '@services/observations/statistics.interface';

export const sumTargetCategoryOccurrences = (
  observables: Array<{ onCount?: number }> | undefined,
): number => {
  if (!observables) {
    return 0;
  }
  return observables.reduce((sum, obs) => sum + (obs.onCount || 0), 0);
};

/**
 * Conditions d'un résultat du mode avancé, en clair : « Alarme est On ET Debout
 * est Off ». Vide sans condition.
 */
export const describeConditions = (
  conditionGroups: IConditionGroup[] | undefined,
  t: (key: string) => string,
): string => {
  const groups = (conditionGroups ?? []).map(({ observables, operator }) =>
    observables
      .map(({ observableName, state }) =>
        `${observableName} ${t('statisticsUi.conditionIs')} ${t(
          state === ObservableStateEnum.ON ? 'statisticsUi.stateOn' : 'statisticsUi.stateOff')}`)
      .join(` ${t(operator === ConditionOperatorEnum.OR
        ? 'statisticsUi.operatorOr'
        : 'statisticsUi.operatorAnd')} `));
  return groups.filter(Boolean).join(` ${t('statisticsUi.operatorAnd')} `);
};
