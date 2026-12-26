import {
  ProjectError,
  projectErrorMessage,
  projectMessages,
} from '@actograph/core';
import { ProjectEntity } from '@core/projects/entities/project.entity';
import { ProjectMemberEntity } from '@core/projects/entities/project-member.entity';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { EntityManager } from 'typeorm';
import { toUserId, UserId } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import { OwnedChronicles } from '../owned-chronicles';
import { requestHash } from '../write/request-hash';

export function projectFailure(e: unknown): never {
  if (e instanceof NotFoundException) throw missing();
  if (e instanceof ConflictException)
    throw new McpToolError(
      'PROJECT_CONFLICT',
      projectMessages.en.PROJECT_CONFLICT,
    );
  if (e instanceof ProjectError)
    throw new McpToolError(e.code, projectErrorMessage(e, 'en'));
  if (e instanceof BadRequestException)
    throw new McpToolError(
      'PROJECT_INVALID',
      projectMessages.en.PROJECT_INVALID,
    );
  throw e;
}
export const missing = () =>
  new McpToolError('NOT_FOUND', projectMessages.en.PROJECT_NOT_FOUND);

/** Inclut aussi les liens dormants. Aucune donnée de chronique dans le journal. */
export async function projectSnapshot(
  m: EntityManager,
  owner: UserId,
  id: number,
) {
  const entity = await m
    .createQueryBuilder(ProjectEntity, 'p')
    .where('p."userId" = :owner AND p.id = :id', { owner: toUserId(owner), id })
    .getOne();
  if (!entity) return null;
  const { name, description, configuration, revision } = entity;
  const rows = await m
    .createQueryBuilder(ProjectMemberEntity, 'pm')
    .withDeleted()
    .leftJoin('pm.observation', 'o', 'o."userId" = :owner', { owner })
    .addSelect('o.id')
    .where('pm."projectId" = :id', { id })
    .orderBy('pm.position', 'ASC')
    .getMany();
  if (rows.some((row) => !row.observation)) throw missing();
  const members = rows.map(({ observationId, position, configuration }) => ({
    observationId,
    position,
    configuration,
  }));
  return { name, description, configuration, revision, members };
}
export type Snapshot = Awaited<ReturnType<typeof projectSnapshot>>;
/** A match that nobody decided (no link, no color, no view) is only the
 * automatic bookkeeping of opening a project: it does not change the state. */
function decisions(configuration: string, memberConfigurations: string[]) {
  const rest = JSON.parse(configuration);
  delete rest.nextKey;
  const used = new Set<string>();
  for (const [from, to] of Object.entries(rest.links ?? {})) {
    used.add(from);
    used.add(String(to));
  }
  for (const key of ['colors', 'categories'])
    for (const k of Object.keys(rest.display?.[key] ?? {})) used.add(k);
  return {
    configuration: rest,
    members: memberConfigurations.map((text) => {
      const member = JSON.parse(text);
      delete member.dormant;
      return {
        ...member,
        bindings: (member.bindings ?? []).filter(([, key]: [string, string]) =>
          used.has(key),
        ),
      };
    }),
  };
}
export function fingerprint(value: Snapshot) {
  if (!value) return null;
  const { name, description, configuration, members } = value;
  const kept = decisions(
    configuration,
    members.map((x) => x.configuration),
  );
  return requestHash({
    name,
    description,
    configuration: kept.configuration,
    members: members.map(({ observationId, position }, i) => ({
      observationId,
      position,
      configuration: kept.members[i],
    })),
  });
}

/** Une annulation restaure exactement l'ordre et les clés, même après une séparation.
 * La révision change à chaque écriture, y compris si le contenu redevient identique. */
export async function restoreProject(
  m: EntityManager,
  chronicles: OwnedChronicles,
  userId: UserId,
  id: number,
  before: Snapshot,
  target: Snapshot,
) {
  if (before) {
    const result = await m.delete(ProjectEntity, {
      id,
      userId,
      revision: before.revision,
    });
    if (!result.affected) throw new ConflictException();
  }
  if (!target) return;
  const { name, description, configuration, members } = target;
  // Un lien peut être en corbeille. Ne jamais recréer une chronique effacée.
  const retained = await chronicles.ownedIds(
    m,
    userId,
    members.map((x) => x.observationId),
    true,
  );
  const values = [
    id,
    userId,
    name,
    description,
    configuration,
    randomUUID(),
    new Date().toISOString(),
  ];
  // TypeORM ignore une clé auto-incrémentée explicite sous PostgreSQL.
  const params = values.map((_, i) =>
    m.connection.driver.createParameter('value', i),
  );
  await m.query(
    `INSERT INTO projects (id,"userId",name,description,configuration,revision,"updatedAt") VALUES (${params.join(
      ',',
    )})`,
    values,
  );
  const rows = members
    .filter((x) => retained.has(x.observationId))
    .map((row) => ({ ...row, projectId: id }));
  for (let i = 0; i < rows.length; i += 200)
    await m.insert(ProjectMemberEntity, rows.slice(i, i + 200));
}
