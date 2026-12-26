import { saveAs } from 'file-saver';
import { serviceT } from 'src/i18n/service-translate';
import type { DesktopApi } from '../desktop-api';
import { getWebSessionId } from '../web-session';
import { WebFileRegistry } from './file-registry';

const DATA_TYPES: Record<string, string> = {
  jproject: 'application/json',
  jchronic: 'application/json',
  csv: 'text/csv;charset=utf-8',
  txt: 'text/plain;charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
};

const lastSegment = (path: string) => path.split(/[/\\]/).pop() || '';
const extensionOf = (name: string) => name.match(/\.([^.]*)$/)?.[1].toLowerCase() || '';
const readError = () => ({ success: false, error: serviceT('services.fileReadFailed') });

let disposeBridge: (() => void) | undefined;

function encodeBinary(bytes: Uint8Array): string {
  // Use multiples of three so base64 padding only occurs at the end of the file.
  const chunkSize = 3 * 8192;
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))));
  }
  return chunks.join('');
}

function decodeBinary(data: string): ArrayBuffer {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

export function installWebBridge(): void {
  disposeBridge?.();
  const registry = new WebFileRegistry(getWebSessionId);
  const openPickers = new Set<() => void>();
  const clearFiles = () => {
    openPickers.forEach((closePicker) => closePicker());
    registry.clear();
  };
  window.addEventListener('actograph:logout', clearFiles);
  disposeBridge = () => {
    clearFiles();
    window.removeEventListener('actograph:logout', clearFiles);
  };

  const api: DesktopApi = {
    send: () => undefined,
    invoke: async (channel) => {
      throw new Error(`Unsupported in web: ${channel}`);
    },
    on: () => () => undefined,
    openExternal(url) {
      let target: URL;
      try {
        target = new URL(url);
      } catch {
        return;
      }
      if (target.protocol === 'https:' || target.protocol === 'http:') {
        window.open(target.href, '_blank', 'noopener');
      }
    },
    showOpenDialog({ filters, purpose }) {
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.hidden = true;
      const extensions = filters?.flatMap((filter) => filter.extensions)
        .filter((extension) => extension !== '*').map((extension) => extension.toLowerCase()) ?? [];
      picker.accept = extensions.map((extension) => `.${extension}`).join(',');
      const sessionId = getWebSessionId();
      return new Promise((resolve, reject) => {
        const cleanup = () => {
          picker.removeEventListener('cancel', cancel);
          picker.removeEventListener('change', select);
          picker.remove();
          openPickers.delete(cancel);
        };
        const cancel = () => {
          cleanup();
          resolve({ canceled: true });
        };
        const select = () => {
          const file = picker.files?.[0];
          if (!file || sessionId !== getWebSessionId()) return cancel();
          cleanup();
          const video = purpose === 'video';
          if (!video && (file.type.startsWith('video/')
            || (extensions.length > 0 && !extensions.includes(extensionOf(file.name))))) {
            reject(new Error(serviceT('services.fileReadFailed')));
            return;
          }
          resolve({ canceled: false, filePaths: [registry.register(file, video)] });
        };
        openPickers.add(cancel);
        picker.addEventListener('cancel', cancel);
        picker.addEventListener('change', select);
        document.body.append(picker);
        try {
          picker.click();
        } catch (error) {
          cleanup();
          reject(error);
        }
      });
    },
    async showSaveDialog({ defaultPath, filters }) {
      const fileName = lastSegment(defaultPath ?? '') || 'download';
      const extension = filters?.[0]?.extensions.find((value) => value !== '*');
      const filePath = extension && !extensionOf(fileName) ? `${fileName}.${extension}` : fileName;
      return { canceled: false, filePath };
    },
    async readFile(path) {
      const file = registry.getDataFile(path);
      if (!file) return readError();
      try {
        const data = await file.text();
        // Chronicle imports upload the selected content. Validate the text before
        // exposing it to the caller, including a video renamed with that extension.
        if (extensionOf(file.name) === 'jchronic') JSON.parse(data);
        if (data.includes('\0') || file !== registry.getDataFile(path)) return readError();
        return { success: true, data };
      } catch {
        return readError();
      }
    },
    async readFileBinary(path) {
      const file = registry.getDataFile(path);
      if (!file) return readError();
      try {
        // A renamed recording must never be sent as a project. The server
        // still checks the entire archive and decodes the original bytes.
        if (extensionOf(file.name) === 'jproject') {
          const content = JSON.parse(await file.text());
          if (content?.format !== 'actograph-project') return readError();
        }
        if (extensionOf(file.name) === 'chronic') {
          // ActoGraph 1 starts with the version as a big-endian Qt DataStream double.
          const header = await file.slice(0, 8).arrayBuffer();
          if (header.byteLength !== 8 || ![1, 2, 3].includes(new DataView(header).getFloat64(0))) return readError();
        }
        if (file !== registry.getDataFile(path)) return readError();
        const buffer = await file.arrayBuffer();
        if (file !== registry.getDataFile(path)) return readError();
        return { success: true, data: encodeBinary(new Uint8Array(buffer)) };
      } catch {
        return readError();
      }
    },
    async writeFile(path, data, options) {
      const fileName = lastSegment(path);
      try {
        if (!fileName) throw new Error('Empty file name');
        const content = options?.encoding === 'base64' ? decodeBinary(data) : data;
        const type = DATA_TYPES[extensionOf(fileName)] ?? 'application/octet-stream';
        saveAs(new Blob([content], { type }), fileName);
        return { success: true };
      } catch {
        return { success: false, error: serviceT('services.fileWriteFailed') };
      }
    },
    async getFileStats(path) {
      const file = await registry.stat(path);
      return file
        ? { success: true, exists: true, isFile: true, size: file.size }
        : { success: true, exists: false };
    },
    setMediaScope: (observationId, path) => registry.setMediaScope(observationId, path),
    resolveMediaUrl: (path) => registry.resolveMediaUrl(path),
    releaseMediaUrl: (path) => registry.releaseMediaUrl(path),
    discardMediaFile: (path) => registry.discardMediaFile(path),
  };
  window.api = api;
}
