import type { Provider, Type } from '@nestjs/common';
import { isWebMode } from 'config/mode';
import { McpActivityService } from './activity.service';
import { McpEntitlement } from './entitlement';
import { McpAdminController } from './mcp-admin.controller';
import { McpSettingsService } from './settings.service';

/** Activation par utilisateur et routes `/mcp-admin/*` de l'interface. */
export const SETTINGS_PROVIDERS: Provider[] = [
  McpEntitlement,
  McpSettingsService,
  McpActivityService,
];

/** Sur le web, sans adresse publique, la fonction n'existe pas du tout. */
export const SETTINGS_CONTROLLERS: Type<unknown>[] =
  !isWebMode() || process.env.MCP_PUBLIC_URL ? [McpAdminController] : [];
