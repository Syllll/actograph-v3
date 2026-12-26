import {
  analyzeProject,
  editProject,
  emptyProject,
  ProjectError,
  Project,
  ProjectData,
  ProjectFile,
  prepareProjectChronicle,
  ObservationModeEnum,
  projectDuplicates,
  ProjectSource,
  projectMessages,
} from '@actograph/core';
import { ProjectsService } from '@core/projects/projects.service';
import { Injectable, ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { McpCallContext } from '../../contracts/tool';
import {
  formatChronicleId,
  formatProjectChange,
  formatProjectId,
  parseChronicleId,
  parseProjectId,
} from '../../contracts/ids';
import { McpDb } from '../../db/mcp-db';
import { toCoreReadings } from '../read/chronicle-view';
import { countRows } from '../read/readings-store';
import { OwnedChronicles } from '../owned-chronicles';
import { Confirmations, quoteName } from '../write/confirmations';
import { Interventions } from '../write/interventions';
import { Problems } from '../write/problems';
import { describeEvicted } from '../write/write-report';
import { EditRequest, editProblem, parseEdits } from './edits';
import { ProjectHistory } from './history';
import { paged, Page, projectWarnings, Report, report } from './report';
import { projectFailure, projectSnapshot } from './storage';

class Trial extends Error {
  constructor(readonly result: Record<string, unknown>) {
    super();
  }
}

@Injectable()
export class McpProjects {
  constructor(
    private db: McpDb,
    private service: ProjectsService,
    private chronicles: OwnedChronicles,
    private confirmations: Confirmations,
    private interventions: Interventions,
    readonly history: ProjectHistory,
  ) {}

  /** L'ouverture peut mémoriser les nouvelles associations. Le service reçoit
   * toujours le gestionnaire MCP, jamais une deuxième transaction. */
  private run<T>(ctx: McpCallContext, fn: (m: EntityManager) => Promise<T>) {
    return this.db
      .write([], async (m) => {
        await this.db.assertEnabled(m, ctx);
        return fn(m);
      })
      .catch(projectFailure);
  }

  list(ctx: McpCallContext, input: Page & { chronicleId?: string }) {
    return this.run(ctx, async (m) => {
      const { userId, door } = ctx;
      const id =
        input.chronicleId === undefined
          ? undefined
          : parseChronicleId(door, input.chronicleId);
      const list = await this.service.list(m, userId, id);
      return paged(
        { total: list.length },
        {
          projects: list.map(({ id, name, updatedAt, observationIds }) => ({
            projectId: formatProjectId(door, id),
            name,
            updatedAt,
            chronicleIds: observationIds.map((x) => formatChronicleId(door, x)),
          })),
        },
        input,
      );
    });
  }

  async read(ctx: McpCallContext, input: Report, stats = false) {
    const { door, userId } = ctx;
    const id = parseProjectId(door, input.projectId);
    const { project, chronicles, duplicates } = await this.run(ctx, (m) =>
      this.service.analysis(m, userId, id),
    );
    try {
      return report(door, project, chronicles, duplicates, input, stats);
    } catch (e) {
      return projectFailure(e);
    }
  }

  export(ctx: McpCallContext, projectId: string) {
    return this.run(ctx, async (m) => {
      const content = await this.service.exportFile(
        m,
        ctx.userId,
        parseProjectId(ctx.door, projectId),
      );
      // Comme export_chronicle, aucun chemin du poste transmis à l'assistant.
      const file: ProjectFile = JSON.parse(content);
      let hasVideo = false;
      for (const c of file.chronicles) {
        if (c.observation.videoPath) hasVideo = true;
        delete c.observation.videoPath;
      }
      return {
        title: file.project.name,
        content: JSON.stringify(file),
        hasVideo,
      };
    });
  }

  /** preview HTTP ne renvoie que les doublons, sans statuts ni mesures.
   * Pour la simulation, préparer les mêmes lignes sans créer de projet. */
  private async preview(
    m: EntityManager,
    ctx: McpCallContext,
    data: ProjectData,
    sources: ProjectSource[],
  ) {
    const byId = new Map(sources.map((o) => [o.id, o]));
    const chronicles = [];
    let total = 0;
    for (const { observationId } of data.members) {
      const source = byId.get(observationId);
      if (!source) throw new ProjectError();
      const { rows } = await countRows(m, source);
      total += rows;
      if (rows > 100000 || total > 2000000)
        throw new ProjectError('PROJECT_TOO_LARGE');
      const o = await this.chronicles.load(m, ctx.userId, observationId, {
        readings: true,
      });
      chronicles.push(
        prepareProjectChronicle(
          {
            ...source,
            mode: o.mode as ObservationModeEnum,
            meta: o.meta,
            videoPath: o.hasVideo ? 'video' : null,
          },
          toCoreReadings(o),
        ),
      );
    }
    return projectWarnings(
      analyzeProject(data, chronicles),
      projectDuplicates(data, chronicles),
    );
  }

  async edit(
    ctx: McpCallContext,
    input: EditRequest,
  ): Promise<Record<string, unknown>> {
    const { door, userId } = ctx;
    const { action, dryRun } = input;
    const tool = 'edit_project';
    try {
      return await this.confirmations.guard(ctx, () =>
        this.run(ctx, async (m) => {
          if (!dryRun) {
            const replay = await this.history.replay(m, ctx, tool, input);
            if (replay) return replay;
          }
          const creating = action === 'create' || action === 'copy';
          await this.interventions.assertWithinLimits(m, userId, {
            writes: 1,
            creations: creating ? 1 : 0,
          });
          if (dryRun) this.interventions.noteDryRun(ctx);
          const problems = new Problems();
          const { ids, edits } = parseEdits(door, input, problems);
          const id =
            input.projectId === undefined
              ? undefined
              : parseProjectId(door, input.projectId);
          const current = id
            ? await this.service.read(m, userId, id)
            : undefined;
          if (current && current.project.revision !== input.revision)
            throw new ConflictException();
          const before =
            !creating && id ? await projectSnapshot(m, userId, id) : null;
          const owned = await this.chronicles.ownedIds(m, userId, [
            ...ids.keys(),
          ]);
          for (const [key, field] of ids)
            if (!owned.has(key))
              problems.add({
                field,
                code: 'NOT_FOUND',
                message: projectMessages.en.PROJECT_NOT_FOUND,
              });
          problems.throwIfAny();

          let data: ProjectData =
            current?.project ?? emptyProject(input.name ?? '');
          let saved: Project | undefined;
          let warnings: string[] = [];
          if (action === 'delete' && current) {
            if (!dryRun) {
              await this.confirmations.require(m, ctx, {
                tool,
                targets: [],
                operation: { action, id, revision: current.project.revision },
                ticket: input.confirmationTicket,
                sayToUser: `Delete project ${quoteName(
                  data.name,
                )}, including its criteria and matches? All chronicles will be kept. You can undo this for 30 days.`,
              });
              await this.service.remove(
                m,
                userId,
                current.project.id,
                current.project.revision,
              );
            }
          } else {
            const sources = [...(current?.sources ?? [])];
            const known = new Set(sources.map((o) => o.id));
            const extra = [...ids.keys()].filter((x) => !known.has(x));
            for (let i = 0; i < extra.length; i += 300)
              sources.push(
                ...(
                  await this.service.preview(m, userId, extra.slice(i, i + 300))
                ).sources,
              );
            if (creating)
              data = editProject(data, sources, { name: input.name });
            edits.forEach((op, i) => {
              try {
                if (!Object.keys(op).length) throw new ProjectError();
                data = editProject(data, sources, op);
              } catch (e) {
                editProblem(problems, i, e);
              }
            });
            problems.throwIfAny();
            if (dryRun) {
              warnings = await this.preview(m, ctx, data, sources);
            } else {
              if (action === 'create')
                saved = await this.service.create(m, userId, {
                  name: data.name,
                });
              else if (current)
                saved =
                  action === 'copy'
                    ? await this.service.copy(
                        m,
                        userId,
                        current.project.id,
                        current.project.revision,
                        data.name,
                      )
                    : current.project;
              if (!saved) throw new ProjectError();
              for (const op of edits)
                saved = await this.service.update(
                  m,
                  userId,
                  saved.id,
                  saved.revision,
                  op,
                );
              const analysis = await this.service.analysis(m, userId, saved.id);
              warnings = projectWarnings(
                analyzeProject(analysis.project, analysis.chronicles),
                analysis.duplicates,
              );
            }
          }
          const result = {
            status: dryRun ? 'dry_run' : 'done',
            name: data.name,
            chronicleCount: data.members.length,
            warnings,
            ...(saved && {
              projectId: formatProjectId(door, saved.id),
              revision: saved.revision,
            }),
            ...(action === 'delete' && {
              projectId: input.projectId,
              chroniclesKept: true,
              ...(dryRun && { requiresConfirmation: true }),
            }),
          };
          // Annule aussi toute association automatique que l'ouverture aurait apprise.
          if (dryRun) throw new Trial(result);
          const projectId = saved?.id ?? id;
          if (!projectId) throw new ProjectError();
          const summary =
            {
              create: 'Created',
              copy: 'Copied',
              edit: 'Edited',
              delete: 'Deleted',
            }[action] +
            ' project ' +
            quoteName(data.name);
          const change = await this.history.record(
            m,
            ctx,
            tool,
            input,
            projectId,
            creating ? 'create' : action === 'delete' ? 'delete' : 'modify',
            summary,
            before,
            result,
          );
          warnings.push(...describeEvicted(change.lost));
          return {
            ...result,
            interventionId: formatProjectChange(door, change.id),
          };
        }),
      );
    } catch (e) {
      if (e instanceof Trial) return e.result;
      throw e;
    }
  }
}
