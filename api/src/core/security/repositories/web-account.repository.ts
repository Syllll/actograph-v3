import { UserRoleEnum } from '@users/utils/user-role.enum';
import { EntityManager } from 'typeorm';

// TypeORM 0.3.10 ne propose pas de requête SQL par littéral de gabarit.
// Chaque expression du gabarit devient un paramètre lié par le pilote.
function query<Row>(manager: EntityManager) {
  return (
    sql: TemplateStringsArray,
    ...values: (string | number)[]
  ): Promise<Row[]> => {
    const driver = manager.connection.driver;
    let statement = sql[0];
    for (let index = 0; index < values.length; index++) {
      statement += driver.createParameter('', index) + sql[index + 1];
    }
    return manager.query(statement, values);
  };
}

export async function lockSiteIdentity(
  manager: EntityManager,
  siteId: string | number,
): Promise<void> {
  if (manager.connection.options.type !== 'postgres') return;
  // Le verrou existe même avant la première création de l'identité.
  await query(manager)`SELECT pg_advisory_xact_lock(CAST(${siteId} AS bigint))`;
}

export async function lockWebPurge(manager: EntityManager): Promise<void> {
  if (manager.connection.options.type !== 'postgres') return;
  // L'espace de clés à deux arguments est indépendant de celui des identités.
  await query(manager)`SELECT pg_advisory_xact_lock(0, 0)`;
}

export async function findWebUserId(manager: EntityManager, siteId: number) {
  const [identity] = await query<{ userId: number }>(manager)`
    SELECT "userId" FROM web_identities WHERE "siteId" = ${siteId}
  `;
  return identity?.userId;
}

export async function findSiteId(manager: EntityManager, userId: number) {
  const [identity] = await query<{ siteId: string | number }>(manager)`
    SELECT "siteId" FROM web_identities WHERE "userId" = ${userId}
  `;
  return identity?.siteId;
}

export async function findSessionSiteId(manager: EntityManager, sid: string) {
  const [identity] = await query<{ siteId: string | number }>(manager)`
    SELECT w."siteId" FROM web_identities w
    JOIN web_sessions s ON s."userId" = w."userId" WHERE s.sid = ${sid}
  `;
  return identity?.siteId;
}

export async function createWebIdentity(
  manager: EntityManager,
  userId: number,
  siteId: number,
  now: number,
): Promise<void> {
  await query(manager)`
    INSERT INTO web_identities ("userId", "siteId", "lastLoginAt")
    VALUES (${userId}, ${siteId}, ${now})
  `;
}

export async function recordWebLogin(
  manager: EntityManager,
  userId: number,
  now: number,
): Promise<void> {
  await query(manager)`
    UPDATE web_identities SET "lastLoginAt" = ${now} WHERE "userId" = ${userId}
  `;
}

export async function replaceWebSession(
  manager: EntityManager,
  sid: string,
  userId: number,
  expiresAt: number,
): Promise<void> {
  await query(manager)`
    INSERT INTO web_sessions (sid, "userId", "expiresAt")
    VALUES (${sid}, ${userId}, ${expiresAt})
    ON CONFLICT ("userId") DO UPDATE SET sid = excluded.sid, "expiresAt" = excluded."expiresAt"
  `;
}

export async function findActiveWebSession(
  manager: EntityManager,
  id: number,
  sid: string,
  now: number,
): Promise<number | undefined> {
  const [active] = await query<{ expiresAt: string | number }>(manager)`
    SELECT s."expiresAt" FROM web_sessions s
    JOIN users u ON u.id = s."userId"
    JOIN "user-jwt" j ON j.id = u."userJwtId"
    WHERE s.sid = ${sid} AND s."userId" = CAST(${id} AS bigint)
      AND s."expiresAt" > ${now}
      AND u."deletedAt" IS NULL AND u.roles = ${UserRoleEnum.User}
      AND j."deletedAt" IS NULL AND j.activated = TRUE
  `;
  if (!active) return undefined;
  const expiresAt = Number(active.expiresAt);
  return Number.isSafeInteger(expiresAt) ? expiresAt : undefined;
}

export async function deleteWebSession(
  manager: EntityManager,
  sid: string,
): Promise<void> {
  await query(manager)`DELETE FROM web_sessions WHERE sid = ${sid}`;
}

export async function deleteExpiredWebSessions(
  manager: EntityManager,
  now: number,
): Promise<void> {
  await query(manager)`DELETE FROM web_sessions WHERE "expiresAt" <= ${now}`;
}

export const PURGE_BATCH_SIZE = 50;

export function findInactiveWebAccounts(
  manager: EntityManager,
  cutoff: number,
) {
  return query<{ userId: number; siteId: string | number }>(manager)`
    SELECT "userId", "siteId" FROM web_identities WHERE "lastLoginAt" <= ${cutoff}
    ORDER BY "lastLoginAt", "siteId" LIMIT ${PURGE_BATCH_SIZE}
  `;
}

export async function isWebAccountInactive(
  manager: EntityManager,
  userId: number,
  cutoff: number,
): Promise<boolean> {
  const [inactive] = await query<{ userId: number }>(manager)`
    SELECT "userId" FROM web_identities WHERE "userId" = ${userId} AND "lastLoginAt" <= ${cutoff}
  `;
  return Boolean(inactive);
}

export async function findWebAccountJwtId(
  manager: EntityManager,
  userId: number,
) {
  const [account] = await query<{ userJwtId: number }>(manager)`
    SELECT u."userJwtId" FROM users u
    JOIN web_identities w ON w."userId" = u.id WHERE u.id = ${userId}
  `;
  return account?.userJwtId;
}

export async function deleteWebAccountData(
  manager: EntityManager,
  userId: number,
): Promise<void> {
  if (manager.connection.options.type === 'postgres') {
    // Même ordre que les écritures métier. Les verrous parent protègent aussi
    // contre les insertions concurrentes via les clés étrangères.
    await query(manager)`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    await query(manager)`
      SELECT id FROM observations WHERE "userId" = ${userId} ORDER BY id FOR UPDATE
    `;
  }

  // Inclure les suppressions logiques et les protocoles rattachés uniquement
  // via une chronique pour respecter les clés étrangères NO ACTION.
  const observations = manager
    .createQueryBuilder()
    .select('id')
    .from('observations', 'observation')
    .withDeleted()
    .where('"userId" = :userId', { userId });
  for (const table of ['readings', 'activity-graphs', 'protocols']) {
    await manager
      .createQueryBuilder()
      .delete()
      .from(table)
      .where(`"observationId" IN (${observations.getQuery()})`)
      .setParameters(observations.getParameters())
      .execute();
  }
  await query(manager)`DELETE FROM projects WHERE "userId" = ${userId}`;
  await query(manager)`DELETE FROM protocols WHERE "userId" = ${userId}`;
  await query(manager)`DELETE FROM observations WHERE "userId" = ${userId}`;
  await query(manager)`DELETE FROM licenses WHERE "userId" = ${userId}`;
}
