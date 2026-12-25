const ROUTES = [
  ['GET', '/.well-known/oauth-protected-resource'],
  ['GET', '/.well-known/oauth-protected-resource/api/mcp'],
  ['GET', '/.well-known/oauth-authorization-server'],
  ['GET', '/.well-known/oauth-authorization-server/api'],
  ['GET', '/oauth/authorize'],
  ['POST', '/oauth/register'],
  ['POST', '/oauth/token'],
  ['POST', '/oauth/revoke'],
  ['POST', '/mcp'],
  ['GET', '/mcp'],
  ['POST', '/mcp-admin/oauth/requests/describe'],
  ['POST', '/mcp-admin/oauth/requests/approve'],
  ['POST', '/mcp-admin/oauth/requests/deny'],
  ['GET', '/mcp-admin/connections'],
  ['DELETE', '/mcp-admin/connections/1'],
  ['GET', `/mcp-files/${'a'.repeat(43)}/a.csv`],
];

describe('MCP web door, when it does not exist', () => {
  const originalEnv = process.env;
  beforeEach(() => jest.resetModules());
  afterEach(() => {
    process.env = originalEnv;
  });

  it('only says that it is absent on a website without a public MCP address', async () => {
    for (const env of [{}, { MCP_PUBLIC_URL: '' }] as Record<
      string,
      string
    >[]) {
      // Le banc et l'application doivent partager les mêmes modules.
      jest.resetModules();
      const { startWebDoor } = await import('./web-harness');
      const s = await startWebDoor({ publicPath: null, env });
      try {
        const session = await s.signIn(1);
        // Demandé à chaque ouverture : un 404 s'afficherait dans la console.
        const settings = await s.asUser(session, 'GET', '/mcp-admin/settings');
        expect([settings.status, await settings.text()]).toEqual([204, '']);
        expect((await s.call('/mcp-admin/settings')).status).toBe(401);
        for (const [method, path] of [
          ...ROUTES,
          ['POST', '/mcp-admin/enable'],
          ['POST', '/mcp-admin/visit'],
          ['GET', '/mcp-admin/activity'],
        ]) {
          const res = await s.asUser(session, method, path);
          expect([method, path, res.status]).toEqual([method, path, 404]);
        }
        // Les règles des formulaires et de l'origine ne changent pas non plus.
        expect((await s.form('/oauth/token', { a: '1' })).status).toBe(415);
        expect(
          (await s.call('/oauth/token', { headers: { origin: 'https://x.y' } }))
            .status,
        ).toBe(403);
      } finally {
        await s.stop();
      }
    }
  }, 60_000);

  it('has no controller nor provider on the desktop, whatever the environment', async () => {
    process.env = {
      ...originalEnv,
      DEV_ELECTRON: 'true',
      MCP_PUBLIC_URL: 'https://v3.example.org/api',
    };
    const web = await import('./providers');
    expect(web.WEB_CONTROLLERS).toEqual([]);
    expect(web.WEB_PROVIDERS).toEqual([]);
    // Une valeur qui ferait échouer le web n'empêche pas le bureau de démarrer.
    process.env.MCP_PUBLIC_URL = 'nonsense';
    jest.resetModules();
    expect((await import('./providers')).WEB_CONTROLLERS).toEqual([]);
  });

  it('refuses to load with an address that does not fit', async () => {
    process.env = { ...originalEnv, MCP_PUBLIC_URL: 'nonsense' };
    delete process.env.DEV_ELECTRON;
    await expect(import('./providers')).rejects.toThrow(
      'Invalid MCP_PUBLIC_URL',
    );
  });
});
