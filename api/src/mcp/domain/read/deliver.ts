import type { McpContext } from '../../contracts/context';
import { ENVELOPE_BYTES, jsonSize, MAX_RESULT_BYTES, tooLarge } from './limits';

/** Document produit par un outil : fichier de chronique, tableau. */
export interface ProducedDocument {
  /** Nom de fichier proposé, sans dossier. */
  name: string;
  mime: string;
  text: string;
  /** Ce que l'IA peut faire à la place si le document est trop gros. */
  advice: string;
}

export interface DeliveredDocument {
  delivery: 'inline';
  fileName: string;
  mimeType: string;
  bytes: number;
  content: string;
}

/**
 * Seule sortie des documents. Aujourd'hui, le texte dans la réponse, ou un
 * refus : jamais un document coupé, que l'IA donnerait pour complet. L'envoi
 * d'un fichier (dossier d'export du bureau, lien du web) se branchera ici.
 */
export async function deliver(
  _ctx: McpContext,
  { name, mime, text, advice }: ProducedDocument,
): Promise<DeliveredDocument> {
  if (jsonSize(text) > MAX_RESULT_BYTES - ENVELOPE_BYTES) {
    throw tooLarge(advice);
  }
  return {
    delivery: 'inline',
    fileName: name,
    mimeType: mime,
    bytes: Buffer.byteLength(text),
    content: text,
  };
}
