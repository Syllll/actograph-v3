import { api } from 'src/../lib-improba/boot/axios';
import httpUtils from '@services/utils/http.utils';

// Miroir de `settings-api.ts` et `web-api.ts` dans `api/src/mcp/contracts/`.

export type McpInterventionKind = 'create' | 'modify' | 'delete' | 'undo';

export interface McpDesktopAccess {
  listening: boolean;
  port?: number;
  error?: 'listen-failed' | 'endpoint-file-failed' | 'internal';
  endpointFile: string;
  key: { createdAt: number; lastUsedAt: number | null } | null;
}

export interface McpSettings {
  enabled: boolean;
  entitled: boolean;
  entitlementReason: 'student' | 'professional' | 'not-professional' | 'unknown';
  /** Niveau d'accès de l'assistant ; null sans droit d'accès. */
  access: 'student' | 'professional' | null;
  door: 'desktop' | 'web';
  enabledAt: number | null;
  /** False : ce serveur n'offre pas la fonction, rien n'en est montré. */
  available?: boolean;
  desktop?: McpDesktopAccess;
}

export interface McpActivityEntry {
  observationId: number;
  interventionId: number;
  kind: McpInterventionKind;
  clientName: string;
  summary: string;
  at: number;
  tool: string;
  confirmed: boolean;
}

/** Comment un protocole a été décidé : déclaré par l'IA, non vérifié. */
export interface McpProtocolBasis {
  source: 'given_by_user' | 'built_with_user' | 'from_user_notes';
  goal?: string;
  hypotheses?: string[];
}

export interface McpIntervention {
  id: number;
  observationId: number;
  observationName: string | null;
  door: 'desktop' | 'web';
  clientName: string;
  tool: string;
  kind: McpInterventionKind;
  summary: string;
  /** Seulement si l'IA a créé des catégories. */
  protocolBasis?: McpProtocolBasis;
  status: 'done' | 'undone';
  createdAt: number;
  undoneAt: number | null;
  canUndo: boolean;
}

export interface McpUndoResult {
  interventionId: number;
  observationId: number;
  observationName: string;
  state: 'active' | 'trash';
  reverted: { id: number; summary: string; createdAt: number }[];
  overwroteManualWork: boolean;
  /** Couleurs et réglages d'affichage changés depuis remis comme avant. */
  displayChangesReverted?: boolean;
}

/** Application qui demande ou détient un accès par le web. */
export interface McpWebApplication {
  /** Sûr si `recognized`, sinon simplement déclaré par l'application. */
  name: string | null;
  origin: 'recognized' | 'metadata-document' | 'dynamic-registration';
  /** L'accès repart vers l'ordinateur où tourne ce navigateur. */
  local: boolean;
  redirectHost: string;
  redirectUri: string;
  metadataUrl?: string;
}

export type McpWebRequestBlocker = 'disabled' | 'not-entitled' | 'login-too-old';

export interface McpWebRequest {
  application: McpWebApplication;
  account: { username: string };
  /** Niveau que recevrait l'application ; null sans droit. */
  access: 'student' | 'professional' | null;
  expiresAt: number;
  blocker: McpWebRequestBlocker | null;
}

export interface McpWebConnection {
  id: number;
  application: McpWebApplication;
  createdAt: number;
  lastUsedAt: number | null;
  expiresAt: number;
  isNew: boolean;
}

/** Ce qu'un client d'IA doit lancer pour joindre l'application de bureau. */
export interface McpLaunch {
  standalone?: boolean;
  command: string;
  bridgePath: string;
  platform: string;
}

const adminUrl = () => `${httpUtils.apiUrl()}/mcp-admin`;

export const mcpService = {
  /** Vide (204) : ce serveur n'offre pas la fonction. */
  async settings(): Promise<McpSettings | null> {
    return (await api().get(`${adminUrl()}/settings`)).data || null;
  },
  async enable(): Promise<McpSettings> {
    return (await api().post(`${adminUrl()}/enable`, { acceptedWarning: true })).data;
  },
  async disable(): Promise<McpSettings> {
    return (await api().post(`${adminUrl()}/disable`)).data;
  },
  async createDesktopKey(): Promise<{ key: string; endpointFile: string }> {
    return (await api().post(`${adminUrl()}/desktop-key`)).data;
  },
  /** Web : fait constater le statut professionnel de la session en cours. */
  async visit(): Promise<McpSettings> {
    return (await api().post(`${adminUrl()}/visit`)).data;
  },
  /** Sans `since` : le point de départ, sans aucun élément. */
  async activity(since?: number): Promise<{ items: McpActivityEntry[]; lastId: number; lastProjectId?: number }> {
    return (await api().get(`${adminUrl()}/activity`, { params: { since } })).data;
  },
  async interventions(limit = 200): Promise<McpIntervention[]> {
    return (await api().get(`${adminUrl()}/interventions`, { params: { limit } })).data;
  },
  async undo(id: number, includeLater = false): Promise<McpUndoResult> {
    return (await api().post(`${adminUrl()}/interventions/${id}/undo`, { includeLater })).data;
  },
  /** Le jeton scellé voyage toujours dans le corps, jamais dans l'adresse. */
  async describeRequest(request: string): Promise<McpWebRequest & { remainingMs: number }> {
    const { data, headers } = await api().post(`${adminUrl()}/oauth/requests/describe`, { request });
    // L'horloge du poste peut être fausse : compter depuis celle du serveur.
    const now = Date.parse(headers?.date) || Date.now();
    return { ...data, remainingMs: data.expiresAt - now };
  },
  async decideRequest(
    decision: 'approve' | 'deny',
    request: string,
  ): Promise<{ redirectTo: string }> {
    return (await api().post(`${adminUrl()}/oauth/requests/${decision}`, { request })).data;
  },
  async connections(): Promise<McpWebConnection[]> {
    return (await api().get(`${adminUrl()}/connections`)).data;
  },
  async disconnect(id: number): Promise<void> {
    await api().delete(`${adminUrl()}/connections/${id}`);
  },
  /** Adresse à donner à une application d'IA pour joindre la version web. */
  webAddress: (): string => `${httpUtils.apiUrl()}/mcp`,
  /** Bureau seulement. Met aussi à jour la copie du pont après une mise à jour. */
  async launch(): Promise<McpLaunch | null> {
    const result = (await window.api?.invoke('get-mcp-launch')) as
      | (McpLaunch & { success: boolean })
      | undefined;
    return result?.success ? result : null;
  },
};
