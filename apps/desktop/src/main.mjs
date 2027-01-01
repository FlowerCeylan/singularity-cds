import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, Menu, app, dialog, ipcMain, shell } from 'electron';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const SERVER_ENTRY = path.join(REPO_ROOT, 'apps', 'server', 'dist', 'index.js');
const PRELOAD_PATH = path.join(__dirname, 'preload.cjs');

let mainWindow = null;
let serverProcess = null;
let serverUrl = null;
let quitting = false;

function isNode22Plus(binary) {
  const res = spawnSync(binary, ['-p', 'process.versions.node'], {
    encoding: 'utf8',
    timeout: 3000,
  });
  if (res.status !== 0 || !res.stdout) return false;
  const parts = res.stdout.trim().split('.').map(Number);
  const major = parts[0] || 0;
  const minor = parts[1] || 0;
  return major > 22 || (major === 22 && minor >= 13);
}

function resolveNode22Binary() {
  const candidates = [
    process.env.VINYL_NODE_BIN,
    '/opt/homebrew/opt/node@22/bin/node',
    '/usr/local/opt/node@22/bin/node',
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
    'node',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (isNode22Plus(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    'Node.js 22.13+ is required for the local lossless engine (built-in node:sqlite). Install via: brew install node@22',
  );
}

function startLocalServer() {
  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error(`Server bundle not found at ${SERVER_ENTRY}. Run "pnpm build" first.`);
  }

  const nodeBin = resolveNode22Binary();

  return new Promise((resolve, reject) => {
    const child = spawn(nodeBin, [SERVER_ENTRY], {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        PORT: '0',
        HOST: '127.0.0.1',
        PATH: `/opt/homebrew/opt/node@22/bin:/usr/local/opt/node@22/bin:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || ''}`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    serverProcess = child;
    let settled = false;
    let stdoutBuffer = '';
    let stderrLog = '';

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`Timed out waiting for local audio server.\n${stderrLog}`));
      }
    }, 15000);

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stdoutBuffer += text;
      const lines = stdoutBuffer.split('\n');
      stdoutBuffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('VINYL_SERVER_READY ')) {
          const url = trimmed.slice('VINYL_SERVER_READY '.length).trim();
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(url);
          }
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      stderrLog += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Local audio server exited early (code ${code}).\n${stderrLog}`));
      } else if (!quitting) {
        console.error(`[desktop] Local server exited unexpectedly (code ${code})`);
      }
    });
  });
}

function stopLocalServer() {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill('SIGTERM');
    serverProcess = null;
  }
}

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...(isMac ? [{ role: 'front' }] : [{ role: 'close' }])],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(url) {
  const isMac = process.platform === 'darwin';

  const win = new BrowserWindow({
    title: 'Singularity Turntable',
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 680,
    backgroundColor: '#111110',
    show: false,
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset',
          trafficLightPosition: { x: 18, y: 20 },
        }
      : {}),
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    void shell.openExternal(targetUrl);
    return { action: 'deny' };
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    dialog.showErrorBox(
      'Singularity Turntable 页面加载失败',
      `无法加载本地唱机界面 (${errorCode}: ${errorDescription})`,
    );
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  void win.loadURL(url);
  mainWindow = win;
}

ipcMain.handle('vinyl:pick-folder', async () => {
  const options = {
    title: '选择本地无损音乐文件夹',
    properties: ['openDirectory'],
  };
  const res = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);
  if (res.canceled || res.filePaths.length === 0) {
    return null;
  }
  const absPath = res.filePaths[0];
  return { absPath, label: path.basename(absPath) || absPath };
});

app.setName('Singularity Turntable');

app.whenReady().then(async () => {
  buildAppMenu();

  try {
    serverUrl = await startLocalServer();
    createWindow(serverUrl);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    dialog.showErrorBox('Singularity Turntable 启动失败', message);
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverUrl) {
      createWindow(serverUrl);
    }
  });
});

app.on('before-quit', () => {
  quitting = true;
  stopLocalServer();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
