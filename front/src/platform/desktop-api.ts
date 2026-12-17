export interface DesktopApi {
  send: (channel: string, data: any) => void;
  invoke: (channel: string, data?: unknown) => Promise<unknown>;
  on: (channel: string, func: any) => () => void;
  getBackendConnection?: () => Promise<{ port: number; token: string }>;
  openExternal: (url: string) => void;
  showItemInFolder?: (filePath: string) => Promise<{ success: boolean; error?: string }>;
  showSaveDialog: (options: {
    defaultPath?: string;
    exportContext?: 'chronicle' | 'graph';
    filters?: { name: string; extensions: string[] }[];
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  writeFile: (
    filePath: string,
    data: string,
    options?: { encoding?: 'utf8' | 'base64' }
  ) => Promise<{ success: boolean; error?: string }>;
  showOpenDialog: (options: {
    purpose?: 'video';
    defaultPath?: string;
    filters?: { name: string; extensions: string[] }[];
  }) => Promise<{ canceled: boolean; filePaths?: string[] }>;
  readFile: (filePath: string) => Promise<{
    success: boolean;
    data?: string;
    error?: string;
  }>;
  readFileBinary: (filePath: string) => Promise<{
    success: boolean;
    data?: string; // base64 encoded
    error?: string;
  }>;
  copyFile?: (
    sourcePath: string,
    targetPath: string,
    options?: { overwrite?: boolean }
  ) => Promise<{
    success: boolean;
    targetPath?: string;
    error?: string;
  }>;
  getFileStats?: (filePath: string) => Promise<{
    success: boolean;
    size?: number;
    isFile?: boolean;
    exists?: boolean;
    error?: string;
  }>;
  getActographFolder?: () => Promise<string>;
  getServerStatus?: () => Promise<{
    status: string;
    message: string;
    progress?: number;
    serverPort?: number;
  } | null>;
  getAutosaveFolder?: () => Promise<string>;
  listAutosaveFiles?: () => Promise<{
    success: boolean;
    files?: Array<{
      name: string;
      path: string;
      size: number;
      modified: string;
    }>;
    error?: string;
  }>;
  deleteAutosaveFile?: (filePath: string) => Promise<{
    success: boolean;
    error?: string;
  }>;
  cleanupOldAutosave?: (maxAgeDays?: number) => Promise<{
    success: boolean;
    deleted: number;
    error?: string;
  }>;
  logRendererError?: (payload: {
    report: string;
    message: string;
    stack: string;
    type: string;
  }) => Promise<void>;
  setMediaScope?: (observationId: number | null, path?: string | null) => void;
  resolveMediaUrl?: (path: string) => string | null;
  releaseMediaUrl?: (path: string) => void;
  discardMediaFile?: (path: string) => void;
}

declare global {
  interface Window {
    api?: DesktopApi;
  }
}
