import type { Provider } from '@nestjs/common';
import { ReadEngine } from './read-engine';

/** Fournisseurs Nest du domaine de lecture, ajoutés au module MCP. */
export const READ_PROVIDERS: Provider[] = [ReadEngine];
