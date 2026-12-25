/**
 * Fichiers produits par un outil et trop gros pour tenir dans sa réponse
 * (export d'une longue chronique, image du graphe en SVG).
 *
 * Bureau : le fichier est enregistré dans le dossier d'export d'ActoGraph
 * (`ACTOGRAPH_MCP_EXPORT_DIR`, donné par l'application) ; l'outil rend son
 * chemin. Web : le fichier est gardé une heure côté serveur ; l'outil rend un
 * lien vers l'application, qui le télécharge avec la session de l'utilisateur.
 * L'IA ne reçoit jamais le contenu : seul son utilisateur peut l'ouvrir.
 */

/** Ce que l'outil répond à la place du contenu. */
export type McpDeliveredFile =
  | {
      delivery: 'file';
      /** Chemin complet sur l'ordinateur de l'utilisateur. */
      path: string;
      fileName: string;
      mimeType: string;
      bytes: number;
    }
  | {
      delivery: 'link';
      /** `<application>/#/ai-file/<id>` : à donner tel quel à l'utilisateur. */
      url: string;
      fileName: string;
      mimeType: string;
      bytes: number;
      /** Millisecondes depuis l'époque Unix. */
      expiresAt: number;
    };

/**
 * `GET mcp-admin/files/:id` (web, session de l'application) : le contenu, avec
 * `Content-Type` et `Content-Disposition: attachment`. 404 pour un identifiant
 * inconnu, expiré ou d'un autre compte, sans distinction. L'identifiant est
 * une chaîne aléatoire de l'alphabet URL (`[A-Za-z0-9_-]{22,}`), jamais un
 * numéro qui se devine.
 */
export const MCP_FILE_ROUTE = 'mcp-admin/files';

/** Page de l'application qui télécharge le fichier : `/#/ai-file/:id`. */
export const MCP_FILE_PAGE = '/ai-file';
