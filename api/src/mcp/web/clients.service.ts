import { Injectable, Logger } from '@nestjs/common';
import type { McpWebClientOrigin } from '../contracts/web-api';
import { onlyRecognizedClients, webDoorConfig } from './config';
import { RateLimit } from './limits';
import { isMetadataUrl, MetadataFetcher } from './metadata-fetcher';
import { safeDeclaredName } from './names';
import { findRecognized, recognizeRegistration } from './recognized';
import { redirectKind, redirectMatches } from './redirect-uris';
import { OAuthError } from './oauth-error';
import { seal, unseal } from './seal';

/** Application identifiée : ce qu'elle peut demander, et comment la montrer. */
export interface WebClient {
  clientId: string;
  origin: McpWebClientOrigin;
  name: string | null;
  redirectUris: string[];
}

export interface Registration {
  client_id: string;
  client_name?: string;
  redirect_uris: string[];
}

interface SealedClient {
  /** Nom déjà nettoyé. */
  n: string | null;
  r: string[];
}

const MAX_URIS = 20;
/** L'identifiant voyage dans une adresse, elle-même bornée par les serveurs. */
const MAX_CLIENT_ID = 4096;
const FOUND_FOR = 3_600_000;
const FAILED_FOR = 300_000;
const MAX_CACHED = 2000;

/**
 * Qui demande l'accès. Trois façons d'être connu, aucune n'écrit en base :
 * inscrit dans le code, document lu à l'adresse de l'application, ou
 * identifiant scellé qui contient lui-même ce que l'application a déclaré.
 */
@Injectable()
export class WebClients {
  private readonly logger = new Logger('McpWeb');
  private readonly cache = new Map<
    string,
    { until: number; client: Promise<WebClient | null> }
  >();
  // Bien plus que quelques adresses à leur maximum : une poignée ne doit pas
  // fermer la porte aux applications de tous les autres.
  private readonly fetches = new RateLimit(1000);
  private readonly fetchesPerAddress = new RateLimit(20);

  constructor(private readonly fetcher: MetadataFetcher) {}

  /** Lève `invalid_client` si l'application ne peut pas être identifiée. */
  async find(clientId: unknown, address: string): Promise<WebClient> {
    const client =
      typeof clientId === 'string' && clientId.length <= MAX_CLIENT_ID
        ? await this.identify(clientId, address)
        : null;
    if (!client) {
      throw new OAuthError(
        'invalid_client',
        'Unknown application, or its client metadata document could not be read',
      );
    }
    return client;
  }

  private async identify(
    clientId: string,
    address: string,
  ): Promise<WebClient | null> {
    const recognized = findRecognized(clientId);
    if (recognized) return { ...recognized, origin: 'recognized' };
    if (onlyRecognizedClients()) return null;
    const sealed = unseal<SealedClient>('client', clientId);
    if (sealed) {
      return {
        clientId,
        origin: 'dynamic-registration',
        name: sealed.n,
        redirectUris: sealed.r,
      };
    }
    return isMetadataUrl(clientId) ? this.document(clientId, address) : null;
  }

  private document(url: string, address: string): Promise<WebClient | null> {
    const cached = this.cache.get(url);
    if (cached && cached.until > Date.now()) return cached.client;
    if (new URL(url).host === ownHost()) return Promise.resolve(null);
    // Une demande en trop n'est pas un échec de l'application : non retenue.
    if (!this.fetchesPerAddress.take(address) || !this.fetches.take('all')) {
      throw new OAuthError(
        'temporarily_unavailable',
        'Too many new applications, try again in a minute',
        429,
      );
    }
    this.cache.delete(url);
    if (this.cache.size >= MAX_CACHED) {
      const [oldest] = this.cache.keys();
      this.cache.delete(oldest);
    }
    const entry = {
      until: Date.now() + FAILED_FOR,
      client: this.fetcher.fetch(url).then(
        (body) => {
          const client = readDocument(url, body);
          if (client) entry.until = Date.now() + FOUND_FOR;
          return client;
        },
        (error: Error) => {
          this.logger.warn(error.message);
          return null;
        },
      ),
    };
    this.cache.set(url, entry);
    return entry.client;
  }

  /** Inscription dynamique (RFC 7591), sans rien garder. */
  register(body: unknown): Registration {
    const metadata = (body ?? {}) as Record<string, unknown>;
    const { redirect_uris: declared, client_name: name } = metadata;
    const uris = readRedirectUris(declared, true);
    if (!uris) {
      throw new OAuthError(
        'invalid_redirect_uri',
        'redirect_uris must be https addresses, or http addresses on 127.0.0.1, localhost or [::1], without fragment',
      );
    }
    const recognized = recognizeRegistration(uris);
    if (recognized) {
      return {
        client_id: recognized.clientId,
        client_name: recognized.name,
        redirect_uris: uris,
      };
    }
    if (onlyRecognizedClients()) {
      throw new OAuthError(
        'invalid_redirect_uri',
        'This server only accepts the applications it already knows',
      );
    }
    const safeName = safeDeclaredName(name);
    const clientId = seal('client', {
      n: safeName,
      r: uris,
    } as SealedClient);
    if (clientId.length > MAX_CLIENT_ID) {
      throw new OAuthError('invalid_client_metadata', 'Too many redirect_uris');
    }
    return {
      client_id: clientId,
      ...(safeName && { client_name: safeName }),
      redirect_uris: uris,
    };
  }
}

export const allowsRedirect = (
  client: WebClient,
  uri: unknown,
): uri is string =>
  typeof uri === 'string' &&
  client.redirectUris.some((allowed) => redirectMatches(uri, allowed));

const ownHost = () => {
  const config = webDoorConfig();
  return config ? new URL(config.origin).host : '';
};

/**
 * Les schémas propres aux applications sont écartés sans refuser le reste : une
 * application déclare souvent les deux. `strict` : toute autre adresse
 * incorrecte fait refuser l'ensemble.
 */
function readRedirectUris(value: unknown, strict: boolean): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_URIS) return null;
  const host = ownHost();
  const kinds = value.map((uri) => redirectKind(uri, host));
  if (strict && kinds.includes('invalid')) return null;
  const uris = value.filter(
    (_, index) => kinds[index] === 'hosted' || kinds[index] === 'local',
  ) as string[];
  return uris.length ? [...new Set(uris)] : null;
}

function readDocument(url: string, body: unknown): WebClient | null {
  if (typeof body !== 'object' || body === null) return null;
  const document = body as Record<string, unknown>;
  if (document.client_id !== url) return null;
  // Un document public ne peut pas s'appuyer sur un secret partagé.
  if (
    document.client_secret !== undefined ||
    /^client_secret/.test(String(document.token_endpoint_auth_method ?? ''))
  ) {
    return null;
  }
  const redirectUris = readRedirectUris(document.redirect_uris, false);
  return (
    redirectUris && {
      clientId: url,
      origin: 'metadata-document',
      name: safeDeclaredName(document.client_name),
      redirectUris,
    }
  );
}
