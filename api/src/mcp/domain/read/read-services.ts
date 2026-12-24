import { Injectable } from '@nestjs/common';
import type { McpContext } from '../../contracts/context';
import { DeliveredDocument, deliver, ProducedDocument } from './deliver';

/** Services de lecture offerts aux outils (`deps.read`). */
@Injectable()
export class ReadServices {
  /** Passage obligé de tout document rendu à l'IA. */
  deliver(
    ctx: McpContext,
    document: ProducedDocument,
  ): Promise<DeliveredDocument> {
    return deliver(ctx, document);
  }
}
