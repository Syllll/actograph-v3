import type {
  McpWebApplicationView,
  McpWebClientOrigin,
} from '../contracts/web-api';
import { isLocalRedirect } from './redirect-uris';

interface Application {
  clientId: string;
  clientOrigin: McpWebClientOrigin;
  clientName: string | null;
  redirectUri: string;
}

export function describeApplication(
  application: Application,
): McpWebApplicationView {
  const { clientId, clientOrigin, clientName, redirectUri } = application;
  return {
    name: clientName,
    origin: clientOrigin,
    local: isLocalRedirect(redirectUri),
    redirectHost: new URL(redirectUri).host,
    redirectUri,
    ...(clientOrigin === 'metadata-document' && { metadataUrl: clientId }),
  };
}

/**
 * Nom écrit dans l'historique des interventions. Celui d'une application non
 * reconnue n'est qu'une déclaration : l'adresse où va l'accès l'accompagne.
 */
export function contextName(application: Application): string {
  const { clientOrigin, clientName, redirectUri } = application;
  if (clientOrigin === 'recognized' && clientName) return clientName;
  const { hostname } = new URL(redirectUri);
  return clientName ? `${clientName} (${hostname})` : hostname;
}
