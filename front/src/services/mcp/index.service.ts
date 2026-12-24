import { api } from 'src/../lib-improba/boot/axios';
import httpUtils from '@services/utils/http.utils';

// Miroir de `api/src/mcp/contracts/settings-api.ts`.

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
  entitlementReason:
    | 'open'
    | 'professional'
    | 'test-channel'
    | 'not-professional'
    | 'unknown';
  door: 'desktop' | 'web';
  enabledAt: number | null;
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

export interface McpIntervention {
  id: number;
  observationId: number;
  observationName: string | null;
  door: 'desktop' | 'web';
  clientName: string;
  tool: string;
  kind: McpInterventionKind;
  summary: string;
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
}

/** Ce qu'un client d'IA doit lancer pour joindre l'application de bureau. */
export interface McpLaunch {
  command: string;
  bridgePath: string;
  platform: string;
}

const adminUrl = () => `${httpUtils.apiUrl()}/mcp-admin`;

export const mcpService = {
  async settings(): Promise<McpSettings> {
    return (await api().get(`${adminUrl()}/settings`)).data;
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
  async activity(since?: number): Promise<{ items: McpActivityEntry[]; lastId: number }> {
    return (await api().get(`${adminUrl()}/activity`, { params: { since } })).data;
  },
  async interventions(limit = 50): Promise<McpIntervention[]> {
    return (await api().get(`${adminUrl()}/interventions`, { params: { limit } })).data;
  },
  async undo(id: number, includeLater = false): Promise<McpUndoResult> {
    return (await api().post(`${adminUrl()}/interventions/${id}/undo`, { includeLater })).data;
  },
  /** Bureau seulement. Met aussi à jour la copie du pont après une mise à jour. */
  async launch(): Promise<McpLaunch | null> {
    const result = (await window.api?.invoke('get-mcp-launch')) as
      | (McpLaunch & { success: boolean })
      | undefined;
    return result?.success ? result : null;
  },
};
