import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { McpContext } from '../contracts/context';
import type { McpToolDefinition, McpToolDeps } from '../contracts/tool';
import { McpDb } from '../db/mcp-db';
import { OwnedChronicles } from '../domain/owned-chronicles';
import { ReadServices } from '../domain/read/read-services';
import { RenderServices } from '../domain/render/render-services';
import { WriteServices } from '../domain/write/write-services';
import { MCP_TOOLS } from '../tools';
import { loadSdk } from './load-sdk';
import { createRegistry } from './registry';
import type { McpHttp } from './sdk';

/**
 * Serveur MCP commun aux deux portes. La porte authentifie, puis passe la
 * demande et son contexte : aucune identité n'est lue dans la demande.
 */
@Injectable()
export class McpServerFactory implements OnModuleDestroy {
  readonly tools: ReadonlyMap<string, McpToolDefinition> =
    createRegistry(MCP_TOOLS);
  private readonly deps: McpToolDeps;
  private http?: Promise<McpHttp>;

  constructor(
    db: McpDb,
    chronicles: OwnedChronicles,
    read: ReadServices,
    render: RenderServices,
    write: WriteServices,
  ) {
    this.deps = { db, chronicles, read, render, write };
  }

  /** `body` : corps déjà lu et analysé, s'il l'a été en amont. */
  async handle(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: McpContext,
    body?: unknown,
  ): Promise<void> {
    this.http ??= loadSdk({
      tools: [...this.tools.values()],
      deps: this.deps,
    }).catch((error) => {
      // Un chargement raté ne doit pas condamner les demandes suivantes.
      this.http = undefined;
      throw error;
    });
    await (await this.http).handle(req, res, ctx, body);
  }

  async onModuleDestroy(): Promise<void> {
    await (await this.http)?.close();
  }
}
