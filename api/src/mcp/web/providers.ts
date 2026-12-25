import type { Provider, Type } from '@nestjs/common';
import { WebAccess } from './access.service';
import { WebAuthorization } from './authorization.service';
import { WebClients } from './clients.service';
import { webDoorConfig } from './config';
import { WebGrants } from './grants.service';
import { McpTokenGuard } from './mcp-token.guard';
import { McpWebController } from './mcp-web.controller';
import { HttpsMetadataFetcher, MetadataFetcher } from './metadata-fetcher';
import { OAuthController } from './oauth.controller';
import { OAuthLimitGuard } from './oauth-limit.guard';
import { WebDoorPurge } from './purge';
import { ReadingsBudget } from './readings-budget';
import { McpWebAdminController } from './web-admin.controller';

const exists = webDoorConfig() !== null;

/** Porte web : autorisation OAuth et route `/mcp`. Absente sans `MCP_PUBLIC_URL`. */
export const WEB_CONTROLLERS: Type<unknown>[] = exists
  ? [OAuthController, McpWebController, McpWebAdminController]
  : [];

export const WEB_PROVIDERS: Provider[] = exists
  ? [
      { provide: MetadataFetcher, useClass: HttpsMetadataFetcher },
      WebAccess,
      WebAuthorization,
      WebClients,
      WebGrants,
      McpTokenGuard,
      OAuthLimitGuard,
      ReadingsBudget,
      WebDoorPurge,
    ]
  : [];
