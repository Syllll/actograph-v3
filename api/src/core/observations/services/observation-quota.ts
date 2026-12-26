import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { User } from '@users/entities/user.entity';
import { isWebMode } from 'config/mode';
import { EntityManager, IsNull } from 'typeorm';
import { Observation } from '../entities/observation.entity';

const DEFAULT_OBSERVATION_QUOTA = 300;

// Account removal takes the same locks in the same order: owner before
// observations. A concurrent quota check waits even for an empty library.
export async function lockObservationOwner(
  manager: EntityManager,
  userId: number,
): Promise<void> {
  if (!isWebMode()) return;
  if (manager.connection.options.type === 'postgres') {
    const owner = await manager.findOne(User, {
      select: { id: true },
      where: { id: userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!owner) throw new NotFoundException('User not found');
    return;
  }

  // Acquire a write lock before counting. The user's row is also the lock
  // target when there are no observations yet.
  const updatedAtColumn = manager.connection
    .getMetadata(User)
    .findColumnWithPropertyName('updatedAt');
  const updatedAt = manager.connection.driver.escape(
    updatedAtColumn?.databaseName ?? 'updatedAt',
  );
  const owner = await manager.update(
    User,
    { id: userId, deletedAt: IsNull() },
    { updatedAt: () => updatedAt },
  );
  if (!owner.affected) throw new NotFoundException('User not found');
}

/** Reserve space while holding the same transaction that inserts the chronicle. */
export async function assertObservationQuota(
  manager: EntityManager,
  userId: number,
  places = 1,
): Promise<void> {
  if (!isWebMode()) return;

  await lockObservationOwner(manager, userId);
  const configured = Number(process.env.WEB_MAX_OBSERVATIONS_PER_USER);
  const limit =
    Number.isSafeInteger(configured) && configured > 0
      ? configured
      : DEFAULT_OBSERVATION_QUOTA;
  const count = await manager.countBy(Observation, { user: { id: userId } });
  if (places > 0 && count + places > limit) {
    throw new ForbiddenException({
      statusCode: 403,
      code: 'OBSERVATION_QUOTA_EXCEEDED',
      message: 'Observation quota exceeded',
      limit,
    });
  }
}
