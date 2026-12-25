import type { Provider, Type } from '@nestjs/common';
import { webDoorConfig } from '../web/config';
import { FileLimitGuard } from './file-limit.guard';
import { McpFilesController } from './files.controller';
import { McpFiles } from './mcp-files.service';
import { WebFileLinks } from './web-file-links.service';
import { WebFiles } from './web-files.service';

/** Comme le reste de la porte web : absent sans `MCP_PUBLIC_URL`. */
const exists = webDoorConfig() !== null;

export const FILE_PROVIDERS: Provider[] = [
  WebFiles,
  McpFiles,
  ...(exists ? [WebFileLinks, FileLimitGuard] : []),
];

export const FILE_CONTROLLERS: Type<unknown>[] = exists
  ? [McpFilesController]
  : [];
