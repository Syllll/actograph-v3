import { loadPreferences } from 'src/utils/preferences.utils';

export function siteUrl(
  path: '' | 'features' | 'get' | 'auth/login' | 'download' | 'contact' | 'resources',
  language = loadPreferences().locale,
): string {
  if (process.env.WEB_LOCAL_DEMO === 'true') return '';
  const base = process.env.SITE_URL?.replace(/\/+$/, '');
  if (!base) return '';
  const locale = language.startsWith('en') ? 'en' : 'fr';
  return `${base}/${locale}/${path}`;
}
