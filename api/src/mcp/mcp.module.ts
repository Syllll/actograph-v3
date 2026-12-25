import { Module } from '@nestjs/common';
import { McpDb } from './db/mcp-db';
import { DESKTOP_PROVIDERS } from './desktop/providers';
import { OwnedChronicles } from './domain/owned-chronicles';
import { READ_PROVIDERS } from './domain/read/providers';
import { ReadServices } from './domain/read/read-services';
import { RENDER_PROVIDERS } from './domain/render/providers';
import { RenderServices } from './domain/render/render-services';
import { WRITE_PROVIDERS } from './domain/write/providers';
import { WriteServices } from './domain/write/write-services';
import { FILE_CONTROLLERS, FILE_PROVIDERS } from './files/providers';
import { McpServerFactory } from './server/mcp-server';
import { SETTINGS_CONTROLLERS, SETTINGS_PROVIDERS } from './settings/providers';
import { WEB_CONTROLLERS, WEB_PROVIDERS } from './web/providers';

/**
 * Serveur MCP, désactivé par défaut. Importer ce module ne charge pas le SDK
 * et n'ouvre aucune écoute tant qu'un utilisateur n'a pas activé la fonction.
 */
@Module({
  controllers: [
    ...SETTINGS_CONTROLLERS,
    ...WEB_CONTROLLERS,
    ...FILE_CONTROLLERS,
  ],
  providers: [
    McpDb,
    OwnedChronicles,
    ReadServices,
    RenderServices,
    WriteServices,
    McpServerFactory,
    ...FILE_PROVIDERS,
    ...READ_PROVIDERS,
    ...RENDER_PROVIDERS,
    ...WRITE_PROVIDERS,
    ...SETTINGS_PROVIDERS,
    ...DESKTOP_PROVIDERS,
    ...WEB_PROVIDERS,
  ],
  exports: [McpDb, OwnedChronicles, McpServerFactory],
})
export class McpModule {}
