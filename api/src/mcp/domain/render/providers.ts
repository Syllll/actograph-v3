import type { Provider } from '@nestjs/common';
import { HeavyQueue } from './heavy-queue';
import { RenderWorkerHost } from './worker-host';

/** Fournisseurs Nest du rendu, ajoutés au module MCP. */
export const RENDER_PROVIDERS: Provider[] = [HeavyQueue, RenderWorkerHost];
