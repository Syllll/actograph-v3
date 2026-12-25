import { isWebMode } from 'config/mode';

/**
 * Réglages d'hébergement de la porte web. Fichier sans dépendance lourde :
 * `web-http.ts` le lit au démarrage.
 */
export interface WebDoorConfig {
  /** `MCP_PUBLIC_URL` : émetteur OAuth, sans barre finale. */
  issuer: string;
  /** Chemin public de l'API, retiré par le mandataire (`/api`), ou vide. */
  path: string;
  origin: string;
  /** Ressource protégée : la seule pour laquelle un jeton est délivré. */
  resource: string;
  /** Adresse du document qui décrit la ressource, à la racine du site. */
  resourceMetadata: string;
}

export const SCOPE = 'mcp';

function isLocal(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

/**
 * Même origine que l'application : l'écran d'accord et les documents de
 * découverte sont servis par elle, et les règles du mandataire en dépendent.
 */
export function parsePublicUrl(
  value: string,
  frontend: string | undefined,
): WebDoorConfig {
  const invalid = () => new Error('Invalid MCP_PUBLIC_URL');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid();
  }
  const path = url.pathname === '/' ? '' : url.pathname;
  if (
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && isLocal(url.hostname))
    ) ||
    // Forme exacte : l'émetteur est comparé caractère par caractère. Écarte
    // aussi identifiants, paramètres, fragment et barre finale.
    value !== url.origin + path ||
    !/^(\/[a-z0-9_-]+)*$/i.test(path) ||
    /^\/(mcp|oauth|mcp-admin)(\/|$)/i.test(path) ||
    (frontend !== undefined && url.origin !== frontend)
  ) {
    throw invalid();
  }
  const resource = `${value}/mcp`;
  return {
    issuer: value,
    path,
    origin: url.origin,
    resource,
    resourceMetadata: `${url.origin}/.well-known/oauth-protected-resource${path}/mcp`,
  };
}

/** Null : cette API n'a pas de porte web, et aucune de ses routes n'existe. */
export function webDoorConfig(env = process.env): WebDoorConfig | null {
  if (!isWebMode() || !env.MCP_PUBLIC_URL) return null;
  return parsePublicUrl(env.MCP_PUBLIC_URL, env.FRONTEND_URL || undefined);
}

/** Toute valeur inattendue vaut le réglage strict. */
export function onlyRecognizedClients(): boolean {
  return (process.env.MCP_WEB_CLIENTS || 'open') !== 'open';
}

/** Refuse au démarrage un réglage qui ouvrirait autre chose que prévu. */
export function validateWebDoor(env: NodeJS.ProcessEnv): void {
  const check = (key: string, valid: (value: string) => boolean) => {
    const value = env[key];
    if (value && !valid(value)) throw new Error('Invalid ' + key);
  };
  if (env.MCP_PUBLIC_URL) parsePublicUrl(env.MCP_PUBLIC_URL, env.FRONTEND_URL);
  check('MCP_WEB_CLIENTS', (value) => ['open', 'known'].includes(value));
  check('MCP_ENTITLEMENT', (value) => ['professional', 'all'].includes(value));
  check('MCP_MAX_READINGS_PER_CHRONICLE', (value) =>
    /^[1-9]\d{2,5}$/.test(value),
  );
  check('MCP_WEB_MAX_IDLE_DAYS', (value) => /^([1-9]|[12]\d|30)$/.test(value));
}
