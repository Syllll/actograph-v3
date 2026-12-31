import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { isWebMode } from 'config/mode';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { DataSource, EntityManager, FindOptionsWhere, In } from 'typeorm';
import {
  editProject,
  emptyProject,
  IProtocolItem,
  prepareProjectChronicle,
  Project,
  ProjectCandidate,
  ProjectData,
  ProjectEdit,
  ProjectError,
  ProjectFile,
  projectFileMaxBytes,
  PROJECT_WEB_MAX_READINGS,
  ReadingTypeEnum,
  resolveSessions,
  sessionReferences,
  sessionRoots,
  sessionValues,
  projectEditedSessions,
  projectEditIds,
  projectDuplicates,
  projectSource,
  writeProjectFile,
} from '@actograph/core';
import { Observation } from '../observations/entities/observation.entity';
import { Reading } from '../observations/entities/reading.entity';
import { buildChronicExport } from '../observations/services/observation/build-export';
import { lockObservationOwner } from '../observations/services/observation-quota';
import { withObservationWriteTransaction } from '../observations/services/observation-write-lock';
import { ProjectEntity } from './entities/project.entity';
import { ProjectMemberEntity } from './entities/project-member.entity';
import { insertProjectFile } from './project-import';

function idCheck(id: number) {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647)
    throw new BadRequestException('PROJECT_INVALID');
}
function size(value: unknown) {
  try {
    if (Buffer.byteLength(JSON.stringify(value) ?? '') > 8 * 1024 * 1024)
      throw new ProjectError('PROJECT_TOO_LARGE');
  } catch (error) {
    if (error instanceof ProjectError) throw error;
    throw new ProjectError();
  }
}
const plain = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x);
function parsedItems(o: Observation): IProtocolItem[] | null {
  try {
    const items = o.protocol ? JSON.parse(o.protocol.items) : [];
    const valid = (x: unknown): boolean =>
      plain(x) &&
      typeof x.id === 'string' &&
      typeof x.name === 'string' &&
      (x.children === undefined ||
        (Array.isArray(x.children) && x.children.every(valid)));
    return Array.isArray(items) && items.every(valid) ? items : null;
  } catch {
    return null;
  }
}
/** An unreadable protocol counts as an empty one: the project stays open. */
function itemsOf(o: Observation): IProtocolItem[] {
  return parsedItems(o) ?? [];
}
const unreadable = (observations: Observation[]) =>
  observations.filter((o) => !parsedItems(o)).map((o) => o.id);
function source(o: Observation) {
  return projectSource({ ...o, items: itemsOf(o) });
}
function missing(): never {
  throw new NotFoundException('PROJECT_NOT_FOUND');
}
function current(expected: string, project: Project) {
  if (expected !== project.revision)
    throw new ConflictException('PROJECT_CONFLICT');
}

type Coding = { observationId: number; secondOf: number | null };

function snapshot(
  entity: ProjectEntity,
  data: ProjectData,
  observations: Observation[],
): Project {
  // Also invalidate a stale editor on trash/restore or a changed protocol.
  // In the order of the project, which may differ from the one they were read in.
  const hash = createHash('sha256').update(entity.revision);
  const byId = new Map(observations.map((o) => [o.id, o]));
  for (const o of data.members.flatMap((x) => byId.get(x.observationId) ?? []))
    hash.update(
      JSON.stringify([o.id, o.name, source(o).parcours, o.protocol?.items]),
    );
  return {
    ...data,
    id: entity.id,
    updatedAt: entity.updatedAt,
    revision: hash.digest('hex'),
  };
}

interface LoadedProject {
  entity: ProjectEntity;
  stored: ProjectMemberEntity[];
  raw: ProjectData;
  observations: Observation[];
  all: Observation[];
  project: Project;
}

const heavyTails = new Map<number, Promise<void>>();
/** One heavy computation at a time for an account, the others wait their turn. */
async function heavy<T>(userId: number, work: () => Promise<T>): Promise<T> {
  const previous = heavyTails.get(userId) ?? Promise.resolve();
  let done!: () => void;
  const tail = previous.then(() => new Promise<void>((r) => (done = r)));
  heavyTails.set(userId, tail);
  await previous;
  try {
    return await work();
  } finally {
    done();
    if (heavyTails.get(userId) === tail) heavyTails.delete(userId);
  }
}
const breathe = () => new Promise<void>((resolve) => setImmediate(resolve));

@Injectable()
export class ProjectsService {
  constructor(private readonly db: DataSource) {}
  run<T>(operation: (m: EntityManager) => Promise<T>) {
    return withObservationWriteTransaction(this.db, [], operation).catch(
      (e) => {
        if (e instanceof ProjectError) {
          if (e.code === 'PROJECT_TOO_LARGE')
            throw new PayloadTooLargeException(e.code);
          if (e.code === 'PROJECT_EXPORT_CHRONICLE')
            throw new BadRequestException({
              statusCode: 400,
              error: 'Bad Request',
              message: e.code,
              chronicle: e.chronicle,
            });
          throw new BadRequestException(e.code);
        }
        throw e;
      },
    );
  }

  async list(m: EntityManager, userId: number, observationId?: number) {
    idCheck(userId);
    if (observationId !== undefined) {
      idCheck(observationId);
      if (
        !(await m.countBy(Observation, {
          id: observationId,
          user: { id: userId },
        }))
      )
        missing();
    }
    const projects = await m.find(ProjectEntity, {
      where: { userId },
      select: { id: true, name: true, description: true, updatedAt: true },
      order: { updatedAt: 'DESC', id: 'DESC' },
    });
    const rows = await m
      .createQueryBuilder(ProjectMemberEntity, 'pm')
      .innerJoin('pm.project', 'p', 'p.userId = :uid', { uid: userId })
      .innerJoin('pm.observation', 'o', 'o.userId = :uid')
      .select(['pm.projectId', 'pm.observationId', 'pm.configuration'])
      .orderBy('pm.position')
      .getMany();
    const members = new Map<number, Coding[]>();
    for (const row of rows) {
      const list = members.get(row.projectId) ?? [];
      list.push({
        observationId: row.observationId,
        secondOf: JSON.parse(row.configuration).secondOf,
      });
      members.set(row.projectId, list);
    }
    return projects
      .map((p) => {
        const list = members.get(p.id) ?? [];
        const ids = new Set(list.map((x) => x.observationId));
        return {
          ...p,
          observationIds: list.map((x) => x.observationId),
          secondCodings: sessionReferences(list, (x) => ids.has(x)).size,
        };
      })
      .filter(
        (p) =>
          observationId === undefined ||
          p.observationIds.includes(observationId),
      );
  }

  /** Active chronicles of the account with a protocol of the same account, without
   * their readings. */
  private async described(
    m: EntityManager,
    userId: number,
    where: FindOptionsWhere<Observation> = {},
  ) {
    const observations = await m.find(Observation, {
      where: { ...where, user: { id: userId } },
      relations: { protocol: { user: true } },
      select: {
        id: true,
        name: true,
        description: true,
        videoPath: true,
        mode: true,
        meta: true,
        createdAt: true,
        updatedAt: true,
        protocol: {
          id: true,
          name: true,
          description: true,
          items: true,
          user: { id: true },
        },
      },
      order: { id: 'ASC' },
    });
    return observations.filter(
      (o) => !o.protocol?.user || o.protocol.user.id === userId,
    );
  }

  /** Lock only owned rows, in the same order as account deletion. */
  private async owned(
    m: EntityManager,
    userId: number,
    ids: number[],
    lock = true,
  ): Promise<Observation[]> {
    if (!ids.length) return [];
    const unique = [...new Set(ids)];
    if (unique.length > 500) {
      // Include dormant links when checking ownership. A long-lived account
      // can have many more rows in the trash than active chronicles.
      const ordered = [...unique].sort((a, b) => a - b);
      const byId = new Map<number, Observation>();
      for (let i = 0; i < ordered.length; i += 500) {
        for (const o of await this.owned(
          m,
          userId,
          ordered.slice(i, i + 500),
          lock,
        ))
          byId.set(o.id, o);
      }
      return unique.flatMap((id) => byId.get(id) ?? []);
    }
    const query = m
      .createQueryBuilder(Observation, 'o')
      .withDeleted()
      .select(['o.id', 'o.deletedAt'])
      .where('o.userId = :uid AND o.id IN (:...ids)', {
        uid: userId,
        ids: unique,
      })
      .orderBy('o.id');
    if (lock && m.connection.options.type === 'postgres')
      query.setLock('pessimistic_write');
    const locked = await query.getMany();
    if (locked.length !== unique.length) missing();
    const active = locked.filter((x) => !x.deletedAt).map((x) => x.id);
    if (!active.length) return [];
    const observations = await this.described(m, userId, { id: In(active) });
    if (observations.length !== active.length) missing();
    const map = new Map(observations.map((o) => [o.id, o]));
    return unique.flatMap((id) => map.get(id) ?? []);
  }

  private async load(
    m: EntityManager,
    userId: number,
    id: number,
    add: number[] = [],
    lock = true,
  ): Promise<LoadedProject> {
    idCheck(id);
    idCheck(userId);
    if (lock) await lockObservationOwner(m, userId);
    const entity =
      (await m.findOneBy(ProjectEntity, { id, userId })) ?? missing();
    const stored = await m.find(ProjectMemberEntity, {
      where: { projectId: id },
      order: { position: 'ASC' },
    });
    const all = await this.owned(
      m,
      userId,
      [...stored.map((r) => r.observationId), ...add],
      lock,
    );
    const visible = new Set(all.map((o) => o.id));
    if (add.some((x) => !visible.has(x))) missing();
    const ids = new Set(stored.map((r) => r.observationId));
    const observations = all.filter((o) => ids.has(o.id));
    const active = stored.filter((r) => visible.has(r.observationId));
    const member = (r: ProjectMemberEntity) => ({
      ...JSON.parse(r.configuration),
      observationId: r.observationId,
    });
    const raw: ProjectData = {
      ...JSON.parse(entity.configuration),
      name: entity.name,
      description: entity.description,
      members: active.map(member),
    };
    // A reference in the trash stays dormant: another coding of its session
    // counts meanwhile. Restoring it restores the session.
    const normalized = editProject(
      {
        ...raw,
        members: resolveSessions(stored.map(member), (x) => visible.has(x)),
      },
      observations.map(source),
      {},
    );
    const state = { entity, stored, raw, observations, all };
    // Persist new automatic matches at first opening (before a later rename).
    // Opening is not an edit: the project keeps its place in the list.
    if (
      !isDeepStrictEqual(
        normalized.members.map((x) => x.bindings),
        raw.members.map((x) => x.bindings),
      )
    ) {
      if (!lock) return this.load(m, userId, id, add, true);
      await this.store(m, userId, normalized, state, new Set(), false);
    }
    return { ...state, project: snapshot(entity, normalized, observations) };
  }

  private async store(
    m: EntityManager,
    userId: number,
    data: ProjectData,
    previous?: {
      entity: ProjectEntity;
      stored: ProjectMemberEntity[];
      raw: ProjectData;
    },
    editedSeconds = new Set<number>(),
    touch = true,
  ) {
    size(data);
    const { name, description, members, criteria, groupBy, nextKey, settings } =
      data;
    const { separate, ungrouped } = data;
    const links = { ...data.links };
    const display = {
      ...data.display,
      colors: { ...data.display.colors },
      categories: { ...data.display.categories },
    };
    const old = new Map(previous?.stored.map((r) => [r.observationId, r]));
    const active = new Set(previous?.raw.members.map((r) => r.observationId));
    const hidden = [...old.values()].filter(
      (r) => !active.has(r.observationId),
    );
    const hiddenIds = new Set(hidden.map((r) => r.observationId));
    const retained = new Set(members.map((x) => x.observationId));
    if (previous && hidden.length) {
      const oldConfig: ProjectData = JSON.parse(previous.entity.configuration);
      const keys = new Set(members.flatMap((x) => x.bindings.map((b) => b[1])));
      const waiting = new Set<string>();
      for (const r of hidden)
        for (const [, key] of JSON.parse(r.configuration).bindings ?? [])
          waiting.add(key);
      // Another line now gives its name to a match, because the first one has left the
      // project or is in the trash: what is in the trash follows the new one.
      const heirs = new Map<string, string>();
      const targets = new Set(Object.values(links));
      const former = Object.entries(oldConfig.links);
      for (const [k, v] of former) {
        if (v === 'apart' || keys.has(v) || !keys.has(k)) continue;
        const now = links[k] ?? (targets.has(k) || !waiting.has(v) ? k : v);
        if (now !== 'apart' && now !== v && !heirs.has(v)) heirs.set(v, now);
      }
      for (const [k, v] of former)
        if (!keys.has(k)) links[k] = heirs.get(v) ?? v;
        else if (waiting.has(v) && !keys.has(v) && !links[k] && !heirs.has(v))
          links[k] = v;
      for (const [v, now] of heirs) if (waiting.has(v)) links[v] = now;
      for (const k of ['colors', 'categories'] as const)
        for (const [key, value] of Object.entries(oldConfig.display[k])) {
          if (!keys.has(key)) Object.assign(display[k], { [key]: value });
        }
    }
    const configuration = JSON.stringify({
      criteria,
      groupBy,
      nextKey,
      settings,
      links,
      ...(separate && { separate }),
      ...(ungrouped && { ungrouped }),
      display,
    });
    const values = {
      userId,
      name,
      description,
      updatedAt:
        touch || !previous
          ? new Date().toISOString()
          : previous.entity.updatedAt,
      revision: randomUUID(),
      configuration,
    };
    let entity = previous?.entity;
    if (entity) {
      const result = await m.update(
        ProjectEntity,
        { id: entity.id, userId, revision: entity.revision },
        values,
      );
      if (!result.affected) throw new ConflictException('PROJECT_CONFLICT');
      Object.assign(entity, values);
    } else
      entity = await m.save(ProjectEntity, m.create(ProjectEntity, values));
    const projectId = entity.id;
    const maxPosition = Math.max(
      -1,
      ...[...old.values()].map((r) => r.position),
    );
    // Chronicles in the trash follow what became of their session, so that it
    // still counts once when they are restored.
    const stored = [...old.values()].map((r) => ({
      observationId: r.observationId,
      config: JSON.parse(r.configuration),
    }));
    const roots = sessionRoots(
      stored.map(({ observationId, config }) => ({
        observationId,
        secondOf: config.secondOf,
      })),
    );
    const gone = (id: number) => active.has(id) && !retained.has(id);
    const waiting = new Map<number, typeof stored>();
    for (const x of stored) {
      const root = roots.get(x.observationId) ?? x.observationId;
      if (hiddenIds.has(x.observationId))
        waiting.set(root, [...(waiting.get(root) ?? []), x]);
    }
    const dormantReference = new Map<number, number>();
    for (const [root, asleep] of waiting) {
      const group = members.filter((x) => roots.get(x.observationId) === root);
      const own = new Set(group.map((x) => x.observationId));
      const leads = [
        ...new Set(group.map((x) => x.secondOf ?? x.observationId)),
      ];
      // Nobody changed this session: restoring the reference brings it all back.
      // Without it the first coding counts: a new order must not elect another one.
      const untouched =
        hiddenIds.has(root) &&
        leads.length === 1 &&
        !group[0].secondOf &&
        group.every(
          (x) =>
            !editedSeconds.has(x.observationId) &&
            (!x.secondOf || own.has(x.secondOf)),
        ) &&
        !members.some(
          (x) => x.secondOf && own.has(x.secondOf) && !own.has(x.observationId),
        );
      if (untouched) for (const id of own) dormantReference.set(id, root);
      let lead = retained.has(root) || untouched ? root : leads[0];
      const changes = new Map<number, object>();
      if (hiddenIds.has(root) && leads.length === 1 && !untouched)
        for (const x of asleep)
          changes.set(x.observationId, { secondOf: lead });
      else if (gone(root)) {
        lead ??= asleep[0].observationId;
        const last = previous?.raw.members.find(
          (x) => x.observationId === root,
        );
        for (const x of asleep)
          changes.set(
            x.observationId,
            x.observationId === lead
              ? {
                  secondOf: null,
                  values: sessionValues(last?.values, x.config.values),
                }
              : { secondOf: lead },
          );
      } else
        for (const x of asleep)
          if (gone(x.config.secondOf))
            changes.set(x.observationId, { secondOf: root });
      for (const { observationId, config } of asleep)
        if (changes.has(observationId))
          await m.update(
            ProjectMemberEntity,
            { projectId, observationId },
            {
              configuration: JSON.stringify({
                ...config,
                ...changes.get(observationId),
              }),
            },
          );
    }
    // Same places as before, given to the members in their order: the ones in the
    // trash keep theirs, and nothing moves unless the order changed.
    const places = members
      .map((x, i) => old.get(x.observationId)?.position ?? maxPosition + 1 + i)
      .sort((a, b) => a - b);
    const rows = members.map(
      ({ observationId, values, secondOf, bindings, dormant }, i) => {
        return {
          projectId,
          observationId,
          position: places[i],
          configuration: JSON.stringify({
            values,
            secondOf: dormantReference.get(observationId) ?? secondOf,
            bindings,
            ...(dormant?.length && { dormant }),
          }),
        };
      },
    );
    const changed = rows.filter((r) => {
      const prior = old.get(r.observationId);
      return (
        prior?.configuration !== r.configuration ||
        prior.position !== r.position
      );
    });
    const remove = [...active].filter((id) => !retained.has(id));
    for (const row of changed)
      if (old.has(row.observationId)) remove.push(row.observationId);
    if (remove.length)
      await m.delete(ProjectMemberEntity, {
        projectId,
        observationId: In(remove),
      });
    if (changed.length) await m.insert(ProjectMemberEntity, changed);
    return entity;
  }

  async create(m: EntityManager, userId: number, edit: ProjectEdit) {
    idCheck(userId);
    size(edit);
    const observations = await this.chosen(m, userId, projectEditIds(edit));
    const data = editProject(emptyProject(''), observations.map(source), edit);
    return snapshot(await this.store(m, userId, data), data, observations);
  }

  async update(
    m: EntityManager,
    userId: number,
    id: number,
    revision: string,
    edit: ProjectEdit,
  ) {
    size(edit);
    const state = await this.load(m, userId, id, projectEditIds(edit));
    current(revision, state.project);
    const data = editProject(state.project, state.all.map(source), edit);
    const changed = projectEditedSessions([edit]);
    const entity = await this.store(m, userId, data, state, changed);
    const keep = new Set(data.members.map((x) => x.observationId));
    return snapshot(
      entity,
      data,
      state.all.filter((o) => keep.has(o.id)),
    );
  }

  /** One write for a project already edited in memory (an MCP batch). */
  async replace(
    m: EntityManager,
    userId: number,
    id: number,
    revision: string,
    data: ProjectData,
    editedSeconds = new Set<number>(),
  ) {
    size(data);
    const state = await this.load(
      m,
      userId,
      id,
      data.members.map((x) => x.observationId),
    );
    current(revision, state.project);
    const entity = await this.store(m, userId, data, state, editedSeconds);
    const keep = new Set(data.members.map((x) => x.observationId));
    return snapshot(
      entity,
      data,
      state.all.filter((o) => keep.has(o.id)),
    );
  }

  async copy(
    m: EntityManager,
    userId: number,
    id: number,
    revision: string,
    name: string,
  ) {
    const { project, observations } = await this.load(m, userId, id);
    current(revision, project);
    const data = editProject(project, observations.map(source), { name });
    return snapshot(await this.store(m, userId, data), data, observations);
  }

  async remove(m: EntityManager, userId: number, id: number, revision: string) {
    const { project, entity } = await this.load(m, userId, id);
    current(revision, project);
    const result = await m.delete(ProjectEntity, {
      id,
      userId,
      revision: entity.revision,
    });
    if (!result.affected) throw new ConflictException('PROJECT_CONFLICT');
    return { id };
  }

  async read(m: EntityManager, userId: number, id: number) {
    const { project, observations } = await this.load(m, userId, id, [], false);
    return {
      project,
      sources: observations.map(source),
      unreadable: unreadable(observations),
    };
  }

  private async readings(m: EntityManager, ids: number[], full: boolean) {
    const grouped = new Map<number, Reading[]>();
    if (!ids.length) return grouped;
    const query = m
      .createQueryBuilder(Reading, 'r')
      .where('r.observationId IN (:...ids)', { ids });
    query.select(['r.id', 'r.name', 'r.sortOrder', 'r.dateTime', 'r.type']);
    if (full) query.addSelect('r.description');
    const { raw, entities } = await query
      .addSelect('r.observationId', 'parent')
      .getRawAndEntities();
    entities.forEach((r, i) => {
      const id = Number(raw[i].parent);
      const list = grouped.get(id) ?? [];
      list.push(r);
      grouped.set(id, list);
    });
    return grouped;
  }

  /** Bound hydration, in particular when several large chronicles are adjacent. */
  private async readingBatches(m: EntityManager, observations: Observation[]) {
    if (!observations.length) return [];
    const counts = await m
      .createQueryBuilder(Reading, 'r')
      .select('r.observationId', 'parent')
      .addSelect('COUNT(*)', 'total')
      .where('r.observationId IN (:...ids)', {
        ids: observations.map((o) => o.id),
      })
      .groupBy('r.observationId')
      .getRawMany<{ parent: number; total: string | number }>();
    const sizes = new Map(
      counts.map((c) => [Number(c.parent), Number(c.total)]),
    );
    const batches: Observation[][] = [];
    let size = 0,
      total = 0;
    for (const o of observations) {
      const count = sizes.get(o.id) ?? 0;
      total += count;
      if (
        count > 100000 ||
        total > (isWebMode() ? PROJECT_WEB_MAX_READINGS : 2000000)
      )
        throw new ProjectError(
          isWebMode() && count <= 100000
            ? 'PROJECT_TOO_MANY_READINGS'
            : 'PROJECT_TOO_LARGE',
        );
      if (!batches.length || size + count > 50000) {
        batches.push([]);
        size = 0;
      }
      batches[batches.length - 1].push(o);
      size += count;
    }
    return batches;
  }

  private prepare(
    m: EntityManager,
    userId: number,
    observations: Observation[],
  ) {
    return heavy(userId, async () => {
      const chronicles = [];
      for (const batch of await this.readingBatches(m, observations)) {
        const readings = await this.readings(
          m,
          batch.map((o) => o.id),
          false,
        );
        for (const o of batch) {
          await breathe();
          chronicles.push(
            prepareProjectChronicle(
              { ...o, items: itemsOf(o) },
              readings.get(o.id) ?? [],
            ),
          );
        }
      }
      return chronicles;
    });
  }

  /** `readOnly` : no lock on the chronicles while computing (HTTP and MCP reads). */
  async analysis(
    m: EntityManager,
    userId: number,
    id: number,
    readOnly = false,
  ) {
    const { project, observations } = await this.load(
      m,
      userId,
      id,
      [],
      !readOnly,
    );
    const chronicles = await this.prepare(m, userId, observations);
    await breathe();
    return {
      project,
      chronicles,
      duplicates: projectDuplicates(project, chronicles),
      unreadable: unreadable(observations),
    };
  }

  /** Every chronicle of the account, to choose from. Its period comes from the same
   * function as in a project, given only the readings that set it: the sessions, and
   * the first and the last reading. */
  async candidates(
    m: EntityManager,
    userId: number,
  ): Promise<ProjectCandidate[]> {
    idCheck(userId);
    const observations = await this.described(m, userId);
    const query = () =>
      m
        .createQueryBuilder(Reading, 'r')
        .innerJoin('r.observation', 'o', 'o.userId = :userId', { userId });
    const { raw, entities } = await query()
      .select(['r.id', 'r.sortOrder', 'r.dateTime', 'r.type'])
      .addSelect('r.observationId', 'parent')
      .where('r.type IN (:...types)', {
        types: [ReadingTypeEnum.START, ReadingTypeEnum.STOP],
      })
      .getRawAndEntities();
    const sessions = new Map<number, Reading[]>();
    entities.forEach((r, i) => {
      const id = Number(raw[i].parent);
      sessions.set(id, [...(sessions.get(id) ?? []), r]);
    });
    const data = `CASE WHEN r.type = '${ReadingTypeEnum.DATA}' AND (r.name IS NULL OR r.name NOT LIKE '#%') THEN r.dateTime END`;
    const rows = await query()
      .select('r.observationId', 'parent')
      .addSelect('MIN(r.dateTime)', 'first')
      .addSelect('MAX(r.dateTime)', 'last')
      .addSelect(`MIN(${data})`, 'firstData')
      .addSelect(`MAX(${data})`, 'lastData')
      .groupBy('r.observationId')
      .getRawMany<Record<string, Date | string | number | null>>();
    const bounds = new Map(rows.map((r) => [Number(r.parent), r]));
    // Each database writes a raw date in its own way.
    const { driver } = m.connection;
    const column = m.connection
      .getMetadata(Reading)
      .findColumnWithPropertyName('dateTime');
    const instant = (id: number, key: string): Date[] => {
      const value = bounds.get(id)?.[key];
      return value == null || !column
        ? []
        : [driver.prepareHydratedValue(value, column)];
    };
    return observations.map((o) => {
      const { name, items, parcours, startMs, timeZone, elapsed } =
        prepareProjectChronicle({ ...o, items: itemsOf(o) }, [
          ...(sessions.get(o.id) ?? []),
          ...[...instant(o.id, 'first'), ...instant(o.id, 'last')].map(
            (dateTime) => ({ dateTime, name: '', type: ReadingTypeEnum.DATA }),
          ),
        ]);
      const from = instant(o.id, 'firstData')[0]?.getTime() ?? Infinity;
      const to = instant(o.id, 'lastData')[0]?.getTime() ?? -Infinity;
      return {
        id: o.id,
        name,
        items,
        parcours,
        startMs,
        timeZone,
        elapsed,
        empty: startMs === null || to < startMs || from > startMs + elapsed,
        unreadable: !parsedItems(o),
      };
    });
  }

  /** Resolve the same protocol projection for MCP edits and new projects. */
  private async chosen(
    m: EntityManager,
    userId: number,
    observationIds: number[],
  ) {
    idCheck(userId);
    if (!Array.isArray(observationIds)) throw new ProjectError();
    const ids = projectEditIds({ add: observationIds });
    await lockObservationOwner(m, userId);
    const observations = await this.owned(m, userId, ids);
    if (observations.length !== ids.length) missing();
    return observations;
  }

  async candidateSources(m: EntityManager, userId: number, ids: number[]) {
    return (await this.chosen(m, userId, ids)).map(source);
  }

  /** MCP dry runs use the same batches, limits and periods as a saved project. */
  async simulate(m: EntityManager, userId: number, data: ProjectData) {
    size(data);
    await lockObservationOwner(m, userId);
    const ids = data.members.map((member) => member.observationId);
    const observations = await this.owned(m, userId, ids);
    if (observations.length !== ids.length) missing();
    return this.prepare(m, userId, observations);
  }

  async exportFile(m: EntityManager, userId: number, id: number) {
    const { project, observations } = await this.load(m, userId, id, [], false);
    return heavy(userId, async () => {
      for (const o of observations)
        if (!parsedItems(o))
          throw new ProjectError('PROJECT_EXPORT_CHRONICLE', o.name);
      const maxBytes = projectFileMaxBytes(isWebMode());
      let bytes = 0;
      const chronicles = [];
      for (const batch of await this.readingBatches(m, observations)) {
        const readingsById = await this.readings(
          m,
          batch.map((o) => o.id),
          true,
        );
        for (const o of batch) {
          await breathe();
          const readings = readingsById.get(o.id);
          const chronic = buildChronicExport({
            ...o,
            readings,
            protocol: o.protocol
              ? { ...o.protocol, name: o.protocol.name || o.name }
              : null,
          });
          bytes += Buffer.byteLength(JSON.stringify(chronic));
          if (bytes > maxBytes) throw new ProjectError('PROJECT_TOO_LARGE');
          chronicles.push(chronic);
        }
      }
      await breathe();
      // The import limit also covers project settings, bindings and JSON syntax.
      const content = writeProjectFile(
        project,
        observations.map(source),
        chronicles,
      );
      if (Buffer.byteLength(content) > maxBytes)
        throw new ProjectError('PROJECT_TOO_LARGE');
      return content;
    });
  }

  /** `file` vient de `readProjectUpload` : déjà contrôlé, relevés comptés. */
  async importFile(m: EntityManager, userId: number, file: ProjectFile) {
    idCheck(userId);
    if (isWebMode()) {
      let total = 0;
      for (const c of file.chronicles) total += c.readings?.length ?? 0;
      if (total > PROJECT_WEB_MAX_READINGS)
        throw new ProjectError('PROJECT_TOO_MANY_READINGS');
    }
    const data = await insertProjectFile(m, userId, file);
    const names = new Set(
      (
        await m.find(ProjectEntity, {
          select: { name: true },
          where: { userId },
        })
      ).map((p) => p.name),
    );
    const base = data.name;
    for (let n = 2; names.has(data.name); n++) {
      const suffix = ' (' + n + ')';
      data.name = base.slice(0, 256 - suffix.length) + suffix;
    }
    const observations = await this.owned(
      m,
      userId,
      data.members.map((x) => x.observationId),
    );
    return {
      ...snapshot(await this.store(m, userId, data), data, observations),
      chroniclesCreated: observations.length,
    };
  }
}
