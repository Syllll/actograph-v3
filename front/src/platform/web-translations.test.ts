import fr from 'src/i18n/fr';
import en from 'src/i18n/en-US';
import webFr from 'src/i18n/web/fr';
import webEn from 'src/i18n/web/en-US';
import { siteUrl } from './site';

function keys(object: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(object).flatMap(([name, value]): string[] =>
    value && typeof value === 'object'
      ? keys(value as Record<string, unknown>, prefix + name + '.')
      : [prefix + name]
  ).sort();
}

test('le calque web ne surcharge que des clés existantes dans les deux langues', () => {
  expect(keys(webEn)).toEqual(keys(webFr));
  expect(keys(fr)).toEqual(expect.arrayContaining(keys(webFr)));
  expect(keys(en)).toEqual(expect.arrayContaining(keys(webEn)));
  expect(keys(fr.web)).toEqual(keys(en.web));
  expect(keys(fr.observationTabs)).toEqual(keys(en.observationTabs));
});

test('liens de création et de récupération sur le site localisé', () => {
  const previous = process.env.SITE_URL;
  try {
    process.env.SITE_URL = 'https://site.test/';
    expect(siteUrl('get', 'fr')).toBe('https://site.test/fr/get');
    expect(siteUrl('auth/login', 'en-US')).toBe('https://site.test/en/auth/login');
    expect(siteUrl('download', 'en-US')).toBe('https://site.test/en/download');
  } finally {
    if (previous === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = previous;
  }
});
