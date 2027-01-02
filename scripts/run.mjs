#!/usr/bin/env node
/**
 * Universal cross-platform launcher & environment doctor for Singularity Turntable.
 * Works identically on Windows (PowerShell / CMD) and macOS (Terminal / Finder).
 *
 * Usage:
 *   node scripts/run.mjs           # Auto-check, install/build if needed, launch Electron desktop app
 *   node scripts/run.mjs --web     # Auto-check, install/build if needed, launch in default browser
 *   node scripts/run.mjs --check   # Run environment diagnostics only (no launch)
 *   node scripts/run.mjs --rebuild # Force clean dependency sync + rebuild before launch
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
const args = new Set(process.argv.slice(2));
const modeWeb = args.has('--web');
const modeCheckOnly = args.has('--check');
const forceRebuild = args.has('--rebuild');

function log(msg) {
  process.stdout.write(`${msg}\n`);
}

function logErr(msg) {
  process.stderr.write(`${msg}\n`);
}

function runSync(cmd, cmdArgs, options = {}) {
  return spawnSync(cmd, cmdArgs, {
    cwd: REPO_ROOT,
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    shell: isWin && !path.isAbsolute(cmd),
    env: { ...process.env, ...(options.env || {}) },
  });
}

function checkNodeVersion() {
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  if (major > 22 || (major === 22 && minor >= 13)) {
    return { ok: true, version: process.version };
  }
  return { ok: false, version: process.version };
}

function resolvePnpmCommand() {
  const candidate = isWin ? 'pnpm.cmd' : 'pnpm';
  const probe = runSync(candidate, ['--version'], { capture: true });
  if (probe.status === 0 && probe.stdout?.trim()) {
    return { cmd: candidate, version: probe.stdout.trim() };
  }
  return null;
}

function ensurePnpm() {
  const existing = resolvePnpmCommand();
  if (existing) return existing;

  log('[Setup] pnpm not found — installing pnpm via npm...');
  const npmInstall = runSync(isWin ? 'npm.cmd' : 'npm', [
    'install',
    '-g',
    'pnpm',
    '--allow-scripts=pnpm',
  ]);
  if (npmInstall.status === 0) {
    const afterNpm = resolvePnpmCommand();
    if (afterNpm) return afterNpm;
  }

  logErr('[Error] Could not install pnpm automatically.');
  logErr(
    isMac
      ? '        Run: brew install pnpm'
      : '        Run: npm.cmd install -g pnpm --allow-scripts=pnpm',
  );
  process.exit(1);
}

function isElectronBinaryReady() {
  const electronDir = path.join(REPO_ROOT, 'apps', 'desktop', 'node_modules', 'electron');
  const distDir = path.join(electronDir, 'dist');
  const pathTxt = path.join(electronDir, 'path.txt');
  if (!fs.existsSync(distDir) || !fs.existsSync(pathTxt)) return false;
  const relBin = fs.readFileSync(pathTxt, 'utf8').trim();
  return Boolean(relBin) && fs.existsSync(path.join(distDir, relBin));
}

function repairElectronBinaryIfNeeded() {
  if (isElectronBinaryReady()) return true;

  const installScript = path.join(
    REPO_ROOT,
    'apps',
    'desktop',
    'node_modules',
    'electron',
    'install.js',
  );
  if (!fs.existsSync(installScript)) return false;

  log('[Repair] Electron binary missing (often caused by pnpm build-script approval or network timeout).');
  log('[Repair] Downloading Electron binary...');
  let res = runSync(process.execPath, [installScript]);
  if (res.status === 0 && isElectronBinaryReady()) {
    return true;
  }

  log('[Repair] Default Electron download failed — retrying with npmmirror Electron mirror...');
  res = runSync(process.execPath, [installScript], {
    env: {
      ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
      ELECTRON_CUSTOM_DIR: '{{ version }}',
    },
  });
  return res.status === 0 && isElectronBinaryReady();
}

function getCurrentGitRev() {
  const res = runSync('git', ['rev-parse', 'HEAD'], { capture: true });
  return res.status === 0 && res.stdout?.trim() ? res.stdout.trim() : 'no-git';
}

function needsInstallOrBuild(currentRev) {
  if (forceRebuild) return true;
  const revFile = path.join(REPO_ROOT, '.last-build-rev');
  const builtRev = fs.existsSync(revFile) ? fs.readFileSync(revFile, 'utf8').trim() : '';

  const requiredPaths = [
    path.join(REPO_ROOT, 'node_modules'),
    path.join(REPO_ROOT, 'packages', 'shared', 'dist', 'index.js'),
    path.join(REPO_ROOT, 'apps', 'server', 'dist', 'index.js'),
    path.join(REPO_ROOT, 'apps', 'web', 'dist', 'index.html'),
    path.join(REPO_ROOT, 'apps', 'web', 'node_modules', 'three'),
    path.join(REPO_ROOT, 'apps', 'server', 'node_modules', '@mf-creations', 'neteasecloudmusicapi'),
  ];

  for (const p of requiredPaths) {
    if (!fs.existsSync(p)) return true;
  }
  return currentRev !== 'no-git' && currentRev !== builtRev;
}

function openInBrowser(url) {
  if (isMac) {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else if (isWin) {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

function launchWebServer() {
  const serverEntry = path.join(REPO_ROOT, 'apps', 'server', 'dist', 'index.js');
  log('[Ready] Starting Singularity Turntable local server (Web Mode)...');

  const child = spawn(process.execPath, [serverEntry], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      HOST: process.env.HOST || '127.0.0.1',
      PORT: process.env.PORT || '3001',
    },
    stdio: ['inherit', 'pipe', 'inherit'],
  });

  let opened = false;
  let buf = '';
  child.stdout.on('data', (chunk) => {
    const text = chunk.toString('utf8');
    process.stdout.write(text);
    buf += text;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!opened && trimmed.startsWith('VINYL_SERVER_READY ')) {
        opened = true;
        const url = trimmed.slice('VINYL_SERVER_READY '.length).trim();
        log(`[Browser] Opening ${url} ... (Press Ctrl+C to stop)`);
        openInBrowser(url);
      }
    }
  });

  const stop = () => {
    if (!child.killed) child.kill('SIGTERM');
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.on('exit', (code) => process.exit(code ?? 0));
}

function main() {
  log('========================================================');
  log(`  Singularity Turntable — Universal Launcher (${process.platform})`);
  log('========================================================');

  // 1. Verify Node.js >= 22.13.0 (built-in node:sqlite)
  const nodeStatus = checkNodeVersion();
  if (!nodeStatus.ok) {
    logErr(`[Error] Node.js ${nodeStatus.version} detected, but >= 22.13.0 is required for built-in node:sqlite.`);
    if (isMac) {
      logErr('        macOS:   brew install node@22 && export PATH="/opt/homebrew/opt/node@22/bin:$PATH"');
    } else if (isWin) {
      logErr('        Windows: winget install OpenJS.NodeJS.LTS');
    } else {
      logErr('        Install Node.js 22 LTS from https://nodejs.org/');
    }
    process.exit(1);
  }
  log(`[OK] Node.js ${nodeStatus.version} (node:sqlite ready)`);

  // 2. Verify / enable pnpm
  const pnpm = modeCheckOnly ? resolvePnpmCommand() : ensurePnpm();
  if (pnpm) {
    log(`[OK] pnpm v${pnpm.version}`);
  } else {
    logErr('[Warn] pnpm not installed yet (will auto-install when launching).');
  }

  // 3. Optional ffmpeg check (only needed for ALAC .m4a transcoding)
  const ff = runSync('ffmpeg', ['-version'], { capture: true });
  if (ff.status === 0) {
    log('[OK] ffmpeg detected (ALAC lossless transcoding enabled)');
  } else {
    log('[Info] ffmpeg not found (FLAC/WAV/MP3/NetEase work fine; install ffmpeg only if you play ALAC .m4a).');
  }

  if (modeCheckOnly) {
    log(`[Info] Electron binary present: ${isElectronBinaryReady() ? 'YES' : 'NO (will download on launch)'}`);
    log(`[Info] Web dist built: ${fs.existsSync(path.join(REPO_ROOT, 'apps', 'web', 'dist', 'index.html')) ? 'YES' : 'NO'}`);
    log(`[Info] Server dist built: ${fs.existsSync(path.join(REPO_ROOT, 'apps', 'server', 'dist', 'index.js')) ? 'YES' : 'NO'}`);
    return;
  }

  // 4. Auto-install & build if missing or git commit changed
  const currentRev = getCurrentGitRev();
  if (needsInstallOrBuild(currentRev)) {
    log('[Build] Installing workspace dependencies...');
    const installRes = runSync(pnpm.cmd, ['install', '--no-frozen-lockfile']);
    if (installRes.status !== 0) {
      logErr('[Error] pnpm install failed. If you are on a restricted network, try:');
      logErr('        pnpm config set registry https://registry.npmmirror.com');
      process.exit(installRes.status || 1);
    }

    log('[Build] Compiling @vinyl/shared, @vinyl/server, and @vinyl/web...');
    const buildRes = runSync(pnpm.cmd, ['build']);
    if (buildRes.status !== 0) {
      logErr('[Error] Build failed. Run `pnpm typecheck` to inspect details.');
      process.exit(buildRes.status || 1);
    }

    fs.writeFileSync(path.join(REPO_ROOT, '.last-build-rev'), `${currentRev}\n`, 'utf8');
  }

  // 5. Launch Web Mode if requested
  if (modeWeb) {
    launchWebServer();
    return;
  }

  // 6. Ensure Electron desktop binary is installed (auto-repair with mirror fallback)
  if (!repairElectronBinaryIfNeeded()) {
    logErr('[Warn] Electron desktop binary could not be downloaded.');
    logErr('[Fallback] Starting Singularity Turntable in your system browser instead...');
    launchWebServer();
    return;
  }

  // 7. Launch native Electron desktop window (strip ELECTRON_RUN_AS_NODE so IDE terminals don't break Electron)
  log('[Ready] Launching Singularity Turntable Desktop App...');
  const desktopEnv = {
    ...process.env,
    VINYL_NODE_BIN: process.execPath,
  };
  delete desktopEnv.ELECTRON_RUN_AS_NODE;

  const startedAt = Date.now();
  const desktop = spawn(pnpm.cmd, ['--filter', '@vinyl/desktop', 'start'], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    shell: isWin,
    env: desktopEnv,
  });

  desktop.on('exit', (code) => {
    const elapsedMs = Date.now() - startedAt;
    if ((code !== 0 && elapsedMs < 8000) || elapsedMs < 1500) {
      logErr(`[Warn] Electron desktop window exited early (code ${code ?? 'signal'} after ${elapsedMs}ms).`);
      logErr('[Fallback] Automatically starting Singularity Turntable in Browser Mode instead...');
      launchWebServer();
      return;
    }
    process.exit(code ?? 0);
  });
}

main();
