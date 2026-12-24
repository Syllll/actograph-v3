import { ActivityGraph } from '@core/observations/entities/activity-graph.entity';
import { Observation } from '@core/observations/entities/observation.entity';
import { Protocol } from '@core/observations/entities/protocol.entity';
import { Reading } from '@core/observations/entities/reading.entity';
import { EntityManager, IsNull } from 'typeorm';

/**
 * Même effet que `ObservationService.delete`. La chronique doit avoir été
 * chargée et verrouillée par `OwnedChronicles` dans cette transaction.
 */
export async function moveToTrash(
  manager: EntityManager,
  chronicleId: number,
): Promise<void> {
  const children = { observation: { id: chronicleId }, deletedAt: IsNull() };
  await manager.softDelete(Reading, children);
  await manager.softDelete(Protocol, children);
  await manager.softDelete(ActivityGraph, children);
  await manager.softDelete(Observation, { id: chronicleId });
}
