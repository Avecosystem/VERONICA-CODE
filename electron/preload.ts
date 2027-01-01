/**
 * Veronica Code — Electron Preload Script
 *
 * Secure bridge between main process and renderer.
 * Exposes only the APIs needed by the terminal.
 */
import electron from 'electron';

const {contextBridge, ipcRenderer} = electron;

const veronica = {
  // Terminal I/O
  onOutput: (callback: (data: string) => void) => {
    const listener = (_evt: electron.IpcRendererEvent, data: string) => callback(data);
    ipcRenderer.on('terminal-output', listener);
    return () => ipcRenderer.off('terminal-output', listener);
  },

  writeInput: (data: string) => ipcRenderer.send('terminal-input', data),

  resize: (cols: number, rows: number) => ipcRenderer.send('terminal-resize', cols, rows),

  getBuffer: () => ipcRenderer.invoke('get-terminal-buffer'),

  // Dialogs
  showSaveDialog: (options: electron.SaveDialogOptions) => ipcRenderer.invoke('show-save-dialog', options),

  showOpenDialog: (options: electron.OpenDialogOptions) => ipcRenderer.invoke('show-open-dialog', options),

  // App info
  getVersion: () => ipcRenderer.invoke('get-version'),

  // Backend control
  restartBackend: () => ipcRenderer.invoke('restart-veronica'),

  // Platform info
  platform: process.platform,
  isMac: process.platform === 'darwin',
  isWin: process.platform === 'win32',
  isLinux: process.platform === 'linux',

  // Window controls
  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close: () => ipcRenderer.send('window-close'),
};

contextBridge.exposeInMainWorld('veronica', veronica);

export type VeronicaAPI = typeof veronica;