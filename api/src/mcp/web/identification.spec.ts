import { addressKey, isPublicAddress } from './addresses';
import {
  onlyRecognizedClients,
  parsePublicUrl,
  validateWebDoor,
} from './config';
import { RateLimit } from './limits';
import { safeDeclaredName } from './names';
import { RECOGNIZED_CLIENTS } from './recognized';
import { callbackUrl, redirectKind, redirectMatches } from './redirect-uris';
import { seal, unseal } from './seal';

describe('public addresses', () => {
  it.each([
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '100.64.0.1',
    '100.127.255.255',
    '127.0.0.1',
    '127.255.255.254',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.0.0.1',
    '192.0.2.1',
    '192.88.99.1',
    '192.168.1.1',
    '198.18.0.1',
    '198.19.255.255',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '::ffff:7f00:1',
    '::127.0.0.1',
    '64:ff9b::7f00:1',
    '64:ff9b:1::1',
    '100::1',
    '2001::1',
    '2001:0:7f00:1::',
    '2001:db8::1',
    '2002:7f00:1::',
    '3fff::1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'fe80::1%eth0',
    '2606:4700::1%eth0',
    'fec0::1',
    'ff02::1',
    // Écritures que d'autres programmes comprennent autrement.
    '127.1',
    '0177.0.0.1',
    '0x7f000001',
    '2130706433',
    '',
    'localhost',
  ])('refuses %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    '1.1.1.1',
    '8.8.8.8',
    '9.255.255.255',
    '11.0.0.0',
    '100.63.255.255',
    '100.128.0.0',
    '172.15.255.255',
    '172.32.0.0',
    '192.167.255.255',
    '198.17.255.255',
    '223.255.255.255',
    '2606:4700:4700::1111',
    '2a00:1450:4007::1',
  ])('accepts %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it('counts an IPv6 network once, and IPv4 the same in both forms', () => {
    const key = '2a01:e0a:12:3400::/64';
    for (const address of [
      '2a01:e0a:12:3400::1',
      '2a01:0e0a:0012:3400:ffff:ffff:ffff:ffff',
      '2A01:E0A:12:3400:1::2',
    ]) {
      expect(addressKey(address)).toBe(key);
    }
    expect(addressKey('2a01:e0a:12:3401::1')).not.toBe(key);
    expect(addressKey('::1')).toBe('0:0:0:0::/64');
    expect(addressKey('::ffff:192.0.2.7')).toBe('192.0.2.7');
    expect(addressKey('192.0.2.7')).toBe('192.0.2.7');
    expect(addressKey(undefined)).toBe('unknown');
  });
});

describe('rate limits', () => {
  it('stay open to new addresses when full', () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(0);
    try {
      const limit = new RateLimit(1);
      for (let n = 0; n < 25_000; n++) expect(limit.take(n)).toBe(true);
      expect(limit.take(24_999)).toBe(false);
      expect(limit.take('new')).toBe(true);
      expect(limit.take('new')).toBe(false);
      clock.mockReturnValue(60_000);
      expect(limit.take('new')).toBe(true);
    } finally {
      clock.mockRestore();
    }
  });
});

describe('redirect addresses', () => {
  const kind = (uri: unknown) => redirectKind(uri, 'app.actograph.test');

  it.each([
    ['https://app.example/cb', 'hosted'],
    ['https://app.example:8443/cb?x=1', 'hosted'],
    ['http://127.0.0.1:1234/cb', 'local'],
    ['http://localhost/cb?x=1', 'local'],
    ['http://[::1]:1/cb', 'local'],
    ['https://localhost:1/cb', 'local'],
    ['cursor://x/cb', 'custom'],
    ['com.example.app:/cb', 'custom'],
  ])('%s is %s', (uri, expected) => {
    expect(kind(uri)).toBe(expected);
  });

  it.each([
    'http://app.example/cb',
    'http://127.0.0.2/cb',
    'http://localhost.evil.example/cb',
    'http://0.0.0.0/cb',
    'https://app.example/cb#x',
    'https://app.example/cb#',
    'https://user@app.example/cb',
    'https://@app.example/cb',
    'https://app.example\\@evil.example/',
    'https:app.example/cb',
    'https:///app.example/cb',
    'https://аpp.example/cb',
    'https://app.example/a b',
    'https://app.example/\n',
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,x',
    'file:///etc/passwd',
    '//app.example/cb',
    '/cb',
    '',
    'https://app.actograph.test/x',
    'https://actograph.io/x',
    'https://V3.ActoGraph.io/x',
    'https://app.actograph.test:8443/x',
    'https://app.actograph.test./x',
    'https://v3.actograph.io./x',
    'https://actograph.io./x',
    'https://app.example./cb',
    'https://app.example/' + 'x'.repeat(512),
    42,
    null,
  ])('%s is refused', (uri) => {
    expect(kind(uri)).toBe('invalid');
  });

  it('match exactly, except for the port of a local address', () => {
    const base = 'http://127.0.0.1:8080/cb';
    expect(redirectMatches('http://127.0.0.1:9/cb', base)).toBe(true);
    expect(redirectMatches('http://127.0.0.1/cb', base)).toBe(true);
    for (const other of [
      'http://localhost:8080/cb',
      'http://127.0.0.1:8080/cb/',
      'http://127.0.0.1:8080/CB',
      'http://127.0.0.1:0/cb',
      'http://127.0.0.1:70000/cb',
      'http://127.0.0.1:9/cb?x=1',
    ]) {
      expect(redirectMatches(other, base)).toBe(false);
    }
    expect(
      redirectMatches('https://a.example:1/cb', 'https://a.example:2/cb'),
    ).toBe(false);
  });

  it('keep their own parameters, never ours', () => {
    const url = callbackUrl('https://a.example/cb?x=1&code=forged', {
      code: 'real',
      state: undefined,
      iss: 'https://b.example',
    });
    expect(url).toBe(
      'https://a.example/cb?x=1&code=real&iss=https%3A%2F%2Fb.example',
    );
  });

  it('of recognized applications would all be accepted', () => {
    for (const { redirectUris } of RECOGNIZED_CLIENTS) {
      for (const uri of redirectUris) {
        expect(['hosted', 'local']).toContain(kind(uri));
      }
    }
  });
});

describe('declared names', () => {
  it.each([
    ['Mon assistant', 'Mon assistant'],
    ['  Notes \t\n de   labo ', 'Notes de labo'],
    ['Notes\u200b\u202e\u2066\ufeff IA\u0000', 'Notes IA'],
    ['Ｎｏｔｅｓ', 'Notes'],
    ['Éthologie & Cie (v2)', 'Éthologie & Cie (v2)'],
    ['Мой помощник', 'Мой помощник'],
    ['我的助手 Pro', '我的助手 Pro'],
    ['Agent 007', 'Agent 007'],
    ['x'.repeat(100), 'x'.repeat(60)],
    ['Application vérifiée ✅', 'Application'],
    ['Outil officiel ☑️ (Verified)', 'Outil ()'],
    ['🔒 Notes ★ IA ™', 'Notes IA TM'],
    ['Vérificateur de notes', 'Vérificateur de notes'],
    ['Unofficial notes', 'Unofficial notes'],
    ['a' + '\u0301'.repeat(20), 'á\u0301\u0301'],
  ])('%j is shown as %j', (declared, shown) => {
    expect(safeDeclaredName(declared)?.normalize('NFKC')).toBe(
      shown.normalize('NFKC'),
    );
  });

  it.each([
    'Claude',
    'CLAUDE Desktop',
    'My Claude helper',
    'C l a u d e',
    'C.l-a_u.d/e',
    'Cláudè',
    'CIaude',
    'C1aude',
    'C|aude',
    'Clаude',
    'Сlaude',
    'С\u0406\u0430ude',
    'ᴄʟᴀᴜᴅᴇ',
    'ⓒⓛⓐⓤⓓⓔ',
    '𝐂𝐥𝐚𝐮𝐝𝐞',
    'Cla\u200bude',
    'Cla\u00adude',
    'Chat GPT',
    'ChatGРT',
    'Chat-6PT',
    '0penAI',
    'Open AI',
    'OPEИAI',
    'OpenAl',
    'Anthropic',
    'Anthrοpic',
    'Curs0r',
    'Mistral',
    'M1stral',
    'Le Chat',
    'GitHub Copilot',
    'VS Code',
    'Visual Studio',
    'ActoGraph',
    'Acto Graph officiel',
    'Actоgraph',
    'x'.repeat(70) + ' Claude',
    'Vérifié ✅',
    'v é r i f i é',
    'O.f.f.i.c.i.a.l app',
    '✅',
    'ᏟᏞᎪႮᎠᎬ',
    '\u202e\u200b',
    '***',
    '',
    42,
    null,
    undefined,
  ])('%j is dropped', (declared) => {
    expect(safeDeclaredName(declared)).toBeNull();
  });
});

describe('sealed values', () => {
  const { JWT_SECRET } = process.env;
  beforeEach(() => (process.env.JWT_SECRET = 'x'.repeat(32)));
  afterAll(() => {
    if (JWT_SECRET === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = JWT_SECRET;
  });

  it('open only here, for the same use, in one single writing', () => {
    const value = { a: 'é' };
    const sealed = seal('request', value);
    expect(unseal('request', sealed)).toEqual(value);
    expect(unseal('client', sealed)).toBeUndefined();
    expect(
      unseal('client', sealed.replace('agw_rq1', 'agw_cl1')),
    ).toBeUndefined();
    const alphabet =
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    for (const last of alphabet) {
      const other = sealed.slice(0, -1) + last;
      if (other !== sealed) expect(unseal('request', other)).toBeUndefined();
    }
    for (const other of ['', '.', sealed + '=', ' ' + sealed, sealed + '.x']) {
      expect(unseal('request', other)).toBeUndefined();
    }
    process.env.JWT_SECRET = 'y'.repeat(32);
    expect(unseal('request', sealed)).toBeUndefined();
  });
});

describe('hosting settings', () => {
  const FRONTEND_URL = 'https://v3.example.org';

  it('describe one resource, under the address of the application', () => {
    expect(parsePublicUrl(FRONTEND_URL + '/api', FRONTEND_URL)).toEqual({
      issuer: 'https://v3.example.org/api',
      path: '/api',
      origin: FRONTEND_URL,
      resource: 'https://v3.example.org/api/mcp',
      resourceMetadata:
        'https://v3.example.org/.well-known/oauth-protected-resource/api/mcp',
    });
    expect(parsePublicUrl(FRONTEND_URL, FRONTEND_URL).resourceMetadata).toBe(
      'https://v3.example.org/.well-known/oauth-protected-resource/mcp',
    );
    const local = 'http://127.0.0.1:18481';
    expect(parsePublicUrl(local + '/api', local).path).toBe('/api');
  });

  it.each([
    'v3.example.org/api',
    'http://v3.example.org/api',
    'ftp://v3.example.org/api',
    'https://other.example.org/api',
    'https://v3.example.org:8443/api',
    'https://V3.example.org/api',
    'https://v3.example.org/',
    'https://v3.example.org/api/',
    'https://v3.example.org//api',
    'https://v3.example.org/api/mcp/../x',
    'https://v3.example.org/a%20b',
    'https://v3.example.org/mcp',
    'https://v3.example.org/oauth',
    'https://user@v3.example.org/api',
    'https://v3.example.org/api?x=1',
    'https://v3.example.org/api#x',
    ' https://v3.example.org/api',
  ])('refuse %s', (MCP_PUBLIC_URL) => {
    expect(() => validateWebDoor({ FRONTEND_URL, MCP_PUBLIC_URL })).toThrow(
      'MCP_PUBLIC_URL',
    );
  });

  it('refuse a value that is not one of the choices', () => {
    for (const [key, good, bad] of [
      ['MCP_WEB_CLIENTS', ['', 'open', 'known'], ['Open', 'all']],
      ['MCP_ENTITLEMENT', ['', 'professional', 'all'], ['ALL', 'pro']],
      [
        'MCP_MAX_READINGS_PER_CHRONICLE',
        ['', '100', '20000'],
        ['0', '20 000', '2e4', '-1'],
      ],
      ['MCP_WEB_MAX_IDLE_DAYS', ['', '1', '7', '30'], ['0', '31', '7.5', 'x']],
    ] as const) {
      for (const value of good) {
        expect(() => validateWebDoor({ [key]: value })).not.toThrow();
      }
      for (const value of bad) {
        expect(() => validateWebDoor({ [key]: value })).toThrow(key);
      }
    }
    const { MCP_WEB_CLIENTS } = process.env;
    delete process.env.MCP_WEB_CLIENTS;
    expect(onlyRecognizedClients()).toBe(false);
    if (MCP_WEB_CLIENTS) process.env.MCP_WEB_CLIENTS = MCP_WEB_CLIENTS;
  });
});
