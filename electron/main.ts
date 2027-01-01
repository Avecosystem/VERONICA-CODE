/**
 * Veronica Code — Electron Main Process
 *
 * Spawns the Veronica CLI as a child process and bridges it to the
 * xterm.js terminal in the renderer via IPC.
 */
import electron from 'electron';
import {join, resolve} from 'node:path';
import {spawn, ChildProcessWithoutNullStreams} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {existsSync, readFileSync} from 'node:fs';

const {app, BrowserWindow, ipcMain, shell, dialog, Menu, nativeImage, Tray} = electron;

type BrowserWindowType = typeof BrowserWindow extends new (...args: any[]) => infer T ? T : never;

const __dirname = join(fileURLToPath(import.meta.url), '..');
const isDev = process.argv.includes('--dev');
const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';

// ─── App Setup ───
app.name = 'Veronica Code';
app.setAboutPanelOptions({
  applicationName: 'Veronica Code',
  applicationVersion: '0.1.0',
  copyright: 'AV Ecosystem · BABE AI',
  credits: 'Built with Electron, Ink, xterm.js, and ❤️',
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

// ─── Globals ───
let mainWindow: BrowserWindowType | null = null;
let veronicaProcess: ChildProcessWithoutNullStreams | null = null;
let terminalBuffer = '';
const bufferLimit = 100_000;

// ─── Window Creation ───
function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 600,
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? {x: 16, y: 16} : undefined,
    backgroundColor: '#0d0d0d',
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
    icon: getIconPath(),
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({mode: 'detach'});
  } else {
    mainWindow.loadFile(join(__dirname, 'renderer/index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    if (isDev) mainWindow?.webContents.openDevTools({mode: 'detach'});
    startVeronicaCLI();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    killVeronicaProcess();
  });

  // Handle external links
  mainWindow.webContents.setWindowOpenHandler(({url}: {url: string}) => {
    shell.openExternal(url);
    return {action: 'deny'};
  });
}

// ─── Icon Helper ───
function getIconPath(): string {
  const ext = isWin ? '.ico' : isMac ? '.icns' : '.png';
  return join(__dirname, '..', 'electron-resources', `icon${ext}`);
}

// ─── Veronica CLI Process Management ───
function startVeronicaCLI(): void {
  if (veronicaProcess) return;

  const cliPath = resolve(__dirname, '..', 'dist', 'src', 'index.js');
  const args = process.argv.slice(2).filter(a => a !== '--dev');

  veronicaProcess = spawn('node', [cliPath, ...args], {
    cwd: process.cwd(),
    env: {...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor'},
    windowsHide: true,
  });

  veronicaProcess.stdout.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    terminalBuffer += text;
    if (terminalBuffer.length > bufferLimit) {
      terminalBuffer = terminalBuffer.slice(-bufferLimit);
    }
    mainWindow?.webContents.send('terminal-output', text);
  });

  veronicaProcess.stderr.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    terminalBuffer += text;
    mainWindow?.webContents.send('terminal-output', text);
  });

  veronicaProcess.on('error', (err) => {
    mainWindow?.webContents.send('terminal-output', `\r\n[Error] Failed to start Veronica: ${err.message}\r\n`);
  });

  veronicaProcess.on('close', (code) => {
    mainWindow?.webContents.send('terminal-output', `\r\n[Veronica exited with code ${code}]\r\n`);
    veronicaProcess = null;
  });
}

function killVeronicaProcess(): void {
  if (veronicaProcess) {
    veronicaProcess.kill('SIGTERM');
    setTimeout(() => {
      if (veronicaProcess && !veronicaProcess.killed) {
        veronicaProcess.kill('SIGKILL');
      }
    }, 2000);
    veronicaProcess = null;
  }
}

// ─── IPC Handlers ───
ipcMain.on('terminal-input', (_evt, data: string) => {
  veronicaProcess?.stdin.write(data);
});

ipcMain.on('terminal-resize', (_evt, cols: number, rows: number) => {
  if (veronicaProcess && veronicaProcess.pid) {
    // Send resize via SIGWINCH equivalent
    process.kill(veronicaProcess.pid, 'SIGWINCH');
  }
  // Also send to renderer for xterm.js
  veronicaProcess?.stdin.write(`\x1b[8;${rows};${cols}t`);
});

ipcMain.handle('get-terminal-buffer', () => terminalBuffer);

ipcMain.handle('show-save-dialog', async (_evt, options) => {
  const result = await dialog.showSaveDialog(mainWindow!, options);
  return result;
});

ipcMain.handle('show-open-dialog', async (_evt, options) => {
  const result = await dialog.showOpenDialog(mainWindow!, options);
  return result;
});

ipcMain.handle('get-version', () => {
  const pkgPath = resolve(__dirname, '..', 'package.json');
  return JSON.parse(readFileSync(pkgPath, 'utf8')).version;
});

ipcMain.handle('restart-veronica', () => {
  killVeronicaProcess();
  setTimeout(startVeronicaCLI, 500);
});

ipcMain.on('window-minimize', () => {
  mainWindow?.minimize();
});

ipcMain.on('window-maximize', () => {
  if (mainWindow?.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow?.maximize();
  }
});

ipcMain.on('window-close', () => {
  mainWindow?.close();
});

// ─── Menu ───
function createMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        {role: 'about' as const},
        {type: 'separator' as const},
        {role: 'services' as const},
        {type: 'separator' as const},
        {role: 'hide' as const},
        {role: 'hideOthers' as const},
        {role: 'unhide' as const},
        {type: 'separator' as const},
        {role: 'quit' as const},
      ],
    }] : []),
    {
      label: 'File',
      submenu: [
        {label: 'New Session', accelerator: 'CmdOrCtrl+T', click: () => sendToRenderer('menu-action', 'new-session')},
        {label: 'Close Session', accelerator: 'CmdOrCtrl+W', click: () => sendToRenderer('menu-action', 'close-session')},
        {type: 'separator' as const},
        isMac ? {role: 'close' as const} : {role: 'quit' as const},
      ],
    },
    {
      label: 'Edit',
      submenu: [
        {role: 'undo' as const},
        {role: 'redo' as const},
        {type: 'separator' as const},
        {role: 'cut' as const},
        {role: 'copy' as const},
        {role: 'paste' as const},
        ...(isMac ? [
          {role: 'pasteAndMatchStyle' as const},
          {role: 'delete' as const},
          {role: 'selectAll' as const},
        ] : [
          {role: 'delete' as const},
          {type: 'separator' as const},
          {role: 'selectAll' as const},
        ]),
      ],
    },
    {
      label: 'View',
      submenu: [
        {role: 'reload' as const},
        {role: 'forceReload' as const},
        {role: 'toggleDevTools' as const},
        {type: 'separator' as const},
        {role: 'resetZoom' as const},
        {role: 'zoomIn' as const},
        {role: 'zoomOut' as const},
        {type: 'separator' as const},
        {role: 'togglefullscreen' as const},
      ],
    },
    {
      label: 'Terminal',
      submenu: [
        {label: 'Restart Backend', click: () => ipcMain.emit('restart-veronica')},
        {label: 'Clear Buffer', click: () => sendToRenderer('menu-action', 'clear-buffer')},
        {type: 'separator' as const},
        {label: 'Copy Output', click: () => sendToRenderer('menu-action', 'copy-output')},
        {label: 'Select All', click: () => sendToRenderer('menu-action', 'select-all')},
      ],
    },
    {
      label: 'Help',
      submenu: [
        {label: 'Documentation', click: () => shell.openExternal('https://github.com/Avecosystem/VERONICA-CODE')},
        {label: 'Report Issue', click: () => shell.openExternal('https://github.com/Avecosystem/VERONICA-CODE/issues')},
        {type: 'separator'},
        {label: 'About Veronica Code', click: () => dialog.showMessageBox(mainWindow!, {
          type: 'info',
          title: 'About Veronica Code',
          message: 'Veronica Code v0.1.0',
          detail: 'A terminal AI coding agent with a linear 4-agent pipeline (Planner → Coder → Reviewer → Executor)\n\nAV Ecosystem · BABE AI\nMIT License',
        })},
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function sendToRenderer(channel: string, ...args: unknown[]): void {
  mainWindow?.webContents.send(channel, ...args);
}

// ─── App Lifecycle ───
app.whenReady().then(() => {
  createMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  killVeronicaProcess();
  if (!isMac) app.quit();
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

// ─── Security: Prevent navigation ───
app.on('web-contents-created', (_evt, contents) => {
  contents.on('will-navigate', (evt, url) => {
    if (!url.startsWith('file://') && !url.startsWith('http://localhost')) {
      evt.preventDefault();
      shell.openExternal(url);
    }
  });
});