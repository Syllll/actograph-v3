import type { Provider, Type } from '@nestjs/common';
import { webDoorConfig } from '../web/config';
import { McpFilesController } from './files.controller';
import { McpFiles } from './mcp-files.service';
import { WebFiles } from './web-files.service';

export const FILE_PROVIDERS: Provider[] = [WebFiles, McpFiles];

/** Comme le reste de la porte web : absente sans `MCP_PUBLIC_URL`. */
export const FILE_CONTROLLERS: Type<unknown>[] = webDoorConfig()
  ? [McpFilesController]
  : [];
