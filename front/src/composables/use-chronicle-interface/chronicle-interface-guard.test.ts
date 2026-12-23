/**
 * Règle 2 de l'Atelier : l'écran préféré d'une chronique n'est lu que par la
 * navigation. Aucun autre fichier n'importe `use-chronicle-interface` ni ne
 * lit `meta.interface` ; le moteur du graphe et les statistiques n'en savent
 * rien. Voir docs/plans/20261223-atelier-parcours-Sylvain-Meylan.md.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, sep } from 'path';

const frontSrc = join(__dirname, '..', '..');
const repoRoot = join(frontSrc, '..', '..');

/** Fichiers de `front/src` autorisés, relatifs à `front/src`. */
const ALLOWED = [
  /^composables\/use-chronicle-interface\//,
  /^composables\/use-chronicle-navigation\/index\.ts$/,
  /^composables\/use-chronicle-actions\/index\.ts$/,
  /^platform\/observation-session\.ts$/,
  /^router\/user\/index\.ts$/,
  // Boutons de bascule (l'entrée « Atelier » du menu est dans use-chronicle-navigation).
  /^components\/chronicle-interface\/[^/]+\.vue$/,
];

const READS = [
  /use-chronicle-interface/,
  /\bmeta\??\.interface\b/,
  /\[\s*['"`]interface['"`]\s*\]/,
  /\binterface\s*:\s*['"`]parcours['"`]/,
  /normalizeChronicleInterface/,
  /CHRONICLE_INTERFACE_META_KEY/,
];

const isTest = (path: string) => /(\.test|\.spec)\.[jt]s$/.test(path) || path.split(sep).includes('__tests__');

function sourceFiles(dir: string, extensions: RegExp): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path, extensions));
    else if (extensions.test(name) && !isTest(path)) files.push(path);
  }
  return files;
}

const offenders = (dir: string, extensions: RegExp, allowed: RegExp[], patterns: RegExp[]) =>
  sourceFiles(dir, extensions)
    .map((path) => relative(dir, path).split(sep).join('/'))
    .filter((path) => !allowed.some((rule) => rule.test(path)))
    .filter((path) => {
      const text = readFileSync(join(dir, path), 'utf8');
      return patterns.some((pattern) => pattern.test(text));
    });

describe("règle 2 : la préférence d'écran n'est lue que par la navigation", () => {
  it('front/src : seuls les fichiers autorisés lisent la préférence', () => {
    expect(offenders(frontSrc, /\.(ts|vue|js)$/, ALLOWED, READS)).toEqual([]);
  });

  it('le test détecte bien une lecture hors liste', () => {
    expect(READS.some((pattern) => pattern.test('const x = observation.meta?.interface;'))).toBe(true);
    expect(READS.some((pattern) => pattern.test('import { x } from "src/composables/use-chronicle-interface";'))).toBe(true);
    expect(READS.some((pattern) => pattern.test('interface Foo { bar: string }'))).toBe(false);
  });

  it('packages/graph/src et packages/core/src/statistics ne mentionnent pas la clé', () => {
    const patterns = [...READS, /chronicle-interface/, /ChronicleInterface/];
    expect(offenders(join(repoRoot, 'packages', 'graph', 'src'), /\.ts$/, [], patterns)).toEqual([]);
    expect(offenders(join(repoRoot, 'packages', 'core', 'src', 'statistics'), /\.ts$/, [], patterns)).toEqual([]);
  });
});
