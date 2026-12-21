import { v4 as uuid } from 'uuid';

interface RegisteredFile {
  file: File;
  video: boolean;
  observationId?: number;
  url?: string;
}

interface MediaScope {
  observationId: number;
  path: string;
}

interface FileRequest extends MediaScope {
  type: 'file:request';
  requestId: string;
}

interface FileResponse extends MediaScope {
  type: 'file:response';
  requestId: string;
  file: File;
}

const TRANSFER_TIMEOUT_MS = 800;
const isWebFilePath = (path: string) => path.startsWith('webfile://');

export class WebFileRegistry {
  private files = new Map<string, RegisteredFile>();
  private sessionId: string | null = null;
  private scope: MediaScope | null = null;
  private channel: BroadcastChannel | null = null;
  private pending: {
    requestId: string;
    promise: Promise<File | undefined>;
    finish: (file?: File) => void;
  } | null = null;

  constructor(private readonly getSessionId: () => string | null) {}

  private syncSession() {
    const sessionId = this.getSessionId();
    if (this.sessionId === sessionId) return;
    this.clear();
    this.sessionId = sessionId;
  }

  register(file: File, video: boolean): string {
    this.syncSession();
    const fileName = file.name.replace(/[/\\]/g, '_');
    const path = `webfile://${uuid()}/${fileName}`;
    this.files.set(path, { file, video });
    return path;
  }

  getDataFile(path: string): File | undefined {
    this.syncSession();
    const entry = this.files.get(path);
    return entry && !entry.video ? entry.file : undefined;
  }

  setMediaScope(observationId: number | null, path?: string | null) {
    this.syncSession();
    const next = observationId && path && isWebFilePath(path)
      ? { observationId, path }
      : null;
    const previous = this.scope;
    if (previous?.observationId === next?.observationId && previous?.path === next?.path) return;

    this.closeChannel();
    if (previous) {
      this.releaseMediaUrl(previous.path);
      if (observationId === previous.observationId) this.files.delete(previous.path);
    }
    this.scope = next;
    if (!next) return;

    const entry = this.files.get(next.path);
    if (entry?.video && entry.observationId === undefined) {
      entry.observationId = next.observationId;
    }
    if (!this.sessionId || typeof BroadcastChannel === 'undefined') return;
    try {
      this.channel = new BroadcastChannel(`actograph-web-files:${this.sessionId}:${next.observationId}`);
      this.channel.onmessage = ({ data }: MessageEvent<FileRequest | FileResponse>) => {
        this.receive(data);
      };
    } catch {
      // Browsers without file cloning still support a new local selection.
      this.closeChannel();
    }
  }

  private getMediaEntry(path: string): RegisteredFile | undefined {
    const entry = this.files.get(path);
    if (entry?.video && this.scope?.path === path && entry.observationId === this.scope.observationId) {
      return entry;
    }
  }

  async stat(path: string): Promise<File | undefined> {
    this.syncSession();
    const local = this.files.get(path);
    if (local) return local.video ? this.getMediaEntry(path)?.file : local.file;
    if (!this.channel || this.scope?.path !== path) return;
    if (this.pending) return this.pending.promise;

    const requestId = uuid();
    const channel = this.channel;
    const request: FileRequest = { type: 'file:request', requestId, ...this.scope };
    let finish!: (file?: File) => void;
    const promise = new Promise<File | undefined>((resolve) => {
      const timeout = window.setTimeout(() => finish(), TRANSFER_TIMEOUT_MS);
      finish = (file) => {
        window.clearTimeout(timeout);
        this.pending = null;
        resolve(file);
      };
    });
    this.pending = { requestId, promise, finish };
    try {
      channel.postMessage(request);
    } catch {
      finish();
    }
    return promise;
  }

  private receive(message: FileRequest | FileResponse) {
    this.syncSession();
    const scope = this.scope;
    if (!scope || !message || message.path !== scope.path || message.observationId !== scope.observationId
      || typeof message.requestId !== 'string') return;

    if (message.type === 'file:request') {
      const file = this.getMediaEntry(scope.path)?.file;
      if (!file) return;
      const response: FileResponse = { ...message, type: 'file:response', file };
      try {
        this.channel?.postMessage(response);
      } catch {
        // The requesting tab will offer to select the file locally.
      }
    } else if (message.type === 'file:response' && this.pending?.requestId === message.requestId && message.file instanceof File) {
      this.files.set(scope.path, { file: message.file, video: true, observationId: scope.observationId });
      this.pending.finish(message.file);
    }
  }

  resolveMediaUrl(path: string): string | null {
    this.syncSession();
    const entry = this.getMediaEntry(path);
    if (!entry) return null;
    entry.url ??= URL.createObjectURL(entry.file);
    return entry.url;
  }

  releaseMediaUrl(path: string) {
    const entry = this.files.get(path);
    if (entry?.url) {
      URL.revokeObjectURL(entry.url);
      entry.url = undefined;
    }
  }

  discardMediaFile(path: string) {
    const entry = this.files.get(path);
    if (entry?.video && entry.observationId === undefined) this.files.delete(path);
  }

  private closeChannel() {
    this.pending?.finish();
    if (this.channel) {
      this.channel.onmessage = null;
      this.channel.close();
      this.channel = null;
    }
  }

  clear() {
    this.closeChannel();
    this.files.forEach((_, path) => this.releaseMediaUrl(path));
    this.files.clear();
    this.scope = null;
  }
}
