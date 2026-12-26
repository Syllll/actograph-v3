import { AddMcpProjectHistory1798155000000 } from '../1798155000000-add-mcp-project-history';
import { WebProjects1798160000000 } from './1798160000000-web-projects';
import { WebPostgres1797510000000 } from './1797510000000-web-postgres';
import { WebMcp1798120000000 } from './1798120000000-web-mcp';
import { WebMcpOauth1798130000000 } from './1798130000000-web-mcp-oauth';
import { WebMcpFileSize1798140000000 } from './1798140000000-web-mcp-file-size';
import { WebMcpFileLink1798150000000 } from './1798150000000-web-mcp-file-link';

// Registre explicite, indépendant des migrations SQLite du bureau.
export const WebMigrations = [
  WebPostgres1797510000000,
  WebMcp1798120000000,
  WebMcpOauth1798130000000,
  WebMcpFileSize1798140000000,
  WebMcpFileLink1798150000000,
  AddMcpProjectHistory1798155000000,
  WebProjects1798160000000,
];
