import { Injectable } from '@nestjs/common';
import type { McpContext } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import { McpDb } from '../../db/mcp-db';
import { McpFiles } from '../../files/mcp-files.service';
import { OwnedChronicles } from '../owned-chronicles';
import {
  deliver,
  DeliveredDocument,
  DeliverOptions,
  ProducedDocument,
} from './deliver';
import type { ExportedChronicle, ExportFormat } from './export-document';
import { READ_LIMITS } from './limits';
import { ReadEngine } from './read-engine';
import { readingsPage, ReadingsRequest } from './readings-page';
import type { StatisticsRequest } from './statistics';
import { assertRequest, statisticsReport } from './statistics-report';

/** Au-delà, un calcul occuperait l'API trop longtemps. */
const INLINE_ROWS = 2_000;
/** Une description ne fait qu'un passage : elle coûte dix fois moins. */
const INLINE_DESCRIBE_ROWS = 10_000;

/** Services de lecture offerts aux outils (`deps.read`). */
@Injectable()
export class ReadServices {
  constructor(
    private readonly db: McpDb,
    private readonly chronicles: OwnedChronicles,
    private readonly engine: ReadEngine,
    private readonly files: McpFiles,
  ) {}

  /** Passage obligé de tout document rendu à l'IA. */
  deliver(
    ctx: McpContext,
    document: ProducedDocument,
    options?: DeliverOptions,
  ): Promise<DeliveredDocument> {
    return deliver(this.files, ctx, document, options);
  }

  describe(ctx: McpContext, id: string): Promise<Record<string, unknown>> {
    return this.engine.run(
      ctx,
      [id],
      { kind: 'describe', now: new Date() },
      { inlineRows: INLINE_DESCRIBE_ROWS },
      (compute) => compute(id),
    );
  }

  readings(
    ctx: McpContext,
    id: string,
    request: ReadingsRequest,
  ): Promise<Record<string, unknown>> {
    return readingsPage(
      ctx,
      { db: this.db, chronicles: this.chronicles },
      id,
      request,
    );
  }

  statistics(
    ctx: McpContext,
    ids: readonly string[],
    request: StatisticsRequest,
  ): Promise<Record<string, unknown>> {
    assertRequest(request);
    const unique = [...new Set(ids)];
    const { maxStatisticsRows } = READ_LIMITS[ctx.door];
    return this.engine.run(
      ctx,
      unique,
      { kind: 'statistics', request },
      {
        inlineRows: INLINE_ROWS,
        assertSize(rows) {
          const total = rows.reduce((sum, count) => sum + count, 0);
          if (total <= maxStatisticsRows) return;
          throw new McpToolError(
            'TOO_LARGE',
            unique.length > 1
              ? `These chronicles hold more than ${maxStatisticsRows} readings in total. Send fewer ids per call.`
              : `${unique[0]} holds ${total} readings, more than the ${maxStatisticsRows} that can be computed here. Tell the user to open the statistics in ActoGraph.`,
            { field: 'ids' },
          );
        },
      },
      (compute) => statisticsReport(unique, request, compute),
    );
  }

  export(
    ctx: McpContext,
    id: string,
    format: ExportFormat,
    delimiter: string,
  ): Promise<ExportedChronicle> {
    const { maxExportRows } = READ_LIMITS[ctx.door];
    return this.engine.run(
      ctx,
      [id],
      { kind: 'export', format, delimiter, now: new Date() },
      {
        inlineRows: INLINE_ROWS,
        assertSize([rows]) {
          // Le protocole ne grandit pas avec les relevés.
          if (rows <= maxExportRows || format === 'protocol_table') return;
          throw new McpToolError(
            'LIMIT_REACHED',
            `${id} has ${rows} rows (readings and session markers); exports are limited here to ${maxExportRows}. Tell the user to export it from ActoGraph itself, or read it by pages with get_readings.`,
          );
        },
      },
      (compute) => compute(id),
    );
  }
}
