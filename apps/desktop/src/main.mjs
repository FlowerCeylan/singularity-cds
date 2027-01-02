import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, Menu, app, dialog, ipcMain, shell } from 'electron';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const IS_PACKAGED = app.isPackaged;
const SERVER_DIR = IS_PACKAGED ? path.join(process.resourcesPath, 'server') : REPO_ROOT;
const SERVER_ENTRY = IS_PACKAGED
  ? path.join(process.resourcesPath, 'server', 'dist', 'index.js')
  : path.join(REPO_ROOT, 'apps', 'server', 'dist', 'index.js');
const PACKAGED_WEB_DIR = IS_PACKAGED ? path.join(process.resourcesPath, 'web') : '';
const PACKAGED_NODE_BIN = IS_PACKAGED
  ? path.join(
      process.resourcesPath,
      'runtime',
      process.platform === 'win32' ? 'node.exe' : 'node',
    )
  : '';
const PRELOAD_PATH = path.join(__dirname, 'preload.cjs');

const DEV_URL = process.env.VINYL_DEV_URL?.trim() || '';
const IS_SMOKE_TEST = process.env.VINYL_SMOKE_TEST === '1';

let mainWindow = null;
let serverProcess = null;
let serverUrl = null;
let quitting = false;

function hasNodeSqliteSupport(binary, asElectronNode = false) {
  if (!binary) return false;
  const probeEnv = { ...process.env };
  if (asElectronNode) probeEnv.ELECTRON_RUN_AS_NODE = '1';
  else delete probeEnv.ELECTRON_RUN_AS_NODE;

  const res = spawnSync(
    binary,
    [
      '-e',
      "const [a,b]=process.versions.node.split('.').map(Number); if(a<22||(a===22&&b<13)) process.exit(1); import('node:sqlite').then(()=>process.exit(0),()=>process.exit(1));",
    ],
    {
      encoding: 'utf8',
      timeout: 10000,
      windowsHide: true,
      env: probeEnv,
    },
  );
  return res.status === 0;
}

function resolveNodeRuntime() {
  // 1. In packaged standalone .exe, prefer bundled Node 22 runtime if present (100% self-contained!)
  if (IS_PACKAGED && PACKAGED_NODE_BIN && fs.existsSync(PACKAGED_NODE_BIN)) {
    return { binary: PACKAGED_NODE_BIN, asElectronNode: false };
  }

  // 2. If Electron's embedded Node supports node:sqlite directly, reuse it with 0 extra size
  if (IS_PACKAGED && hasNodeSqliteSupport(process.execPath, true)) {
    return { binary: process.execPath, asElectronNode: true };
  }

  const platformCandidates =
    process.platform === 'darwin'
      ? [
          '/opt/homebrew/opt/node@22/bin/node',
          '/usr/local/opt/node@22/bin/node',
          '/opt/homebrew/bin/node',
          '/usr/local/bin/node',
        ]
      : process.platform === 'win32'
        ? [
            path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe'),
            'node.exe',
          ]
        : [];

  const candidates = [process.env.VINYL_NODE_BIN, ...platformCandidates, 'node'].filter(Boolean);

  for (const candidate of candidates) {
    if (hasNodeSqliteSupport(candidate, false)) {
      return { binary: candidate, asElectronNode: false };
    }
  }

  if (hasNodeSqliteSupport(process.execPath, true)) {
    return { binary: process.execPath, asElectronNode: true };
  }

  throw new Error(
    process.platform === 'win32'
      ? 'Node.js 22.13+ with built-in node:sqlite is required. Install via: winget install OpenJS.NodeJS.LTS'
      : 'Node.js 22.13+ with built-in node:sqlite is required. Install via: brew install node@22',
  );
}

function buildChildEnv(asElectronNode) {
  const env = {
    ...process.env,
    PORT: '0',
    HOST: '127.0.0.1',
  };

  if (asElectronNode) {
    env.ELECTRON_RUN_AS_NODE = '1';
  } else {
    delete env.ELECTRON_RUN_AS_NODE;
  }

  if (PACKAGED_WEB_DIR) {
    env.VINYL_WEB_DIST_DIR = PACKAGED_WEB_DIR;
  }

  if (process.platform === 'darwin') {
    const macPrefix = [
      '/opt/homebrew/opt/node@22/bin',
      '/usr/local/opt/node@22/bin',
      '/opt/homebrew/bin',
      '/usr/local/bin',
    ].join(path.delimiter);
    env.PATH = `${macPrefix}${path.delimiter}${process.env.PATH || ''}`;
  }

  return env;
}

function startLocalServer() {
  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error(`Server bundle not found at ${SERVER_ENTRY}. Run "pnpm build" first.`);
  }

  const runtime = resolveNodeRuntime();
  console.log(
    `[desktop] Starting local audio server via ${runtime.binary} (embedded=${runtime.asElectronNode})`,
  );

  return new Promise((resolve, reject) => {
    const child = spawn(runtime.binary, [SERVER_ENTRY], {
      cwd: SERVER_DIR,
      env: buildChildEnv(runtime.asElectronNode),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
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
      const lines = stdoutBuffer.split(/\r?\n/);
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

function failSmoke(reason) {
  const flatReason = String(reason).replace(/\r?\n/g, ' | ').slice(0, 900);
  console.error(`::error title=Electron Smoke Test Failed::${flatReason}`);
  console.error(`[smoke] FAILED: ${reason}`);
  quitting = true;
  stopLocalServer();
  app.exit(1);
}

function createWindow(url) {
  const isMac = process.platform === 'darwin';

  const win = new BrowserWindow({
    title: 'Singularity Turntable',
    width: 1380,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0c0907',
    autoHideMenuBar: true,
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

  if (!IS_SMOKE_TEST) {
    const showFallback = setTimeout(() => {
      if (!win.isDestroyed() && !win.isVisible()) {
        win.show();
      }
    }, 3500);
    win.once('ready-to-show', () => {
      clearTimeout(showFallback);
      if (!win.isDestroyed()) {
        win.show();
      }
    });
  }

  win.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    void shell.openExternal(targetUrl);
    return { action: 'deny' };
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    if (IS_SMOKE_TEST) {
      failSmoke(`did-fail-load (${errorCode}: ${errorDescription})`);
      return;
    }
    dialog.showErrorBox(
      'Singularity Turntable 页面加载失败',
      `无法加载本地唱机界面 (${errorCode}: ${errorDescription})`,
    );
  });

  if (IS_SMOKE_TEST) {
    const rendererErrors = [];
    win.webContents.on('console-message', (_event, level, message) => {
      // level 3 = console.error; ignore expected headless-CI WebGL software context notices
      if (level >= 3 && !/WebGL|THREE\.WebGLRenderer/i.test(message)) {
        rendererErrors.push(message);
      }
    });

    win.webContents.on('render-process-gone', (_event, details) => {
      failSmoke(`render-process-gone: ${details.reason}`);
    });

    const smokeTimeout = setTimeout(() => {
      failSmoke('Timed out after 25s waiting for Electron smoke verification');
    }, 25000);

    win.webContents.once('did-finish-load', async () => {
      try {
        // Give React a moment to mount and hydrate /api/health
        await new Promise((r) => setTimeout(r, 900));
        const report = await win.webContents.executeJavaScript(`
          (async () => {
            const title = document.querySelector('h1')?.textContent?.trim() || '';
            const hasDesktopBridge = Boolean(window.vinylDesktop && window.vinylDesktop.isDesktop);
            const res = await fetch('/api/health');
            const health = await res.json();
            return { title, hasDesktopBridge, health };
          })()
        `);

        clearTimeout(smokeTimeout);
        if (!report.title.includes('Singularity Turntable')) {
          failSmoke(`Unexpected h1 title: "${report.title}"`);
          return;
        }
        if (!report.hasDesktopBridge) {
          failSmoke('window.vinylDesktop preload bridge missing');
          return;
        }
        if (!report.health?.ok) {
          failSmoke(`Backend /api/health not ok: ${JSON.stringify(report.health)}`);
          return;
        }
        if (rendererErrors.length > 0) {
          failSmoke(`Renderer console errors: ${rendererErrors.join(' | ')}`);
          return;
        }

        console.log(
          `[smoke] SMOKE_TEST_PASS platform=${process.platform} node=${report.health.nodeVersion} title="${report.title}"`,
        );
        quitting = true;
        stopLocalServer();
        app.exit(0);
      } catch (err) {
        clearTimeout(smokeTimeout);
        failSmoke(err instanceof Error ? err.message : String(err));
      }
    });
  }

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
    serverUrl = DEV_URL || (await startLocalServer());
    createWindow(serverUrl);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (IS_SMOKE_TEST) {
      failSmoke(message);
      return;
    }
    dialog.showErrorBox('Singularity Turntable 启动失败', message);
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverUrl && !IS_SMOKE_TEST) {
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
