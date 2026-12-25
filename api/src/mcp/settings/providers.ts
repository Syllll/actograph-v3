import type { Provider, Type } from '@nestjs/common';
import { isWebMode } from 'config/mode';
import { McpActivityService } from './activity.service';
import { McpEntitlement } from './entitlement';
import {
  McpAbsentController,
  McpAdminController,
} from './mcp-admin.controller';
import { McpSettingsService } from './settings.service';

/** Activation par utilisateur et routes `/mcp-admin/*` de l'interface. */
export const SETTINGS_PROVIDERS: Provider[] = [
  McpEntitlement,
  McpSettingsService,
  McpActivityService,
];

/** Sur le web, sans adresse publique, une seule route dit que rien n'existe. */
export const SETTINGS_CONTROLLERS: Type<unknown>[] =
  !isWebMode() || process.env.MCP_PUBLIC_URL
    ? [McpAdminController]
    : [McpAbsentController];
