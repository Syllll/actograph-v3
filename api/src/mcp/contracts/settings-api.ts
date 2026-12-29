import type { Door, McpAccessLevel } from './context';

/** Types des routes `/mcp-admin/*`, lues par l'interface d'ActoGraph. */

export type McpInterventionKind = 'create' | 'modify' | 'delete' | 'undo';
export type McpInterventionStatus = 'done' | 'undone';

/** Comment un protocole a été décidé, selon l'IA. */
export const MCP_PROTOCOL_SOURCES = [
  'given_by_user',
  'built_with_user',
  'from_user_notes',
] as const;
export type McpProtocolSource = typeof MCP_PROTOCOL_SOURCES[number];

/** Déclaré par l'IA quand elle crée des catégories ; rien ne prouve que c'est vrai. */
export interface McpProtocolBasis {
  source: McpProtocolSource;
  /** Ce que l'utilisateur veut observer, et pourquoi. */
  goal?: string;
  hypotheses?: string[];
}

/** Raison du droit ou du refus ; l'interface la traduit. */
export type McpEntitlementReason =
  | 'student'
  | 'professional'
  | 'not-professional'
  | 'unknown';

export interface McpSettingsView {
  enabled: boolean;
  entitled: boolean;
  entitlementReason: McpEntitlementReason;
  /** Null sans droit. */
  access: McpAccessLevel | null;
  door: Door;
  /** Millisecondes depuis l'époque Unix, comme tous les instants de ce fichier. */
  enabledAt: number | null;
  /** Porte bureau seulement. */
  desktop?: McpDesktopAccessView;
}

export interface McpDesktopAccessView {
  listening: boolean;
  port?: number;
  /** Code que l'interface traduit. */
  error?: 'listen-failed' | 'endpoint-file-failed' | 'internal';
  /** Chemin à donner au pont (`ACTOGRAPH_MCP_ENDPOINT_FILE`). */
  endpointFile: string;
  /** Null : aucune clé n'a encore été créée. */
  key: { createdAt: number; lastUsedAt: number | null } | null;
}

/** `POST enable` : l'avertissement doit être accepté explicitement. */
export interface McpEnableRequest {
  acceptedWarning: true;
}

/** `POST desktop-key` : la clé n'est montrée qu'une fois. */
export interface McpDesktopKeyResponse {
  key: string;
  endpointFile: string;
}

/** Chronique touchée par l'IA, telle que la donne le journal. */
export interface McpActivityItem {
  /** Identifiant numérique de l'interface, sans préfixe de porte. */
  observationId: number;
  interventionId: number;
  kind: McpInterventionKind;
  clientName: string;
  summary: string;
  at: number;
}

export interface McpActivityEntry extends McpActivityItem {
  tool: string;
  /** Action critique acceptée par ticket ou par carte : à montrer davantage. */
  confirmed: boolean;
}

/** `GET activity?since=<interventionId>`. */
export interface McpActivityResponse {
  /** Dans l'ordre, 200 au plus. Vide sans `since`, ou fonction désactivée. */
  items: McpActivityEntry[];
  /** À renvoyer dans `since`. Un numéro, pas une heure : aucune horloge en jeu. */
  lastId: number;
  /**
   * Dernière modification de projet, ou annulation, par l'IA ou dans les
   * préférences. Curseur à part : un changement ici ne marque aucune chronique,
   * il demande seulement d'actualiser le projet ouvert.
   */
  lastProjectId: number;
}

/** `GET interventions?chronicleId=&limit=`, la plus récente d'abord. */
export interface McpInterventionView {
  id: number;
  projectId?: number;
  projectName?: string;

  observationId?: number;
  /** Null si la chronique n'existe plus. */
  observationName: string | null;
  door: Door;
  clientName: string;
  tool: string;
  kind: McpInterventionKind;
  summary: string;
  /** Seulement si l'IA a créé des catégories. */
  protocolBasis?: McpProtocolBasis;
  status: McpInterventionStatus;
  createdAt: number;
  undoneAt: number | null;
  /** Dernière intervention non annulée de sa chronique, photographie présente. */
  canUndo: boolean;
}

/** `POST interventions/:entry/undo` : le clic de l'utilisateur vaut accord. */
export interface McpUndoRequest {
  projectConfirmation?: string;
  /** Défaire aussi les interventions plus récentes de la même chronique. */
  includeLater?: boolean;
}

export interface McpUndoResponse {
  /** L'annulation elle-même, qui s'annule à son tour. */
  interventionId: number;
  projectId?: number;
  observationId?: number;
  observationName: string;
  state: 'active' | 'trash';
  /** De la plus récente à la plus ancienne ; la dernière est la cible. */
  reverted: { id: number; summary: string; createdAt: number }[];
  /** Un travail fait à la main depuis a été défait aussi. */
  overwroteManualWork: boolean;
  /**
   * Couleurs et réglages d'affichage changés depuis sont revenus eux aussi
   * (annulation d'un changement de protocole, de type ou d'affichage). Annuler
   * cette annulation les rend.
   */
  displayChangesReverted: boolean;
}

/** Refus de `undo`. `LATER_INTERVENTIONS` : redemander avec `includeLater`. */
export interface McpUndoError {
  projectConfirmation?: string;
  statusCode: number;
  code: string;
  message: string;
}
