#!/usr/bin/env node
/**
 * Fabrique le dossier des fils d'exécution du serveur MCP (`mcp-render/`) : le
 * rendu du graphe, le calcul des grandes chroniques et la lecture d'un fichier
 * de projet, chacun complet en un
 * fichier, le module wasm et les polices. Le même dossier sert au
 * bureau (à côté de `api.bundle.js`), au serveur web et aux tests ; il n'a
 * besoin d'aucun `node_modules`. L'API n'en charge rien avant le premier besoin.
 *
 * Préalable : `yarn build` dans packages/core puis packages/graph.
 * Usage : node scripts/build-render.js [dossier]   (défaut : dist/mcp-render)
 */
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const api = path.resolve(__dirname, '..');
const packages = path.resolve(api, '../packages');

const core = path.join(packages, 'core/dist/index.js');

function assertBuilt(files) {
  for (const file of files) {
    if (!fs.existsSync(file)) {
      throw new Error(
        `Missing ${file}: run "yarn build" in packages/core, then in packages/graph`,
      );
    }
  }
}

const buildThread = (entry, outfile, alias = {}) =>
  esbuild.build({
    absWorkingDir: api,
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    // Le paquet vient d'être construit : jamais la copie, parfois ancienne, que
    // Yarn garde dans packages/graph/node_modules.
    alias: { '@actograph/core': core, ...alias },
    // Analysé à chaque usage : un fil neuf par travail.
    minify: true,
    legalComments: 'inline',
    metafile: true,
    logLevel: 'warning',
  });

/** Fil des calculs (`get_statistics`, exports). Ne demande que packages/core. */
async function buildReadWorker(outdir) {
  assertBuilt([core]);
  fs.mkdirSync(outdir, { recursive: true });
  return buildThread(
    'src/mcp/domain/read/worker/read-worker.ts',
    path.join(outdir, 'read-worker.js'),
  );
}

/** Fil de lecture d'un fichier de projet (import web). Ne demande que packages/core. */
function buildProjectFileWorker(outdir) {
  assertBuilt([core]);
  return buildThread(
    'src/core/projects/upload/project-file-worker.ts',
    path.join(outdir, 'project-file-worker.js'),
  );
}

/** Texte de la licence de chaque paquet tiers entré dans un fichier produit. */
function licenseTexts(metafiles) {
  const folders = new Set(
    metafiles.flatMap(({ inputs }) =>
      Object.keys(inputs).flatMap((input) => {
        const [folder] =
          /^.*node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(input) ?? [];
        return folder ? [path.resolve(api, folder)] : [];
      }),
    ),
  );
  const texts = new Map();
  for (const folder of [...folders].sort()) {
    const { name, version, license } = JSON.parse(
      fs.readFileSync(path.join(folder, 'package.json'), 'utf8'),
    );
    if (name.startsWith('@actograph/')) continue;
    const file = fs
      .readdirSync(folder)
      .find((entry) => /^licen[cs]e/i.test(entry));
    // Quelques paquets n'ont pas de fichier de licence : son nom suffit alors.
    const text = file
      ? fs.readFileSync(path.join(folder, file), 'utf8').trim()
      : `License: ${license}`;
    texts.set(`${name} ${version}`, text);
  }
  for (const required of ['pixi.js', 'opentype.js']) {
    const key = [...texts.keys()].find((name) =>
      name.startsWith(`${required} `),
    );
    if (!key || !/permission is hereby granted/i.test(texts.get(key))) {
      throw new Error(`Missing license text of ${required}`);
    }
  }
  return [...texts]
    .map(([name, text]) => `${'-'.repeat(72)}\n${name}\n\n${text}\n`)
    .join('\n');
}

async function buildRender(outdir = path.join(api, 'dist/mcp-render')) {
  const graph = path.join(packages, 'graph/dist-cjs/headless/index.js');
  assertBuilt([graph, core]);
  fs.rmSync(outdir, { recursive: true, force: true });
  fs.mkdirSync(outdir, { recursive: true });
  const readWorker = await buildReadWorker(outdir);
  const projectWorker = await buildProjectFileWorker(outdir);
  const result = await buildThread(
    'src/mcp/domain/render/worker/render-worker.ts',
    path.join(outdir, 'render-worker.js'),
    { '@actograph/graph-headless': graph },
  );

  const resvg = path.dirname(require.resolve('@resvg/resvg-wasm'));
  const { version } = JSON.parse(
    fs.readFileSync(path.join(resvg, 'package.json'), 'utf8'),
  );
  const fonts = path.join(packages, 'graph/assets/fonts');
  const copies = [
    [path.join(resvg, 'index_bg.wasm'), 'resvg.wasm'],
    ...fs.readdirSync(fonts).map((name) => [path.join(fonts, name), name]),
  ];
  for (const [from, name] of copies) {
    fs.copyFileSync(from, path.join(outdir, name));
  }
  fs.writeFileSync(
    path.join(outdir, 'NOTICE.txt'),
    `resvg.wasm: @resvg/resvg-wasm ${version}, unmodified, Mozilla Public License 2.0 (https://mozilla.org/MPL/2.0/). Source: https://github.com/thx/resvg-js
Arimo_*.ttf: SIL Open Font License 1.1, see OFL.txt.
render-worker.js, read-worker.js and project-file-worker.js include the packages below.

${licenseTexts([
      result.metafile,
      readWorker.metafile,
      projectWorker.metafile,
    ])}`,
  );
  return { outdir, metafile: result.metafile };
}

module.exports = { buildRender, buildReadWorker };

if (require.main === module) {
  const outdir = process.argv[2] && path.resolve(process.argv[2]);
  buildRender(outdir).then(
    (built) => console.log(`Graph rendering built in ${built.outdir}`),
    (error) => {
      console.error(error);
      process.exit(1);
    },
  );
}
