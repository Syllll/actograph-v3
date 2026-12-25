/**
 * Le client officiel du SDK MCP, de la première erreur 401 à l'appel d'un outil
 * et au renouvellement automatique. Les paquets installés avec l'API (`server`,
 * `node`, `core`) ne contiennent pas ce client, et il n'en est pas une
 * dépendance : la suite est donc sautée, en CI aussi, sauf si
 * `ACTOGRAPH_MCP_CLIENT_DIR` désigne un dossier où `@modelcontextprotocol/client`
 * est installé. `flow.spec.ts` suit les mêmes échanges sans lui.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { IsNull, Like } from 'typeorm';
import { OAuthToken } from '../db/entities/oauth-token.entity';
import { Session, startWebDoor, WebDoorHarness } from './web-harness';

const dir = process.env.ACTOGRAPH_MCP_CLIENT_DIR;
const REDIRECT = 'http://127.0.0.1:43123/callback';
const DOCUMENT = 'https://agent.example/client.json';

(dir ? describe : describe.skip)('official MCP client', () => {
  let s: WebDoorHarness;
  let user: Session;
  // Chargé par Node et non par jest : ce paquet n'est pas du code de l'API.
  let sdk: any;

  beforeAll(async () => {
    sdk = createRequire(join(dir as string, 'package.json'))(
      '@modelcontextprotocol/client',
    );
    s = await startWebDoor();
    user = await s.signIn(4001);
    await s.enable(user);
    s.documents.set(DOCUMENT, {
      client_id: DOCUMENT,
      client_name: 'Agent',
      redirect_uris: [REDIRECT],
    });
  }, 30_000);
  afterAll(() => s?.stop());

  it.each([
    [
      // Reconnue, mais montrée comme une déclaration : son adresse est locale.
      'metadata-document',
      'https://claude.ai/oauth/claude-code-client-metadata',
      'Claude Code',
    ],
    ['metadata-document', DOCUMENT, 'Agent'],
    ['dynamic-registration', undefined, 'Outil libre'],
  ])('connects as a %s application', async (origin, url, name) => {
    const memory: Record<string, any> = {};
    const provider = {
      redirectUrl: REDIRECT,
      clientMetadataUrl: url,
      clientMetadata: {
        client_name: 'Outil libre',
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      },
      state: () => 'state-1',
      clientInformation: () => memory.client,
      saveClientInformation: (value: unknown) => (memory.client = value),
      tokens: () => memory.tokens,
      saveTokens: (value: unknown) => (memory.tokens = value),
      codeVerifier: () => memory.verifier,
      saveCodeVerifier: (value: unknown) => (memory.verifier = value),
      discoveryState: () => memory.discovery,
      saveDiscoveryState: (value: unknown) => (memory.discovery = value),
      redirectToAuthorization: (target: URL) => (memory.target = target),
    };
    const transport = () =>
      new sdk.StreamableHTTPClientTransport(new URL(s.resource), {
        authProvider: provider,
      });
    const make = () => new sdk.Client({ name: 'c', version: '0' });
    const first = transport();
    await expect(make().connect(first)).rejects.toBeDefined();
    expect(memory.target.searchParams.get('resource')).toBe(s.resource);

    const page = await fetch(memory.target, { redirect: 'manual' });
    const request = s.requestOf(page);
    const view = await s.json(s.decide(user, 'describe', request));
    expect(view.application).toMatchObject({ name, origin, local: true });
    const { redirectTo } = await s.json(s.decide(user, 'approve', request));
    await first.finishAuth(new URL(redirectTo).searchParams);

    const client = make();
    await client.connect(transport());
    const list = () =>
      client.callTool({ name: 'list_chronicles', arguments: {} });
    expect((await list()).structuredContent.source).toBe('web');
    const before = memory.tokens.access_token;
    await s.db.manager.update(
      OAuthToken,
      { usedAt: IsNull(), kind: Like('access:%' as 'access') },
      { expiresAt: 0 },
    );
    expect((await list()).structuredContent.source).toBe('web');
    expect(memory.tokens.access_token).not.toBe(before);
    await client.close();
  });
});
