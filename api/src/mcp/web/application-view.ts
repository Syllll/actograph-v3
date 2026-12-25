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

/**
 * Une adresse locale ne dit pas quel programme écoute : le premier venu peut se
 * présenter avec l'identifiant public d'une application reconnue. Son nom n'est
 * alors qu'une déclaration, comme celui d'un document d'identité.
 */
function shownOrigin(application: Application): McpWebClientOrigin {
  const { clientOrigin, redirectUri } = application;
  return clientOrigin === 'recognized' && isLocalRedirect(redirectUri)
    ? 'metadata-document'
    : clientOrigin;
}

const MAX_HOST = 60;

/**
 * Trop long, il perd ses premières parties, que le propriétaire du domaine
 * choisit librement. Les trois dernières disent à qui appartient l'adresse :
 * elles restent, et l'adresse complète est dans `redirectUri`.
 */
function shortHost(host: string): string {
  const labels = host.split('.');
  while (labels.length > 3 && labels.join('.').length > MAX_HOST) {
    labels.shift();
  }
  return labels.join('.');
}

export function describeApplication(
  application: Application,
): McpWebApplicationView {
  const { clientId, clientName, redirectUri } = application;
  const origin = shownOrigin(application);
  return {
    name: clientName,
    origin,
    local: isLocalRedirect(redirectUri),
    redirectHost: shortHost(new URL(redirectUri).host),
    redirectUri,
    ...(origin === 'metadata-document' && { metadataUrl: clientId }),
  };
}

/**
 * Nom écrit dans l'historique des interventions. Celui d'une application non
 * reconnue n'est qu'une déclaration : l'adresse où va l'accès l'accompagne.
 */
export function contextName(application: Application): string {
  const { clientName, redirectUri } = application;
  if (shownOrigin(application) === 'recognized' && clientName) {
    return clientName;
  }
  const hostname = shortHost(new URL(redirectUri).hostname);
  return clientName ? `${clientName} (${hostname})` : hostname;
}
