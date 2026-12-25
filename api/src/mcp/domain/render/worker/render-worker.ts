/**
 * Fil d'exécution d'un rendu : il dessine une chronique, répond, puis s'arrête.
 * Seul fichier de l'API à importer le moteur du graphe, opentype.js et resvg.
 * Ne jamais l'importer : `scripts/build-render.js` en fait un fichier à part,
 * que `worker-host.ts` lance.
 */
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import {
  configureHeadlessGraph,
  renderChronicleToSvg,
} from '@actograph/graph-headless';
import * as opentype from 'opentype.js';
import { RENDER_FILES, RenderJob, RenderReply, RenderResult } from './protocol';
import { addStudentWatermark } from './watermark';

// Le moteur écrit sur la console, partagée avec l'API. Ses messages peuvent
// citer des données, et la sortie standard peut porter un protocole.
for (const method of ['log', 'info', 'debug', 'warn', 'error'] as const) {
  console[method] = () => undefined;
}

const read = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, name)));

function loadFonts() {
  const regular = read(RENDER_FILES.regular);
  const bold = read(RENDER_FILES.bold);
  const italic = read(RENDER_FILES.italic);
  const fonts = {
    regular: opentype.parse(regular.buffer),
    bold: opentype.parse(bold.buffer),
    italic: opentype.parse(italic.buffer),
  };
  configureHeadlessGraph({ fonts });
  return { buffers: [regular, bold, italic], bold: fonts.bold };
}

function toPng(
  svg: string,
  size: { width: number; height: number },
  { maxPixels, maxPngBytes }: RenderJob,
  fontBuffers: Uint8Array[],
): RenderResult['png'] {
  const pixels = size.width * size.height;
  let zoom = Math.min(1, Math.sqrt(maxPixels / pixels));
  for (;;) {
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'zoom', value: zoom },
      font: {
        loadSystemFonts: false,
        fontBuffers,
        defaultFontFamily: 'Arimo',
        sansSerifFamily: 'Arimo',
      },
    });
    const image = resvg.render();
    const data = image.asPng();
    const { width, height } = image;
    image.free();
    resvg.free();
    if (data.length <= maxPngBytes) return { data, width, height };
    zoom *= Math.min(0.8, Math.sqrt(maxPngBytes / data.length));
  }
}

async function render(
  job: RenderJob,
  fonts: ReturnType<typeof loadFonts>,
): Promise<RenderResult> {
  const { chronicle, width, height, legend, timeRange } = job;
  const { protocolItems, ...observation } = chronicle;
  const drawn = await renderChronicleToSvg(
    { ...observation, protocol: { items: protocolItems } },
    {
      width,
      height,
      timeRange,
      content: legend ? 'combined' : 'graph',
      legendWidth: 'text',
    },
  );
  const { plot, ...result } = drawn;
  // Dans le dessin même, avant la conversion : SVG et PNG la portent.
  const svg = job.studentAccess
    ? addStudentWatermark(
        drawn.svg,
        // Axes introuvables : en travers de toute l'image.
        plot ?? { x: 0, y: 0, width: drawn.width, height: drawn.height },
        (text) => fonts.bold.getAdvanceWidth(text, 1),
      )
    : drawn.svg;
  return {
    ...result,
    svg,
    ...(job.png && { png: toPng(svg, drawn, job, fonts.buffers) }),
  };
}

async function main(job: RenderJob): Promise<RenderReply> {
  let stage: 'load' | 'render' = 'load';
  try {
    const fonts = loadFonts();
    if (job.png) await initWasm(read(RENDER_FILES.wasm));
    stage = 'render';
    return { ok: true, result: await render(job, fonts) };
  } catch (error) {
    const errorName = error instanceof Error ? error.name : typeof error;
    return { ok: false, stage, errorName };
  }
}

void main(workerData as RenderJob).then((reply) =>
  parentPort?.postMessage(reply),
);
