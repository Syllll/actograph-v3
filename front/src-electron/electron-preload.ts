import { contextBridge, ipcRenderer } from 'electron';

const validChannels = [
  'exit',
  'maximize',
  'minimize',
  'ready-to-check-updates',
  'update-available',
  'download-update',
  'install-update',
  'update-download-progress',
  'update-state',
  'get-update-state',
  'get-changelog-feed',
  'open-external',
  'show-item-in-folder',
  'show-save-dialog',
  'write-file',
  'show-open-dialog',
  'read-file',
  'read-file-binary',
  'copy-file',
  'get-file-stats',
  'get-actograph-folder',
  'get-autosave-folder',
  'list-autosave-files',
  'delete-autosave-file',
  'cleanup-old-autosave',
  'server-status', // For showing server startup status
  'app-resume', // System resume from sleep
  'ensure-backend', // Restart API subprocess if needed
  'get-server-status',
  'get-backend-connection',
  'get-mcp-launch',
  'cloud-request',
  'open-logs',
  'log-renderer-error',
  'recording-state', // Une séance est ouverte ou non
  'confirm-recording-close',
  'recording-close-reply',
];

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('api', {
  send: (channel: string, data: any) => {
    // whitelist channels
    if (validChannels.includes(channel)) {
      ipcRenderer.send(channel, data);
    } else {
      throw new Error(`Invalid send channel: ${channel}`);
    }
  },
  invoke: (channel: string, data: unknown): Promise<unknown> => {
    // whitelist channels
    // console.log('validInvokeChannels', validInvokeChannels());
    if (validChannels.includes(channel)) {
      return ipcRenderer.invoke(channel, data);
    } else {
      throw new Error(`Invalid invoke channel: ${channel}`);
    }
  },
  on: (channel: string, func: any) => {
    if (validChannels.includes(channel)) {
      // Deliberately strip event as it includes `sender`
      const listener = (
        _event: Electron.IpcRendererEvent,
        ...args: unknown[]
      ) => func(...args);
      ipcRenderer.on(channel, listener);
      return () => {
        ipcRenderer.removeListener(channel, listener);
      };
    }
    throw new Error(`Invalid event channel: ${channel}`);
  },
  getBackendConnection: (): Promise<{ port: number; token: string }> =>
    ipcRenderer.invoke('get-backend-connection'),
  openExternal: (url: string) => {
    ipcRenderer.send('open-external', url);
  },
  showItemInFolder: (
    filePath: string
  ): Promise<{ success: boolean; error?: string }> => {
    return ipcRenderer.invoke('show-item-in-folder', filePath) as Promise<{
      success: boolean;
      error?: string;
    }>;
  },
  showSaveDialog: (options: {
    defaultPath?: string;
    exportContext?: 'chronicle' | 'graph';
    filters?: { name: string; extensions: string[] }[];
  }): Promise<{ canceled: boolean; filePath?: string }> => {
    return ipcRenderer.invoke('show-save-dialog', options) as Promise<{
      canceled: boolean;
      filePath?: string;
    }>;
  },
  writeFile: (
    filePath: string,
    data: string,
    options?: { encoding?: 'utf8' | 'base64' }
  ): Promise<{
    success: boolean;
    error?: string;
  }> => {
    return ipcRenderer.invoke(
      'write-file',
      filePath,
      data,
      options
    ) as Promise<{
      success: boolean;
      error?: string;
    }>;
  },
  showOpenDialog: (options: {
    defaultPath?: string;
    filters?: { name: string; extensions: string[] }[];
  }): Promise<{ canceled: boolean; filePaths?: string[] }> => {
    return ipcRenderer.invoke('show-open-dialog', options) as Promise<{
      canceled: boolean;
      filePaths?: string[];
    }>;
  },
  readFile: (
    filePath: string
  ): Promise<{
    success: boolean;
    data?: string;
    error?: string;
  }> => {
    return ipcRenderer.invoke('read-file', filePath) as Promise<{
      success: boolean;
      data?: string;
      error?: string;
    }>;
  },
  readFileBinary: (
    filePath: string
  ): Promise<{
    success: boolean;
    data?: string; // base64 encoded
    error?: string;
  }> => {
    return ipcRenderer.invoke('read-file-binary', filePath) as Promise<{
      success: boolean;
      data?: string;
      error?: string;
    }>;
  },
  copyFile: (
    sourcePath: string,
    targetPath: string,
    options?: { overwrite?: boolean }
  ): Promise<{
    success: boolean;
    targetPath?: string;
    error?: string;
  }> => {
    return ipcRenderer.invoke(
      'copy-file',
      sourcePath,
      targetPath,
      options
    ) as Promise<{
      success: boolean;
      targetPath?: string;
      error?: string;
    }>;
  },
  getFileStats: (
    filePath: string
  ): Promise<{
    success: boolean;
    size?: number;
    isFile?: boolean;
    exists?: boolean;
    error?: string;
  }> => {
    return ipcRenderer.invoke('get-file-stats', filePath) as Promise<{
      success: boolean;
      size?: number;
      isFile?: boolean;
      exists?: boolean;
      error?: string;
    }>;
  },
  getActographFolder: (): Promise<string> => {
    return ipcRenderer.invoke('get-actograph-folder') as Promise<string>;
  },
  getServerStatus: (): Promise<{
    status: string;
    message: string;
    progress?: number;
    serverPort?: number;
  } | null> => {
    return ipcRenderer.invoke('get-server-status') as Promise<{
      status: string;
      message: string;
      progress?: number;
      serverPort?: number;
    } | null>;
  },
  getAutosaveFolder: (): Promise<string> => {
    return ipcRenderer.invoke('get-autosave-folder') as Promise<string>;
  },
  listAutosaveFiles: (): Promise<{
    success: boolean;
    files?: Array<{
      name: string;
      path: string;
      size: number;
      modified: string;
    }>;
    error?: string;
  }> => {
    return ipcRenderer.invoke('list-autosave-files') as Promise<{
      success: boolean;
      files?: Array<{
        name: string;
        path: string;
        size: number;
        modified: string;
      }>;
      error?: string;
    }>;
  },
  deleteAutosaveFile: (
    filePath: string
  ): Promise<{
    success: boolean;
    error?: string;
  }> => {
    return ipcRenderer.invoke('delete-autosave-file', filePath) as Promise<{
      success: boolean;
      error?: string;
    }>;
  },
  cleanupOldAutosave: (
    maxAgeDays?: number
  ): Promise<{
    success: boolean;
    deleted: number;
    error?: string;
  }> => {
    return ipcRenderer.invoke('cleanup-old-autosave', maxAgeDays) as Promise<{
      success: boolean;
      deleted: number;
      error?: string;
    }>;
  },
  logRendererError: (payload: {
    report: string;
    message: string;
    stack: string;
    type: string;
  }): Promise<void> => {
    return ipcRenderer.invoke('log-renderer-error', payload) as Promise<void>;
  },
});
