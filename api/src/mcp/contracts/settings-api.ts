import type { Door } from './context';

/** Types des routes `/mcp-admin/*`, lues par l'interface d'ActoGraph. */

export type McpInterventionKind = 'create' | 'modify' | 'delete' | 'undo';
export type McpInterventionStatus = 'done' | 'undone';

/** Raison du droit ou du refus ; l'interface la traduit. */
export type McpEntitlementReason =
  | 'open'
  | 'professional'
  | 'test-channel'
  | 'not-professional'
  | 'unknown';

export interface McpSettingsView {
  enabled: boolean;
  entitled: boolean;
  entitlementReason: McpEntitlementReason;
  door: Door;
  /** Millisecondes depuis l'époque Unix, comme tous les instants de ce fichier. */
  enabledAt: number | null;
  /** Porte bureau seulement. `error` est un code que l'interface traduit. */
  desktop?: { listening: boolean; port?: number; error?: string };
}

/** `POST enable` : l'avertissement doit être accepté explicitement. */
export interface McpEnableRequest {
  acceptedWarning: true;
}

/** `POST desktop-key` : la clé n'est montrée qu'une fois. */
export interface McpDesktopKeyResponse {
  key: string;
}

/** `GET activity?since=` : chroniques touchées par l'IA. */
export interface McpActivityItem {
  /** Identifiant numérique de l'interface, sans préfixe de porte. */
  observationId: number;
  interventionId: number;
  kind: McpInterventionKind;
  clientName: string;
  summary: string;
  at: number;
}

export interface McpActivityResponse {
  items: McpActivityItem[];
  /** À renvoyer dans `since` ; donné par le serveur, l'horloge du poste peut différer. */
  now: number;
}

/** `GET interventions`. */
export interface McpInterventionView {
  id: number;
  observationId: number;
  /** Null si la chronique n'existe plus. */
  observationName: string | null;
  door: Door;
  clientName: string;
  tool: string;
  kind: McpInterventionKind;
  summary: string;
  status: McpInterventionStatus;
  createdAt: number;
  undoneAt: number | null;
  /** Dernière intervention non annulée de sa chronique, photographie présente. */
  canUndo: boolean;
}
