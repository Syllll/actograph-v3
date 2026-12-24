import { WebPostgres1797510000000 } from './1797510000000-web-postgres';
import { WebMcp1798120000000 } from './1798120000000-web-mcp';

// Registre explicite, indépendant des migrations SQLite du bureau.
export const WebMigrations = [WebPostgres1797510000000, WebMcp1798120000000];
