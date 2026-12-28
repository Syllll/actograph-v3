import { graphExportFile } from 'src/utils/graph-export-file';
import { saveFile } from '@services/projects/save';
export interface LegendCategory {
  key: string;
  name: string;
  kind: string;
  codes: { key: string; name: string; colors: string[] }[];
}
export async function exportGraph(
  name: string,
  element: SVGSVGElement,
  format: 'svg' | 'png',
  categories: LegendCategory[],
  watermark: string
) {
  const svg = element.cloneNode(true) as SVGSVGElement;
  const width = element.width.baseVal.value,
    height = element.height.baseVal.value;
  if (watermark) {
    const mark = document.createElementNS(svg.namespaceURI, 'text');
    mark.setAttribute('transform', 'translate(' + width / 2 + ' ' + height / 2 + ') rotate(-24)');
    mark.setAttribute('text-anchor', 'middle');
    mark.setAttribute('font-size', String(Math.min(72, width / 14)));
    mark.setAttribute('opacity', '0.14');
    mark.textContent = watermark;
    svg.appendChild(mark);
  }
  // Keep the key with the chart when it leaves the application.
  const legend = document.createElementNS(svg.namespaceURI, 'g');
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = '12px Arial';
  let y = height;
  const text = (value: string, x: number, bold = false) => {
    const node = document.createElementNS(svg.namespaceURI, 'text');
    node.setAttribute('x', String(x));
    node.setAttribute('y', String(y));
    if (bold) node.setAttribute('font-weight', 'bold');
    if (context.measureText(value).width > width - x - 12) {
      node.setAttribute('textLength', String(width - x - 12));
      node.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
    node.textContent = value;
    legend.appendChild(node);
  };
  for (const cat of categories) {
    y += 22;
    text(cat.name, 12, true);
    let x = 12;
    y += 19;
    for (const code of cat.codes) {
      const swatches = code.colors.length ? code.colors : ['#555'];
      const size = context.measureText(code.name).width + 23 + 13 * swatches.length;
      if (x > 12 && x + size > width) {
        y += 18;
        x = 12;
      }
      swatches.forEach((color, i) => {
        const swatch = document.createElementNS(svg.namespaceURI, 'rect');
        swatch.setAttribute('x', String(x + 13 * i));
        swatch.setAttribute('y', String(y - 10));
        swatch.setAttribute('width', '11');
        swatch.setAttribute('height', '11');
        swatch.setAttribute('fill', color);
        legend.appendChild(swatch);
      });
      text(code.name, x + 3 + 13 * swatches.length);
      x += size;
    }
  }
  svg.appendChild(legend);
  const fullHeight = y + 14;
  svg.setAttribute('height', String(fullHeight));
  // Comments of the page can make the file unreadable.
  let data = new XMLSerializer().serializeToString(svg).replace(/<!--[\s\S]*?-->/g, '');
  if (format === 'png') {
    const image = new Image();
    const url = URL.createObjectURL(new Blob([data], { type: 'image/svg+xml' }));
    try {
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      const scale = Math.min(2, 30000 / fullHeight, Math.sqrt(64000000 / (width * fullHeight)));
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(fullHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error();
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      data = canvas.toDataURL();
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const file = graphExportFile(format, data);
  await saveFile(name, file.extension, file.data, file.encoding === 'base64');
}
