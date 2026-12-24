import { Module } from '@nestjs/common';
import { McpDb } from './db/mcp-db';
import { DESKTOP_PROVIDERS } from './desktop/providers';
import { OwnedChronicles } from './domain/owned-chronicles';
import { READ_PROVIDERS } from './domain/read/providers';
import { ReadServices } from './domain/read/read-services';
import { WRITE_PROVIDERS } from './domain/write/providers';
import { WriteServices } from './domain/write/write-services';
import { McpServerFactory } from './server/mcp-server';
import { SETTINGS_CONTROLLERS, SETTINGS_PROVIDERS } from './settings/providers';

/**
 * Serveur MCP, désactivé par défaut. Importer ce module ne charge pas le SDK
 * et n'ouvre aucune écoute tant qu'un utilisateur n'a pas activé la fonction.
 */
@Module({
  controllers: SETTINGS_CONTROLLERS,
  providers: [
    McpDb,
    OwnedChronicles,
    ReadServices,
    WriteServices,
    McpServerFactory,
    ...READ_PROVIDERS,
    ...WRITE_PROVIDERS,
    ...SETTINGS_PROVIDERS,
    ...DESKTOP_PROVIDERS,
  ],
  exports: [McpDb, OwnedChronicles, McpServerFactory],
})
export class McpModule {}
