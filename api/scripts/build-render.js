#!/usr/bin/env node
/**
 * Fabrique le dossier de rendu du graphe (`mcp-render/`) : un fil d'exécution
 * complet en un fichier, le module wasm et les polices. Le même dossier sert au
 * bureau (à côté de `api.bundle.js`), au serveur web et aux tests ; il n'a
 * besoin d'aucun `node_modules`. L'API ne le charge qu'au premier rendu.
 *
 * Préalable : `yarn build` dans packages/core puis packages/graph.
 * Usage : node scripts/build-render.js [dossier]   (défaut : dist/mcp-render)
 */
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const api = path.resolve(__dirname, '..');
const packages = path.resolve(api, '../packages');

async function buildRender(outdir = path.join(api, 'dist/mcp-render')) {
  const graph = path.join(packages, 'graph/dist-cjs/headless/index.js');
  const core = path.join(packages, 'core/dist/index.js');
  for (const file of [graph, core]) {
    if (!fs.existsSync(file)) {
      throw new Error(
        `Missing ${file}: run "yarn build" in packages/core, then in packages/graph`,
      );
    }
  }
  fs.rmSync(outdir, { recursive: true, force: true });
  fs.mkdirSync(outdir, { recursive: true });
  const result = await esbuild.build({
    absWorkingDir: api,
    entryPoints: ['src/mcp/domain/render/worker/render-worker.ts'],
    outfile: path.join(outdir, 'render-worker.js'),
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    // Le paquet vient d'être construit : jamais la copie, parfois ancienne, que
    // Yarn garde dans packages/graph/node_modules.
    alias: { '@actograph/core': core },
    // Analysé à chaque rendu : un fil neuf par image.
    minify: true,
    legalComments: 'inline',
    metafile: true,
    logLevel: 'warning',
  });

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
render-worker.js includes pixi.js (MIT) and opentype.js (MIT).
`,
  );
  return { outdir, metafile: result.metafile };
}

module.exports = { buildRender };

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
