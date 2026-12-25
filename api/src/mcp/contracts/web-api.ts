/**
 * Types des routes de la porte web lues par l'interface d'ActoGraph : l'écran
 * d'accord (`/#/connect`) et les applications connectées des préférences.
 * Toutes exigent la session de l'application (en-tête, jamais de cookie).
 * Les instants sont en millisecondes depuis l'époque Unix.
 *
 * Parcours : l'application d'IA ouvre `GET /oauth/authorize`. Le serveur
 * contrôle la demande, la scelle dans un jeton signé de courte durée et renvoie
 * le navigateur vers `<application>/#/connect?request=<jeton scellé>`. Rien
 * n'est écrit en base avant l'accord.
 */

import type { McpAccessLevel } from './context';

/** Comment l'application d'IA s'est fait connaître. */
export type McpWebClientOrigin =
  /** Inscrite dans le code d'ActoGraph : nom et adresses sûrs. */
  | 'recognized'
  /** Document d'identité lu à l'adresse donnée par l'application. */
  | 'metadata-document'
  /** Inscription dynamique : tout est déclaré par l'application. */
  | 'dynamic-registration';

/** Application qui demande ou détient un accès. */
export interface McpWebApplicationView {
  /**
   * Nom sûr pour une application reconnue. Sinon nom DÉCLARÉ, à présenter
   * comme tel (« se présente comme … »), déjà nettoyé et tronqué ; null s'il
   * est absent ou imite une application reconnue.
   */
  name: string | null;
  origin: McpWebClientOrigin;
  /** Adresse de retour sur cet ordinateur (`127.0.0.1`, `localhost`). */
  local: boolean;
  /**
   * Où l'accès repart : l'information principale de l'écran. Hôte seul pour
   * une adresse publique (`chatgpt.com`), `cet ordinateur` n'est PAS traduit
   * ici : l'interface lit `local`.
   */
  redirectHost: string;
  /** Adresse de retour complète, pour le détail. */
  redirectUri: string;
  /** Adresse du document d'identité, s'il y en a un. */
  metadataUrl?: string;
}

/** `POST mcp-admin/oauth/requests/describe` et `approve`, `deny`. */
export interface McpWebRequestBody {
  /** Le jeton scellé reçu dans l'adresse. Dans le corps : jamais dans un journal. */
  request: string;
}

/** Pourquoi l'accord ne peut pas être donné maintenant ; l'interface traduit. */
export type McpWebRequestBlocker =
  /** La fonction est éteinte : l'écran dit où l'activer, sans l'offrir. */
  | 'disabled'
  | 'not-entitled'
  /** Connexion au site de plus de 15 minutes : se reconnecter d'abord. */
  | 'login-too-old';

export interface McpWebRequestView {
  application: McpWebApplicationView;
  /** Compte qui donnerait l'accès. */
  account: { username: string };
  /** Niveau que recevrait l'application ; null sans droit. */
  access: McpAccessLevel | null;
  expiresAt: number;
  /** Null : l'accord peut être donné. */
  blocker: McpWebRequestBlocker | null;
}

/** `approve` et `deny` : où envoyer le navigateur ensuite. */
export interface McpWebDecisionResponse {
  redirectTo: string;
}

/**
 * Refus des trois routes. `MCP_REQUEST_INVALID` : jeton faux, expiré ou déjà
 * utilisé (l'écran propose de recommencer depuis l'application d'IA).
 * `MCP_DISABLED`, `MCP_NOT_ENTITLED`, `MCP_LOGIN_TOO_OLD` : voir `blocker`.
 */
export interface McpWebError {
  statusCode: number;
  code:
    | 'MCP_REQUEST_INVALID'
    | 'MCP_DISABLED'
    | 'MCP_NOT_ENTITLED'
    | 'MCP_LOGIN_TOO_OLD';
  message: string;
}

/** `GET mcp-admin/connections` : une ligne par accord encore valable. */
export interface McpWebConnectionView {
  id: number;
  application: McpWebApplicationView;
  createdAt: number;
  lastUsedAt: number | null;
  /** Fin de l'accord (30 jours au plus) ; l'application devra redemander. */
  expiresAt: number;
  /** Accord donné depuis la dernière visite des préférences : à signaler. */
  isNew: boolean;
}

/** `DELETE mcp-admin/connections/:id` : coupe l'accès tout de suite. Réponse vide. */
