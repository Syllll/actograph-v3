import { Injectable } from '@nestjs/common';
import type { McpContext } from '../../contracts/context';
import { ChronicleView, assertProtocolReadable } from '../read/chronicle-view';
import { describeGraph, GraphRequest, readGraphRequest } from './graph-request';
import { MAX_PNG_BYTES, RENDER_LIMITS } from './limits';
import { RenderQueue } from './render-queue';
import { RenderWorkerHost } from './worker-host';

export interface RenderedGraph {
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
  private readonly queue = new RenderQueue();

  constructor(private readonly host: RenderWorkerHost) {}

  /** L'image que produirait l'export de l'application. */
  async render(
    ctx: McpContext,
    view: ChronicleView,
    request: GraphRequest,
  ): Promise<RenderedGraph> {
    const limits = RENDER_LIMITS[ctx.door];
    assertProtocolReadable(view);
    const { period, width, height, legend } = readGraphRequest(
      view,
      request,
      limits,
    );
    const { chronicle, clock } = view;
    const result = await this.queue.run(
      ctx.userId,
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
            timeRange: period,
            png: request.format !== 'svg',
            maxPixels: limits.maxPixels,
            maxPngBytes: MAX_PNG_BYTES,
          },
          limits,
        ),
    );
    return {
      description: describeGraph(view, result, { legend, asked: !!period }),
      svg: result.svg,
      png: result.png?.data,
    };
  }
}
