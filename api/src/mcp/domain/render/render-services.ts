import { Injectable } from '@nestjs/common';
import type { McpContext } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import { McpDb } from '../../db/mcp-db';
import { OwnedChronicles } from '../owned-chronicles';
import {
  assertProtocolReadable,
  countRowsOf,
  loadView,
} from '../read/chronicle-view';
import {
  assertDrawable,
  describeGraph,
  GraphRequest,
  readGraphRequest,
} from './graph-request';
import { HeavyQueue } from './heavy-queue';
import { MAX_PNG_BYTES, MAX_WAITING, RENDER_LIMITS } from './limits';
import { RenderWorkerHost } from './worker-host';

export interface RenderedGraph {
  /** Nom de la chronique, pour un fichier. */
  name: string;
  description: Record<string, unknown>;
  svg: string;
  png?: Uint8Array;
}

/**
 * Rendu du graphe, offert aux outils (`deps.render`). Rien n'est chargé avant
 * le premier appel : le moteur vit dans un fil à part.
 */
@Injectable()
export class RenderServices {
  constructor(
    private readonly db: McpDb,
    private readonly chronicles: OwnedChronicles,
    private readonly host: RenderWorkerHost,
    private readonly queue: HeavyQueue,
  ) {}

  /** L'image que produirait l'export de l'application. */
  async render(
    ctx: McpContext,
    id: string,
    request: GraphRequest,
  ): Promise<RenderedGraph> {
    const limits = RENDER_LIMITS[ctx.door];
    const deps = { db: this.db, chronicles: this.chronicles };
    const [rows] = await countRowsOf(ctx, deps, [id]);
    assertDrawable(id, rows, limits);
    const view = await loadView(ctx, deps, id);
    assertProtocolReadable(view);
    const { period, width, height, legend } = readGraphRequest(
      view,
      request,
      limits,
    );
    const { chronicle, clock } = view;
    const result = await this.queue.runRender(
      {
        kind: 'render',
        userId: ctx.userId,
        perAccount: limits.perAccount,
        maxWaiting: MAX_WAITING,
        busy,
      },
      limits.rendersPerMinute,
      () =>
        this.host.render(
          {
            chronicle: {
              name: chronicle.name,
              mode: chronicle.mode,
              // Sans fuseau enregistré, le moteur prendrait celui du serveur.
              meta:
                clock.mode === 'calendar'
                  ? { ...chronicle.meta, timeZone: clock.timeZone }
                  : chronicle.meta,
              protocolItems: chronicle.protocol?.items || '[]',
              readings: view.readings.map((reading) => ({
                id: reading.id,
                type: reading.type,
                name: reading.name,
                dateTime: reading.dateTime,
                sortOrder: reading.sortOrder,
              })),
            },
            width,
            height,
            legend,
            // Tout ce qui n'est pas professionnel est marqué.
            studentAccess: ctx.access !== 'professional',
            timeRange: period,
            png: request.format !== 'svg',
            maxPixels: limits.maxPixels,
            maxPngBytes: MAX_PNG_BYTES,
          },
          limits,
        ),
    );
    return {
      name: chronicle.name,
      description: {
        ...describeGraph(view, result, { legend, asked: !!period }),
        ...(ctx.access !== 'professional' && {
          studentAccess: true,
          studentAccessNote:
            'The graph carries the "Accès étudiant" (student access) mention. A professional ActoGraph licence removes it.',
        }),
      },
      svg: result.svg,
      png: result.png?.data,
    };
  }
}

const busy = () =>
  new McpToolError(
    'RENDER_BUSY',
    'ActoGraph is already drawing other graphs. Nothing is wrong with your arguments: wait for the graphs you asked for, then retry in about 15 seconds. Draw graphs one at a time.',
  );
