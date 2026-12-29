import {
  All,
  Controller,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { QuietErrorsFilter } from './quiet-errors.filter';
import { PublicWebRoute } from '@users/guards/web-route.guard';
import type { Request, Response } from 'express';
import { McpToolError } from '../contracts/errors';
import { GrantContext, McpDb } from '../db/mcp-db';
import { McpServerFactory } from '../server/mcp-server';
import { secondsToNextMinute } from './limits';
import { McpRequest, McpTokenGuard, unauthorized } from './mcp-token.guard';
import { ReadingsBudget } from './readings-budget';
import { AccountTurns, Place } from './turns';

const MAX_BODY = 8 * 1024 * 1024;

/** Route des applications d'IA. L'identité vient du jeton, et de lui seul. */
@Controller()
@UseFilters(QuietErrorsFilter)
export class McpWebController {
  private readonly turns = new AccountTurns();

  constructor(
    private readonly server: McpServerFactory,
    private readonly budget: ReadingsBudget,
    private readonly db: McpDb,
  ) {}

  @All('mcp')
  @PublicWebRoute()
  @UseGuards(McpTokenGuard)
  async handle(@Req() req: McpRequest, @Res() res: Response): Promise<void> {
    const ctx = req.mcp;
    // Impossible derrière la garde ; sans elle, rien ne doit passer.
    if (!ctx) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      res.status(405).json({ error: 'method_not_allowed' });
      return;
    }
    // Prise avant la lecture : elle borne aussi les corps gardés en mémoire.
    const place = this.turns.enter(ctx.userId);
    if (!place) {
      res.setHeader('Connection', 'close');
      busy(res, undefined);
      return;
    }
    try {
      const body = await readJson(req);
      if (typeof body === 'number') refuseBody(res, body);
      else await this.answer(req, res, ctx, body, place);
    } finally {
      place.leave();
    }
  }

  private async answer(
    req: McpRequest,
    res: Response,
    ctx: GrantContext,
    body: object,
    place: Place,
  ): Promise<void> {
    const calls = [body].flat().filter(isToolCall);
    if (!calls.length) {
      // Léger, ou flux gardé ouvert (`subscriptions/listen`) : hors de la file.
      place.leave();
      await this.server.handle(req, res, ctx, body);
      return;
    }
    // Un lot, permis par les anciens protocoles, contournerait file et débits.
    if (calls.length > 1) {
      rpcError(res, 400, null, -32600, 'Send one tool call per request');
      return;
    }
    const [{ id, params }] = calls;
    if (!(await this.budget.take(ctx.userId, params?.arguments))) {
      const wait = secondsToNextMinute();
      res.setHeader('Retry-After', String(wait));
      rpcError(
        res,
        429,
        id,
        BUSY,
        `Too much work on large chronicles in one minute. Nothing was done. Try again in ${wait} seconds.`,
      );
      return;
    }
    if (!(await place.turn())) {
      busy(res, id);
      return;
    }
    if (res.destroyed) return;
    // La garde a vérifié l'accès à l'arrivée, avant la lecture du corps et
    // l'attente du tour. Une écriture le revérifie sous verrou ; une lecture
    // ne doit pas non plus partir après une coupure.
    if (await this.cut(ctx)) {
      const refusal = unauthorized(res, true);
      res.status(refusal.getStatus()).json(refusal.getResponse());
      return;
    }
    await this.server.handle(req, unattended(res), ctx, body);
  }

  private async cut(ctx: GrantContext): Promise<boolean> {
    try {
      await this.db.read((manager) => this.db.assertEnabled(manager, ctx));
      return false;
    } catch (error) {
      if (error instanceof McpToolError && error.code === 'MCP_DISABLED') {
        return true;
      }
      throw error;
    }
  }
}

interface ToolCall {
  id?: unknown;
  params?: { arguments?: unknown };
}

const isToolCall = (message: unknown): message is ToolCall =>
  (message as { method?: unknown } | null)?.method === 'tools/call';

/** Code JSON-RPC laissé aux serveurs. */
const BUSY = -32000;
const RETRY_AFTER = 5;

function rpcError(
  res: Response,
  status: number,
  id: unknown,
  code: number,
  message: string,
): void {
  res.status(status).json({
    jsonrpc: '2.0',
    id: typeof id === 'string' || typeof id === 'number' ? id : null,
    error: { code, message },
  });
}

function busy(res: Response, id: unknown): void {
  res.setHeader('Retry-After', String(RETRY_AFTER));
  rpcError(
    res,
    429,
    id,
    BUSY,
    'ActoGraph is still working on earlier calls from this account. Nothing was done. Send calls one at a time, and try again in a few seconds.',
  );
}

function refuseBody(res: Response, status: number): void {
  // Le reste de l'envoi n'est pas lu : la connexion ne peut pas resservir.
  res.setHeader('Connection', 'close');
  rpcError(
    res,
    status,
    null,
    status === 400 ? -32700 : -32600,
    status === 413 ? 'Request too large' : 'Invalid JSON body',
  );
}

/**
 * Le SDK rend la main dès que le client raccroche, alors que l'outil travaille
 * encore : raccrocher libérerait le tour, et une rafale passerait quand même.
 * Le départ du client lui est donc caché, et ce qu'il écrit ensuite, perdu.
 */
function unattended(res: Response): Response {
  return new Proxy(res, {
    get(target, key) {
      if (key === 'destroyed') return false;
      if (key === 'write') {
        return (chunk: Uint8Array) => target.destroyed || target.write(chunk);
      }
      if (key === 'on') {
        return (event: string, listener: () => void) => {
          if (event === 'close') return;
          target.on(event, listener);
          // Plus rien ne se videra : ne pas attendre pour toujours.
          if (event === 'drain') target.on('close', listener);
        };
      }
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/** Corps analysé, ou code HTTP du refus. */
async function readJson(req: Request): Promise<object | 400 | 413 | 415> {
  if (req.headers['content-encoding']) return 415;
  if (Number(req.headers['content-length']) > MAX_BODY) return 413;
  const text = await new Promise<string | 413 | 400>((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        req.pause();
        resolve(413);
      } else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(400));
    req.on('close', () => resolve(400));
  });
  if (typeof text !== 'string') return text;
  try {
    const body: unknown = JSON.parse(text);
    return typeof body === 'object' && body !== null ? body : 400;
  } catch {
    return 400;
  }
}
