/** Fichier préparé par l'assistant IA : jamais affiché, seulement enregistré. */
export interface McpFile {
  name: string;
  blob: Blob;
}

const EXTENSIONS: Record<string, string> = {
  'application/json': 'json',
  'image/png': 'png',
  'image/svg+xml': 'svg',
  'text/csv': 'csv',
};

const decode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
};

/** Nom sans chemin, caractère de contrôle ni inversion du sens de lecture. */
const clean = (name: string) => name
  .replace(/[\p{Cc}\p{Cf}]/gu, '')
  .replace(/[\\/:*?"<>|]/g, '_')
  .replace(/^[.\s]+/, '')
  .trim()
  .slice(-150);

/** Nom donné par `Content-Disposition`, sinon un nom neutre selon le type. */
export function fileNameFrom(disposition: unknown, mimeType = ''): string {
  const header = typeof disposition === 'string' ? disposition : '';
  const encoded = /filename\*\s*=\s*UTF-8''([^;\s]+)/i.exec(header)?.[1];
  const [, quoted, plain] = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]+))/i.exec(header) ?? [];
  const extension = EXTENSIONS[mimeType.split(';')[0].trim()];
  return clean(decode(encoded ?? ''))
    || clean((quoted ?? plain ?? '').replace(/\\(.)/g, '$1'))
    || `actograph${extension ? `.${extension}` : ''}`;
}

/** Un type neutre : le navigateur ne peut que l'enregistrer, même un SVG. */
export function saveMcpFile({ name, blob }: McpFile): void {
  const url = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
