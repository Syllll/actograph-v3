import { describeRedirectHost, redirectHostText } from './redirect-host';

it.each([
  ['claude.ai', '', 'claude.ai'],
  ['claude.ai.evil.example', 'claude.ai.', 'evil.example'],
  ['www.chatgpt.com', 'www.', 'chatgpt.com'],
  ['claude.ai.shop.co.uk', 'claude.ai.', 'shop.co.uk'],
  ['login.site.com.au', 'login.', 'site.com.au'],
  ['mcp.labo.gouv.fr', 'mcp.', 'labo.gouv.fr'],
  ['claude.ai.evil.github.io', 'claude.ai.', 'evil.github.io'],
  ['co.uk', '', 'co.uk'],
  // Dans le doute, tout l'hôte.
  ['claude.zz.uk', '', 'claude.zz.uk'],
  ['203.0.113.7:8443', '', '203.0.113.7:8443'],
  ['[2001:db8::1]:8443', '', '[2001:db8::1]:8443'],
  ['intranet', '', 'intranet'],
  // Point final et port.
  ['v3.actograph.io.', 'v3.', 'actograph.io'],
  ['claude.ai.evil.example.:8443', 'claude.ai.', 'evil.example:8443'],
])('%s puts forward the domain that receives the access', (host, prefix, domain) => {
  expect(describeRedirectHost(host)).toEqual({ prefix, domain, international: false });
  expect(redirectHostText(host)).toBe(prefix + domain);
});

it.each(['xn--clade-5va.ai', 'cla\u{FC}de.ai', 'www.xn--clade-5va.ai'])('shows %s in ASCII and says so', (host) => {
  const { domain, international } = describeRedirectHost(host);
  expect(international).toBe(true);
  expect(domain).toMatch(/^xn--[a-z0-9-]+\.ai$/);
});

it('shortens a very long host in the middle, never the domain that matters', () => {
  const { prefix, domain } = describeRedirectHost(`claude.ai.${'secure-login.'.repeat(14)}evil.example`);
  expect(domain).toBe('evil.example');
  expect(prefix).toMatch(/^claude\.ai\..*….*\.$/);
  expect(prefix.length).toBeLessThanOrEqual(25);
  expect(describeRedirectHost(`${'a'.repeat(63)}.example`).domain).toMatch(/^a+…a+\.example$/);
});

it('never lets an unreadable host reorder or hide text', () => {
  expect(redirectHostText('evil .example\u202Eia.edualc')).toBe('evil?.example?ia.edualc');
});
