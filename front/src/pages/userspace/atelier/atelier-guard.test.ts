/**
 * Règle 3 de l'Atelier : l'écran ne contient ni calcul ni format, il
 * n'appelle que des briques partagées. Les fichiers de
 * `front/src/pages/userspace/atelier/` n'importent que depuis les modules
 * de la liste ci-dessous (et leurs propres sous-composants) et ne lisent pas
 * la préférence d'écran. Voir docs/plans/20261223-atelier-parcours-Sylvain-Meylan.md.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, sep } from 'path';

const atelierDir = __dirname;

/** Modules partagés que l'Atelier peut importer. */
const SHARED = [
  /^vue$/,
  /^vue-i18n$/,
  /^vue-router$/,
  /^quasar$/,
  /^@lib-improba\/components$/,
  /^@actograph\/(core|graph)$/,
  // Composables partagés, sauf la préférence d'écran (règle 2).
  /^src\/composables\/(?!use-chronicle-interface)[\w-]+(\/[\w-]+)?$/,
  /^src\/components\/[\w-]+\/[\w-]+(\.vue)?$/,
  // Briques qui lisent seules la chronique ouverte : la page les affiche sans
  // rien leur passer ni rien en savoir (bouton « Interface complète » et
  // bandeau de la chronique).
  /^src\/components\/chronicle-interface\/FullInterfaceButton\.vue$/,
  /^src\/components\/chronicle-identity\/ChronicleHeader\.vue$/,
  /^src\/utils\/[\w-]+$/,
  // Cœur du graphe et ses réglages, partagés avec la page Graphe.
  /^src\/pages\/userspace\/analyse\/_components\/graph\/(GraphCore\.vue|use-graph-settings)$/,
  // Confirmation de suppression d'une catégorie, partagée avec la page Protocole.
  /^src\/pages\/userspace\/protocol\/_components\/RemoveCategoryModal\.vue$/,
  // Sous-composants de l'Atelier.
  /^\.\/_components\/[\w-]+\.vue$/,
  // Placement des lignes de la colonne (positions à l'écran seulement).
  /^\.\/place-lines$/,
  /^\.\/[\w-]+\.vue$/,
];

/** Types seulement (`import type`) : formes des données des services. */
const TYPES_ONLY = [/^@services\/observations\/[\w.-]+$/];

/** Lecture de la préférence d'écran (mêmes motifs que le test de la règle 2). */
const READS = [
  /use-chronicle-interface/,
  /\bmeta\??\.interface\b/,
  /\[\s*['"`]interface['"`]\s*\]/,
  /\binterface\s*:\s*['"`]parcours['"`]/,
  /normalizeChronicleInterface/,
  /CHRONICLE_INTERFACE_META_KEY/,
];

const isTest = (path: string) => /(\.test|\.spec)\.[jt]s$/.test(path);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|vue)$/.test(name) && !isTest(path) ? [path] : [];
  });
}

interface ImportLine {
  file: string;
  source: string;
  typeOnly: boolean;
}

function imports(text: string, file: string): ImportLine[] {
  const found: ImportLine[] = [];
  const pattern = /import\s+(type\s+)?(?:[\s\S]*?)\s+from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of text.matchAll(pattern)) {
    found.push({ file, source: match[2] ?? match[3] ?? match[4], typeOnly: !!match[1] });
  }
  return found;
}

const files = sourceFiles(atelierDir).map((path) => ({
  path: relative(atelierDir, path).split(sep).join('/'),
  text: readFileSync(path, 'utf8'),
}));

const offending = (lines: ImportLine[]) => lines
  .filter((line) => !SHARED.some((rule) => rule.test(line.source)))
  .filter((line) => !(line.typeOnly && TYPES_ONLY.some((rule) => rule.test(line.source))))
  .map((line) => `${line.file}: ${line.source}${line.typeOnly ? ' (type)' : ''}`);

describe('règle 3 : l’Atelier n’appelle que des briques partagées', () => {
  it('trouve les fichiers de l’écran', () => {
    expect(files.map((file) => file.path)).toEqual(expect.arrayContaining([
      'Index.vue', '_components/AtelierRowsColumn.vue', '_components/AtelierDisplayBar.vue',
    ]));
  });

  it('n’importe que depuis des modules partagés', () => {
    expect(offending(files.flatMap((file) => imports(file.text, file.path)))).toEqual([]);
  });

  it('ne lit pas la préférence d’écran', () => {
    expect(files.filter((file) => READS.some((pattern) => pattern.test(file.text))).map((file) => file.path))
      .toEqual([]);
  });

  it('le test refuse bien un module propre à une autre page, une valeur et la préférence', () => {
    const sample = [
      "import Foo from 'src/pages/userspace/protocol/Index.vue';",
      "import { x } from 'src/composables/use-chronicle-interface';",
      "import { protocolService } from '@services/observations/protocol.service';",
      "import type { ProtocolItem } from '@services/observations/protocol.service';",
      "import Bar from './_components/Bar.vue';",
    ].join('\n');
    expect(offending(imports(sample, 'x.vue'))).toEqual([
      'x.vue: src/pages/userspace/protocol/Index.vue',
      'x.vue: src/composables/use-chronicle-interface',
      'x.vue: @services/observations/protocol.service',
    ]);
  });
});
