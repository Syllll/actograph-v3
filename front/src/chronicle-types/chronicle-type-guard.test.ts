/**
 * Garde des types de chronique et des interfaces de travail :
 * 1. seul `@actograph/core` lit ou écrit leurs clés dans `meta` ;
 * 2. personne ne compare un identifiant de type ou d'interface : on interroge
 *    les registres (core, `src/chronicle-types/`, `use-chronicle-interface/`) ;
 * 3. l'interface n'est lue que par la navigation ;
 * 4. l'écran Atelier, le moteur du graphe et les statistiques n'en savent rien ;
 * 5. seul `convertTo` écrit un fait dont dépend le type, et un seul endroit
 *    ouvre le dialogue de conversion ;
 * 6. la saisie se lit par `isManualEntry` de core, jamais par sa clé de `meta`.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, sep } from 'path';

const frontSrc = join(__dirname, '..');
const repoRoot = join(frontSrc, '..', '..');

interface SourceFile { path: string; text: string }

const isTest = (path: string) => /(\.test|\.spec)\.[jt]s$/.test(path) || path.split(sep).includes('__tests__');

function sourceFiles(root: string, dir = root): SourceFile[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules') return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(root, path);
    if (!/\.(ts|vue|js)$/.test(name) || isTest(path)) return [];
    return [{ path: relative(root, path).split(sep).join('/'), text: readFileSync(path, 'utf8') }];
  });
}

const front = sourceFiles(frontSrc);
const matching = (files: SourceFile[], patterns: RegExp[]) =>
  files.filter((file) => patterns.some((pattern) => pattern.test(file.text))).map((file) => file.path);

/** Accès direct aux clés de `meta`. */
const META_ACCESS = [
  /CHRONICLE_(TYPE|INTERFACE)_META_KEY/,
  // meta.chronicleType, meta?.interface, (meta as X)?.interface
  /\bmeta\b[^;\n]*\.\s*(chronicleType|interface)\b/,
  // meta['interface']
  /\[\s*['"`](chronicleType|interface)['"`]\s*\]/,
  // meta: { interface: … }, meta = { … }
  /\bmeta\s*[:=]\s*\{[^}]*\b(chronicleType|interface)['"]?\s*:/,
  // const { interface: x } = observation.meta
  /\{[^{}\n]*\b(chronicleType|interface)\b[^{}\n]*\}\s*=\s*[^;\n]*\bmeta\b/,
  /\b(chronicleType|interface)['"]?\s*:\s*['"`](direct|chronometer|video|manual|parcours|atelier|full)['"`]/,
];

/** La clé de saisie de `meta`, sous toute forme (accès, crochets, déstructuration). */
const ENTRY_MODE = [/\bentryMode\b/];

const ID = "['\"`](direct|chronometer|video|manual|parcours|atelier|full)['\"`]";
/** Comparaison à un littéral, dans les deux sens ; l'autre membre est capturé. */
const COMPARISONS = [
  new RegExp(`([\\w$.?!()\\[\\]]+)\\s*[!=]==?\\s*${ID}`, 'g'),
  new RegExp(`${ID}\\s*[!=]==?\\s*([\\w$.?!]+)`, 'g'),
];
/**
 * Appartenance à une liste littérale : `['manual', 'parcours'].includes(type)`,
 * `new Set(['manual']).has(type)`.
 */
const MEMBERSHIP = new RegExp(
  `\\[[^\\[\\]]*${ID}[^\\[\\]]*\\][^;,]{0,40}?\\.\\s*(includes|indexOf|has)\\(`, 'g');
const SWITCH_CASE = new RegExp(`\\bcase\\s+${ID}\\s*:`);

/**
 * Mots communs avec d'autres notions. `mode` (base de temps) et `entryMode`
 * (saisie) sont des faits de la chronique, pas son type ; `component` et
 * `purpose` désignent la fenêtre et le fichier vidéo.
 */
const OTHER_NOTIONS = [
  { operand: /(^|[.(!])\w*[mM]ode(\.value)?$/, ids: ['chronometer', 'manual'] },
  { operand: /(^|\.)(component(Name)?|purpose)$/, ids: ['video'] },
];

/** Fichiers exclus de la recherche des comparaisons. */
const COMPARISON_EXCEPTIONS = [
  // Noms de fenêtres détachables (`value === 'video' || value === 'buttons'`).
  'composables/use-popout/index.ts',
];

function comparisons(text: string): string[] {
  const found = COMPARISONS.flatMap((pattern, index) => [...text.matchAll(pattern)].map((match) => ({
    match: match[0],
    operand: index === 0 ? match[1] : match[2],
    id: index === 0 ? match[2] : match[1],
  })));
  const compared = found
    .filter(({ operand, id }) => !OTHER_NOTIONS.some((notion) => notion.operand.test(operand) && notion.ids.includes(id)))
    .map(({ match }) => match);
  return [...compared, ...(text.match(MEMBERSHIP) ?? []), ...(text.match(SWITCH_CASE) ?? []).slice(0, 1)];
}

/** Toute mention du type ou de l'interface. */
const MENTIONS = [
  ...META_ACCESS,
  /use-chronicle-(interface|type)/,
  /\bchronicle-types?\b/,
  /[cC]hronicleType/,
  /CHRONICLE_(TYPE|INTERFACE)/,
  /[cC]hronicleInterface/,
  /\bchronicle-identity\b/,
];

/**
 * Seule brique liée au type que l'Atelier peut afficher : elle lit elle-même la
 * chronique ouverte et ne reçoit ni ne rend rien, l'écran ignore donc toujours
 * le type. Nommée ici plutôt qu'acceptée grâce à son nom de dossier : tout
 * autre fichier de `chronicle-identity/` est refusé.
 */
const ATELIER_TYPE_BRICK = 'src/components/chronicle-identity/OpenChronicleChip.vue';
const withoutTypeBrick = (text: string) => text.split(`'${ATELIER_TYPE_BRICK}'`).join("''");

/** Seuls fichiers qui peuvent importer `use-chronicle-interface`. */
const INTERFACE_READERS = [
  /^composables\/use-chronicle-interface\//,
  /^composables\/use-chronicle-navigation\/index\.ts$/,
  /^composables\/use-chronicle-actions\/index\.ts$/,
  /^platform\/observation-session\.ts$/,
  /^router\/user\/index\.ts$/,
  // Boutons de bascule (l'entrée « Atelier » du menu est dans use-chronicle-navigation).
  /^components\/chronicle-interface\/[^/]+\.vue$/,
];

/** Écriture d'un fait (base de temps, vidéo, saisie) dans une chronique existante. */
const FACT_WRITE = /\b(updateObservation|observationService\.update)\([^;]*?\b(mode|videoPath|entryMode)\b\s*[:,}]/;
const FACT_WRITERS = [
  // La seule porte.
  'chronicle-types/use-chronicle-type.ts',
  // Remplace le fichier d'une chronique qui a déjà une vidéo.
  'pages/userspace/observation/_components/VideoPlayer.vue',
  // Copie du fichier vidéo d'une chronique dupliquée.
  'services/observations/export.service.ts',
];

describe('garde des types de chronique', () => {
  it('trouve les fichiers à vérifier', () => {
    expect(front.map((file) => file.path)).toEqual(expect.arrayContaining([
      'chronicle-types/presentation.ts', 'composables/use-chronicle-navigation/index.ts',
    ]));
  });

  it('front/src ne lit ni n’écrit les clés de meta : seul core les connaît', () => {
    expect(matching(front, META_ACCESS)).toEqual([]);
  });

  it('front/src ne nomme jamais entryMode : isManualEntry de core lit la saisie', () => {
    expect(matching(front, ENTRY_MODE)).toEqual([]);
  });

  it('aucune comparaison à un identifiant de type ou d’interface', () => {
    const found = front
      .filter((file) => !file.path.startsWith('chronicle-types/') && !COMPARISON_EXCEPTIONS.includes(file.path))
      .flatMap((file) => comparisons(file.text).map((match) => `${file.path}: ${match}`));
    expect(found).toEqual([]);
  });

  it('une seule porte : seul convertTo écrit les faits dont dépend le type', () => {
    expect(matching(front, [FACT_WRITE]).sort()).toEqual([...FACT_WRITERS].sort());
    expect(FACT_WRITE.test("updateObservation(id, {\n  mode: 'x' })")).toBe(true);
    expect(FACT_WRITE.test('updateObservation(id, { name: value })')).toBe(false);
  });

  it('le dialogue de conversion est branché à un seul endroit', () => {
    expect(matching(front, [/registerChronicleTypeChangeHandler\((?!next)/])).toEqual(['chronicle-types/use-type-change-dialog.ts']);
    expect(matching(front, [/^\s*useChronicleTypeChangeDialog\(\);/m])).toEqual(['pages/userspace/Index.vue']);
  });

  it('chaque exception sert encore (sinon la retirer)', () => {
    const useless = COMPARISON_EXCEPTIONS.filter((path) =>
      !front.some((file) => file.path === path && comparisons(file.text).length > 0));
    expect(useless).toEqual([]);
  });

  it('l’interface n’est lue que par la navigation', () => {
    const readers = matching(front, [/use-chronicle-interface/, /resolveChronicleInterface|chronicleInterfaceMetaPatch/]);
    expect(readers.filter((path) => !INTERFACE_READERS.some((rule) => rule.test(path)))).toEqual([]);
  });

  it.each([
    ['moteur du graphe', join(repoRoot, 'packages', 'graph', 'src')],
    ['statistiques', join(repoRoot, 'packages', 'core', 'src', 'statistics')],
  ])('%s : aucune mention du type ni de l’interface', (_label, dir) => {
    const files = sourceFiles(dir);
    expect(files.length).toBeGreaterThan(0);
    expect(matching(files, MENTIONS)).toEqual([]);
  });

  it('écran Atelier : aucune mention du type ni de l’interface, sauf la puce d’identité', () => {
    const files = sourceFiles(join(frontSrc, 'pages', 'userspace', 'atelier'));
    // L'exception sert encore (sinon la retirer).
    expect(files.some((file) => withoutTypeBrick(file.text) !== file.text)).toBe(true);
    expect(matching(files.map((file) => ({ ...file, text: withoutTypeBrick(file.text) })), MENTIONS)).toEqual([]);
  });
});

describe('les motifs détectent une infraction', () => {
  const detects = (patterns: RegExp[], text: string) => patterns.some((pattern) => pattern.test(text));

  it.each([
    'const x = observation.meta?.interface;',
    'if (current.meta.chronicleType) {}',
    '(current.meta as Record<string, unknown>)?.interface',
    "meta['chronicleType']",
    "update(id, { meta: { interface: 'full' } })",
    'const { chronicleType } = observation.meta;',
    'const patch = { [CHRONICLE_TYPE_META_KEY]: type };',
    "const patch = { chronicleType: 'parcours' };",
  ])('accès à meta : %s', (text) => expect(detects(META_ACCESS, text)).toBe(true));

  it.each([
    'interface Foo { bar: string }',
    "import { meta } from './interface';",
    "import type { IObservation } from '@services/observations/interface';",
    'const { type: chronicleType } = useChronicleType();',
  ])('accepté : %s', (text) => expect(detects(META_ACCESS, text)).toBe(false));

  it.each([
    "current.meta?.entryMode !== 'manual'",
    "meta['entryMode']",
    'const { entryMode } = observation.meta;',
  ])('lecture de la saisie : %s', (text) => expect(detects(ENTRY_MODE, text)).toBe(true));

  it.each([
    "if (type.value === 'parcours') {}",
    "type !== 'direct'",
    "state.creationEntry === 'manual'",
    "resolveChronicleType(observation) === 'chronometer'",
    "'parcours' === type",
    "v-if=\"chronicleInterface == 'atelier'\"",
    "current !== 'full'",
    "mode === 'parcours'",
    "switch (type) { case 'video': break; }",
    "['manual', 'parcours'].includes(type)",
    "[\n  'parcours',\n].includes(type.value)",
    "(['direct', 'video'] as string[]).includes(type)",
    "['atelier'].indexOf(current) >= 0",
    "new Set(['manual', 'parcours']).has(type)",
    'new Set<string>(["parcours"]).has(type)',
  ])('comparaison : %s', (text) => expect(comparisons(text)).toHaveLength(1));

  it.each([
    "observation.mode === 'chronometer'",
    "'chronometer' === currentMode.value",
    "if (currentMode.value === 'chronometer') {}",
    "current.meta?.entryMode !== 'manual'",
    "purpose === 'video'",
    "componentName === 'video'",
    "const target = 'parcours';",
    "['start', 'stop'].includes(reading.type)",
    "const ids = ['manual', 'parcours']; other.includes(x)",
    'interfaces.includes(interfaceId)',
  ])('accepté : %s', (text) => expect(comparisons(text)).toEqual([]));

  it('mentions', () => {
    expect(detects(MENTIONS, "import { useChronicleType } from 'src/chronicle-types/use-chronicle-type';")).toBe(true);
    expect(detects(MENTIONS, "import { useChronicleInterface } from 'src/composables/use-chronicle-interface';")).toBe(true);
    const chip = `import OpenChronicleChip from '${ATELIER_TYPE_BRICK}';`;
    expect(detects(MENTIONS, chip)).toBe(true);
    expect(detects(MENTIONS, withoutTypeBrick(chip))).toBe(false);
    expect(detects(MENTIONS, withoutTypeBrick("import X from 'src/components/chronicle-identity/Autre.vue';"))).toBe(true);
    // Le bouton de bascule reste une brique que l'Atelier peut afficher.
    expect(detects(MENTIONS, "import X from 'src/components/chronicle-interface/FullInterfaceButton.vue';")).toBe(false);
  });
});
