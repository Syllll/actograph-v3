import { projectRemovalLoss, type ProjectProtocol } from '@actograph/core';

/** Text that says what will have to be done again if a chronicle removed from the
 * project is put back later. Empty when nothing is lost. */
export function removalLoss(protocol: Pick<ProjectProtocol, 'nodes' | 'data'>, observationId: number) {
  const { groups, names } = projectRemovalLoss(protocol, observationId);
  if (groups && names) return 'projects.lossBoth';
  return groups ? 'projects.lossGroups' : names ? 'projects.lossNames' : '';
}
