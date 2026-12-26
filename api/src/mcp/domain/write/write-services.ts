import { McpProjects } from '../projects/projects';
import { Injectable } from '@nestjs/common';
import { ChronicleWriter } from './chronicle-writer';
import { Confirmations } from './confirmations';
import { InterventionHistory } from './intervention-history';
import { Undoer } from './undoer';

/** Services d'écriture offerts aux outils (`deps.write`). */
@Injectable()
export class WriteServices {
  constructor(
    /** Seul moyen d'écrire : voir l'en-tête de `chronicle-writer.ts`. */
    readonly projects: McpProjects,
    readonly writer: ChronicleWriter,
    readonly confirmations: Confirmations,
    readonly history: InterventionHistory,
    readonly undoer: Undoer,
  ) {}
}
