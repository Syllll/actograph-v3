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
import { McpServerFactory } from '../server/mcp-server';
import { McpRequest, McpTokenGuard } from './mcp-token.guard';

const MAX_BODY = 8 * 1024 * 1024;

/** Route des applications d'IA. L'identité vient du jeton, et de lui seul. */
@Controller()
@UseFilters(QuietErrorsFilter)
export class McpWebController {
  constructor(private readonly server: McpServerFactory) {}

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
    const body = await readJson(req);
    if (typeof body === 'number') {
      // Le reste de l'envoi n'est pas lu : la connexion ne peut pas resservir.
      res.setHeader('Connection', 'close');
      res.status(body).json({
        jsonrpc: '2.0',
        id: null,
        error: {
          code: body === 400 ? -32700 : -32600,
          message: body === 413 ? 'Request too large' : 'Invalid JSON body',
        },
      });
      return;
    }
    await this.server.handle(req, res, ctx, body);
  }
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
