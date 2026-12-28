import type { McpContext } from '../../contracts/context';
import { McpToolError } from '../../contracts/errors';
import type { McpDeliveredFile } from '../../contracts/files-api';
import {
  fileNameOf,
  FileToDeliver,
  McpFiles,
} from '../../files/mcp-files.service';
import { ENVELOPE_BYTES, jsonSize, MAX_RESULT_BYTES, tooLarge } from './limits';

/** Document produit par un outil : fichier de chronique, tableau, image. */
export interface ProducedDocument extends FileToDeliver {
  content: string | Uint8Array;
  /** Ce que l'IA peut faire à la place si le document ne peut pas être remis. */
  advice: string;
}

export interface DeliverOptions {
  /** Remet un fichier même si le document tiendrait dans la réponse. */
  asFile?: boolean;
}

export type DeliveredDocument =
  | {
      delivery: 'inline';
      fileName: string;
      mimeType: string;
      bytes: number;
      content: string;
    }
  | (McpDeliveredFile & { instruction: string });

const NO_FILE =
  'ActoGraph could not save a file for the user. Another size, period or format will not change that: tell the user to export it from ActoGraph itself.';

const INSTRUCTIONS = {
  file: 'The file is saved on the computer of the user. Give them "path" in full. You cannot read the file through ActoGraph.',
  link: 'Give "url" to the user exactly as it is: it downloads the file directly, needs no sign-in and works for one hour. Anyone who has the link can download the file, so do not post it anywhere else.',
};

/**
 * Seule sortie des documents : le texte dans la réponse s'il y tient, sinon un
 * fichier remis à l'utilisateur, sinon un refus. Jamais un document coupé, que
 * l'IA donnerait pour complet.
 */
export async function deliver(
  files: McpFiles,
  ctx: McpContext,
  document: ProducedDocument,
  { asFile = false }: DeliverOptions = {},
): Promise<DeliveredDocument> {
  const { content, mime, advice } = document;
  const max = MAX_RESULT_BYTES - ENVELOPE_BYTES;
  const bytes = Buffer.byteLength(content);
  if (!asFile && bytes <= max) {
    const text =
      typeof content === 'string' ? content : Buffer.from(content).toString();
    if (jsonSize(text) <= max) {
      return {
        delivery: 'inline',
        fileName: fileNameOf(document),
        mimeType: mime,
        bytes,
        content: text,
      };
    }
  }
  const delivered = await files.deliver(
    ctx,
    document,
    typeof content === 'string' ? Buffer.from(content) : content,
  );
  if (!delivered) {
    // Demandé comme fichier : « trop volumineux » enverrait l'IA réduire un
    // document qui tient, sans jamais obtenir de fichier.
    if (asFile) throw new McpToolError('FILE_UNAVAILABLE', NO_FILE);
    throw tooLarge(advice);
  }
  return { ...delivered, instruction: INSTRUCTIONS[delivered.delivery] };
}
