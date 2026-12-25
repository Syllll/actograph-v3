import {
  CHANGELOG_DETAIL_KINDS,
  CHANGELOG_LANGUAGES,
  CHANGELOG_LIMITS,
  CHANGELOG_TARGETS,
  ChangelogEntry,
  ChangelogTarget,
} from './types';
import { compareChangelogVersions, isChangelogVersion } from './versions';

const ENTRY_KEYS = ['version', 'date', 'targets', ...CHANGELOG_LANGUAGES];
const TARGET_NAME = /^[a-z][a-z-]{0,19}$/;
const TEXT_KEYS = ['title', 'summary', 'details'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Vrai si le texte contient un caractère de contrôle (C0, C1), un séparateur de
 * ligne ou un contrôle bidirectionnel, qui réordonnerait le texte à l'affichage.
 * Mêmes règles que `is_forbidden` dans `scripts/changelog.sh`.
 */
function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) ||
      (code >= 0x2028 && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) return true;
  }
  return false;
}

export interface ChangelogValidationOptions {
  /**
   * Refuse les clés inconnues. À activer pour les fichiers du dépôt (une faute
   * de frappe ne doit pas faire disparaître une rubrique) ; à laisser désactivé
   * pour le flux réseau, qu'une version plus récente peut avoir enrichi.
   */
  strictKeys?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRealDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function lineProblem(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return 'must be a string';
  if (value.trim() !== value || value.length === 0) return 'must not be empty or padded';
  if (value.length > maxLength) return `must not exceed ${maxLength} characters`;
  if (hasControlCharacter(value)) return 'must be a single line of plain text';
  return undefined;
}

function listProblems(
  value: unknown, path: string, maxItems: number, maxLength: number, problems: string[],
): void {
  if (!Array.isArray(value)) {
    problems.push(`${path} must be a list`);
    return;
  }
  if (value.length > maxItems) problems.push(`${path} must not exceed ${maxItems} items`);
  value.forEach((item, index) => {
    const problem = lineProblem(item, maxLength);
    if (problem) problems.push(`${path}[${index}] ${problem}`);
  });
}

function unknownKeys(value: Record<string, unknown>, known: readonly string[], path: string): string[] {
  return Object.keys(value)
    .filter((key) => !known.includes(key))
    .map((key) => `${path}${key} is not a known field`);
}

function textProblems(value: unknown, language: string, strictKeys: boolean, problems: string[]): void {
  if (!isRecord(value)) {
    problems.push(`${language} must be an object`);
    return;
  }
  if (strictKeys) problems.push(...unknownKeys(value, TEXT_KEYS, `${language}.`));
  const title = lineProblem(value.title, CHANGELOG_LIMITS.titleLength);
  if (title) problems.push(`${language}.title ${title}`);
  listProblems(value.summary, `${language}.summary`, CHANGELOG_LIMITS.summaryItems,
    CHANGELOG_LIMITS.summaryItemLength, problems);
  if (Array.isArray(value.summary) && value.summary.length === 0)
    problems.push(`${language}.summary must not be empty`);
  if (!isRecord(value.details)) {
    problems.push(`${language}.details must be an object`);
    return;
  }
  if (strictKeys)
    problems.push(...unknownKeys(value.details, CHANGELOG_DETAIL_KINDS, `${language}.details.`));
  for (const kind of CHANGELOG_DETAIL_KINDS) {
    if (value.details[kind] === undefined) continue;
    listProblems(value.details[kind], `${language}.details.${kind}`, CHANGELOG_LIMITS.detailItems,
      CHANGELOG_LIMITS.detailItemLength, problems);
  }
}

function isKnownTarget(value: unknown): value is ChangelogTarget {
  return (CHANGELOG_TARGETS as readonly unknown[]).includes(value);
}

/**
 * Cibles : une liste non vide, sans doublon. Un fichier du dépôt ne nomme que
 * des cibles connues ; le flux réseau peut en porter une que cette version ne
 * connaît pas encore, écartée à la lecture par `parseChangelogEntries`.
 */
function targetsProblems(value: unknown, strictKeys: boolean, problems: string[]): void {
  if (!Array.isArray(value) || value.length === 0) {
    problems.push('targets must be a non-empty list');
    return;
  }
  if (value.length > CHANGELOG_LIMITS.targets)
    problems.push(`targets must not exceed ${CHANGELOG_LIMITS.targets} items`);
  value.forEach((target, index) => {
    if (typeof target !== 'string' || !TARGET_NAME.test(target))
      problems.push(`targets[${index}] must be a target name`);
    else if (strictKeys && !isKnownTarget(target))
      problems.push(`targets[${index}] must be one of ${CHANGELOG_TARGETS.join(', ')}`);
    else if (value.indexOf(target) !== index)
      problems.push(`targets[${index}] is listed twice`);
  });
}

/**
 * Liste les défauts d'une entrée, en anglais pour les journaux et les tests.
 * Une liste vide signifie que `value` est une `ChangelogEntry` utilisable.
 */
export function validateChangelogEntry(
  value: unknown, options: ChangelogValidationOptions = {},
): string[] {
  if (!isRecord(value)) return ['entry must be an object'];
  const strictKeys = options.strictKeys ?? false;
  const problems: string[] = strictKeys ? unknownKeys(value, ENTRY_KEYS, '') : [];
  if (!isChangelogVersion(value.version)) problems.push('version must look like 3.1.15');
  if (typeof value.date !== 'string' || !isRealDate(value.date))
    problems.push('date must be a real date written YYYY-MM-DD');
  targetsProblems(value.targets, strictKeys, problems);
  for (const language of CHANGELOG_LANGUAGES)
    textProblems(value[language], language, strictKeys, problems);
  return problems;
}

/**
 * Lit des entrées venues d'une source non sûre (fichiers embarqués, flux
 * réseau) : accepte une liste ou un flux `{ entries }`, écarte sans bruit ce
 * qui est invalide ou en double, ne garde de chaque entrée que les cibles
 * connues, et rend les entrées de la plus récente à la plus ancienne,
 * plafonnées aux plus récentes. Ne lève jamais d'erreur.
 */
export function parseChangelogEntries(value: unknown): ChangelogEntry[] {
  const candidates = Array.isArray(value) ? value : isRecord(value) ? value.entries : undefined;
  if (!Array.isArray(candidates)) return [];
  const byVersion = new Map<string, ChangelogEntry>();
  for (const candidate of candidates) {
    if (validateChangelogEntry(candidate).length > 0) continue;
    const read = candidate as ChangelogEntry;
    if (byVersion.has(read.version)) continue;
    byVersion.set(read.version, { ...read, targets: read.targets.filter(isKnownTarget) });
  }
  return [...byVersion.values()]
    .sort((a, b) => compareChangelogVersions(b.version, a.version))
    .slice(0, CHANGELOG_LIMITS.entries);
}
