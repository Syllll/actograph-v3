import { EntityManager } from 'typeorm';
import { BaseRepository } from '../../../utils/repositories/base.repositories';

import { CustomRepository } from 'src/database/typeorm-ex.decorator';
import { Observation } from '../entities/observation.entity';

@CustomRepository(Observation)
export class ObservationRepository extends BaseRepository<Observation> {
  // First startup can race before either example exists. Row locks alone
  // cannot protect the empty table. Release this lock at commit or rollback.
  async lockExampleInitialization(manager: EntityManager): Promise<void> {
    await manager.query(
      "SELECT pg_advisory_xact_lock(hashtext('actograph.seed_examples'))",
    );
  }
}
