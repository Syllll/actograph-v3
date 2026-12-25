/**
 * Fichiers produits par un outil et trop gros pour tenir dans sa réponse
 * (export d'une longue chronique, image du graphe en SVG).
 *
 * Bureau : le fichier est enregistré dans le dossier d'export d'ActoGraph
 * (`ACTOGRAPH_MCP_EXPORT_DIR`, donné par l'application) ; l'outil rend son
 * chemin. Web : le fichier est gardé une heure côté serveur ; l'outil rend un
 * lien de téléchargement direct, sans connexion ni passage par l'interface.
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
      /** À donner tel quel à l'utilisateur. Contient un secret : voir plus bas. */
      url: string;
      fileName: string;
      mimeType: string;
      bytes: number;
      /** Millisecondes depuis l'époque Unix. */
      expiresAt: number;
    };

/**
 * `GET <MCP_PUBLIC_URL>/mcp-files/<secret>/<nom>` (web, sans session) : le
 * contenu, toujours en pièce jointe. Le secret (32 octets au hasard) est la
 * seule preuve demandée : qui a le lien a le fichier, pendant une heure et tant
 * que la connexion qui l'a produit n'est pas coupée. La base n'en garde que
 * l'empreinte. 404 identique pour tout lien faux, expiré, effacé ou coupé.
 */
export const MCP_FILE_ROUTE = 'mcp-files';
