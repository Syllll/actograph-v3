import type { McpWebApplication } from '@services/mcp/index.service';

/**
 * Adresse vers laquelle repart un accès, découpée pour l'affichage. Dans
 * `claude.ai.evil.example`, seul `evil.example` dit à qui l'accès est donné :
 * c'est lui qui doit se voir. Dans le doute, tout l'hôte est mis en avant.
 */
export interface RedirectHostParts {
  /** Début de l'hôte, choisi librement par le propriétaire du domaine. */
  prefix: string;
  /** Domaine enregistré, port compris, ou l'hôte entier dans le doute. */
  domain: string;
  /** Adresse internationalisée (`xn--`), montrée sous sa forme ASCII. */
  international: boolean;
}

/** Sous un pays (`co.uk`, `gouv.fr`), ces noms n'appartiennent à personne en particulier. */
const SHARED_SECOND_LEVELS = new Set([
  'ac', 'asso', 'co', 'com', 'edu', 'gob', 'gouv', 'gov', 'govt', 'gub', 'ltd',
  'mil', 'ne', 'net', 'nhs', 'nom', 'or', 'org', 'plc', 'sch',
]);

/** Hébergeurs où chacun ouvre son propre sous-domaine. */
const SHARED_HOSTS = new Set([
  'azurewebsites.net', 'cloudfront.net', 'firebaseapp.com', 'github.io', 'gitlab.io',
  'herokuapp.com', 'netlify.app', 'ngrok.app', 'ngrok.io', 'ngrok-free.app', 'onrender.com',
  'pages.dev', 'run.app', 'trycloudflare.com', 'vercel.app', 'web.app', 'workers.dev',
]);

const MAX_PREFIX = 24;
const MAX_DOMAIN = 48;

const shorten = (text: string, max: number) => {
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) / 2);
  return `${text.slice(0, head)}…${text.slice(head + 1 - max)}`;
};

/** Forme ASCII d'un hôte ; un texte illisible reste montré, sans caractère trompeur. */
const toAscii = (host: string) => {
  try {
    return new URL(`https://${host}`).host;
  } catch {
    return host.replace(/[^\x21-\x7e]/g, '?');
  }
};

/** Nombre d'étiquettes du domaine enregistré, ou null dans le doute. */
const domainSize = (labels: string[]): number | null => {
  const [second, top] = labels.slice(-2);
  // Adresse IP, nom seul, ou étiquette vide.
  if (labels.length < 2 || !/[a-z]/.test(top) || labels.includes('')) return null;
  const underCountry = top.length === 2;
  if (SHARED_HOSTS.has(`${second}.${top}`) || (underCountry && SHARED_SECOND_LEVELS.has(second))) return 3;
  // `xy.pays` : domaine très court ou suffixe partagé absent de la liste.
  return underCountry && second.length <= 2 ? null : 2;
};

export function describeRedirectHost(host: string): RedirectHostParts {
  const [, name, port] = /^(.*?)\.?(:\d+)?$/.exec(toAscii(host)) ?? ['', host, undefined];
  const labels = name.split('.');
  const size = name.startsWith('[') ? null : domainSize(labels);
  const prefix = size === null ? [] : labels.slice(0, -size);
  return {
    prefix: prefix.length ? `${shorten(prefix.join('.'), MAX_PREFIX)}.` : '',
    domain: shorten(labels.slice(prefix.length).join('.'), MAX_DOMAIN) + (port ?? ''),
    international: labels.some((label) => label.startsWith('xn--')),
  };
}

/** Le même affichage en une ligne de texte. */
export const redirectHostText = (host: string) => {
  const { prefix, domain } = describeRedirectHost(host);
  return prefix + domain;
};

/**
 * Une adresse locale ne prouve rien : n'importe quel programme de l'appareil
 * peut s'y présenter sous le nom d'une application connue.
 */
export const isRecognized = (application?: Pick<McpWebApplication, 'origin' | 'local'>): boolean =>
  application?.origin === 'recognized' && application.local === false;
