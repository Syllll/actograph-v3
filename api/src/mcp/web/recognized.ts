import { redirectMatches } from './redirect-uris';

export interface RecognizedClient {
  clientId: string;
  name: string;
  redirectUris: string[];
}

/**
 * Applications reconnues : identifiant et adresses de retour relevés dans les
 * documents publiés par leurs éditeurs le 24 décembre 2026. Rien n'est lu sur
 * le réseau pour elles. Si un éditeur change d'adresse, son application est
 * refusée jusqu'à la mise à jour de cette liste.
 */
export const RECOGNIZED_CLIENTS: readonly RecognizedClient[] = [
  {
    clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
    name: 'Claude',
    redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
  },
  {
    clientId: 'https://claude.ai/oauth/claude-code-client-metadata',
    name: 'Claude Code',
    redirectUris: ['http://localhost/callback', 'http://127.0.0.1/callback'],
  },
  {
    clientId: 'https://chatgpt.com/oauth/client.json',
    name: 'ChatGPT',
    redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
  },
  {
    clientId: 'https://chatgpt.com/oauth/codex/client.json',
    name: 'Codex',
    redirectUris: ['http://127.0.0.1/callback', 'http://localhost/callback'],
  },
  {
    clientId: 'https://vscode.dev/oauth/client-metadata.json',
    name: 'Visual Studio Code',
    redirectUris: ['http://127.0.0.1:33418/', 'https://vscode.dev/redirect'],
  },
  {
    clientId: 'https://cursor.com/oauth/mcp-client.json',
    name: 'Cursor',
    // Le document publié cite aussi un robot et grok.com : non accordés.
    redirectUris: [
      'https://www.cursor.com/agents/mcp/oauth/callback',
      'http://localhost:8787/callback',
      'http://127.0.0.1:8787/callback',
    ],
  },
  {
    // Mistral n'a pas de document : cet identifiant est donné à l'inscription.
    clientId: 'dcr-mistral',
    name: 'Mistral',
    redirectUris: [
      'https://callback.mistral.ai/v1/integrations_auth/oauth2_callback',
    ],
  },
];

export const findRecognized = (clientId: string) =>
  RECOGNIZED_CLIENTS.find((client) => client.clientId === clientId);

/**
 * Inscription d'une application reconnue. L'adresse publique de l'éditeur doit
 * en faire partie : lui seul la reçoit. Des adresses locales seules, que tout
 * programme peut déclarer, ne prouvent rien.
 */
export function recognizeRegistration(
  uris: string[],
): RecognizedClient | undefined {
  return RECOGNIZED_CLIENTS.find(
    ({ redirectUris }) =>
      uris.some(
        (uri) => uri.startsWith('https://') && redirectUris.includes(uri),
      ) &&
      uris.every((uri) =>
        redirectUris.some((allowed) => redirectMatches(uri, allowed)),
      ),
  );
}
