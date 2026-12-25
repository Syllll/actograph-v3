import { attachment, fileBase, urlName } from './file-name';

describe('fileBase', () => {
  it.each([
    ['Réunion du 3 décembre', 'Réunion du 3 décembre'],
    ['日本語 Ελληνικά', '日本語 Ελληνικά'],
    ['../../etc/passwd', '_.._etc_passwd'],
    ['C:\\Users\\x: "a" <b>|?*', 'C_Users_x_ _a_ _b_'],
    ['CON', '_CON'],
    ['aux.txt', '_aux.txt'],
    ['Console', 'Console'],
    ['😀 pause', '😀 pause'],
    // Le sens d'écriture forcé ferait lire « exe.csv » à l'envers.
    ['photo\u202egnp.exe', 'photognp.exe'],
    ['a\u0000b\nc\ud800', 'a_b_c'],
    [' . nom . ', 'nom'],
    ['', 'chronique'],
    ['...', 'chronique'],
    ['///', 'chronique'],
  ])('%j becomes %j', (title, expected) => {
    expect(fileBase(title)).toBe(expected);
  });

  it('keeps the whole name under the limit of the file systems', () => {
    expect(fileBase('é'.repeat(300))).toBe('é'.repeat(80));
    const wide = fileBase('😀'.repeat(300));
    expect(Buffer.byteLength(wide)).toBeLessThanOrEqual(180);
    // Aucune lettre coupée en deux.
    expect(wide).toMatch(/^😀+$/u);
  });

  it.each([
    ['Réunion (3) d’été_2026-12-25.csv', 'Reunion_3_d_ete_2026-12-25.csv'],
    ['日本語_2026-12-25.svg', '2026-12-25.svg'],
    ['a?b#c%2F&d.csv', 'a_b_c_2F_d.csv'],
  ])('writes %j in an address as %j', (name, expected) => {
    expect(urlName(name)).toBe(expected);
  });

  it('writes a download header no name can break', () => {
    expect(attachment('Été "1".csv')).toBe(
      'attachment; filename="Ete _1_.csv"; filename*=UTF-8\'\'%C3%89t%C3%A9%20%221%22.csv',
    );
    expect(attachment(`a'(b)*\r\nx.csv`)).toMatch(/^[\x20-\x7e]+$/);
  });
});
