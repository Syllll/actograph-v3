import { ProjectsService } from '@core/projects/projects.service';
import { ProjectHistory } from '../projects/history';
import { McpProjects } from '../projects/projects';
import type { Provider } from '@nestjs/common';
import { ChronicleWriter } from './chronicle-writer';
import { Confirmations } from './confirmations';
import { InterventionHistory } from './intervention-history';
import { Interventions } from './interventions';
import { Restorer } from './restorer';
import { RetentionJob } from './retention-job';
import { Undoer } from './undoer';

/** Fournisseurs Nest du domaine d'écriture, ajoutés au module MCP. */
export const WRITE_PROVIDERS: Provider[] = [
  ProjectsService,
  ProjectHistory,
  McpProjects,
  Interventions,
  Confirmations,
  Restorer,
  ChronicleWriter,
  Undoer,
  InterventionHistory,
  RetentionJob,
];
