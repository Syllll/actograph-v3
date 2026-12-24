import { compareChangelogVersions, isChangelogVersion } from '../../changelog';

describe('versions du changelog', () => {
  it.each(['0.0.0', '3.1.15', '10.20.300', '999999.0.0'])('accepte %s', (version) => {
    expect(isChangelogVersion(version)).toBe(true);
  });

  it.each(['', '3.1', '3.1.15.1', 'v3.1.15', '3.01.5', '3.1.15-beta', '3.1.15\n', ' 3.1.15',
    '1000000.0.0', 3, null, undefined, ['3.1.15']])('refuse %j', (version) => {
    expect(isChangelogVersion(version)).toBe(false);
  });

  it('compare chaque composante comme un nombre', () => {
    const versions = ['3.1.9', '3.10.0', '3.1.10', '10.0.0', '3.2.0'];
    expect(versions.sort(compareChangelogVersions))
      .toEqual(['3.1.9', '3.1.10', '3.2.0', '3.10.0', '10.0.0']);
    expect(compareChangelogVersions('3.1.10', '3.1.10')).toBe(0);
  });

  it('lève une erreur qui nomme le numéro invalide', () => {
    expect(() => compareChangelogVersions('3.1', '3.1.0')).toThrow('Invalid version: 3.1');
    expect(() => compareChangelogVersions('3.1.0', 'x')).toThrow('Invalid version: x');
  });
});
