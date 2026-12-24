import type { Provider } from '@nestjs/common';
import { RenderWorkerHost } from './worker-host';

/** Fournisseurs Nest du rendu, ajoutés au module MCP. */
export const RENDER_PROVIDERS: Provider[] = [RenderWorkerHost];
