#!/usr/bin/env node
/**
 * Stages a minimal, production-only runtime payload for standalone Electron .exe packaging:
 *   apps/desktop/.bundle/server  (compiled server + prod-only deps, stripped of maps/docs/tests)
 *   apps/desktop/.bundle/web     (minified Vite production dist, zero sourcemaps)
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const BUNDLE_ROOT = path.join(REPO_ROOT, 'apps', 'desktop', '.bundle');
const SERVER_STAGE = path.join(BUNDLE_ROOT, 'server');
const WEB_STAGE = path.join(BUNDLE_ROOT, 'web');
const isWin = process.platform === 'win32';
const pnpmCmd = isWin ? 'pnpm.cmd' : 'pnpm';

function runChecked(cmd, args) {
  const res = spawnSync(cmd, args, {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    shell: isWin,
  });
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
}

function copyFilteredDir(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyFilteredDir(src, dst);
    } else if (entry.isFile()) {
      if (entry.name.endsWith('.map') || entry.name.endsWith('.d.ts')) continue;
      fs.copyFileSync(src, dst);
    }
  }
}

const PRUNE_DIR_NAMES = new Set([
  'test',
  'tests',
  '__tests__',
  'docs',
  'doc',
  'example',
  'examples',
  '.github',
  '.vscode',
]);

function pruneNodeModulesBloat(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (PRUNE_DIR_NAMES.has(entry.name.toLowerCase())) {
        fs.rmSync(full, { recursive: true, force: true });
        continue;
      }
      pruneNodeModulesBloat(full);
    } else if (entry.isFile()) {
      const lower = entry.name.toLowerCase();
      if (
        lower.endsWith('.map') ||
        lower.endsWith('.d.ts') ||
        lower.endsWith('.d.cts') ||
        lower.endsWith('.d.mts') ||
        lower.endsWith('.md') ||
        lower.endsWith('.markdown') ||
        lower === 'changelog' ||
        lower === 'history' ||
        lower === '.eslintrc' ||
        lower === '.npmignore' ||
        lower === '.prettierrc' ||
        lower === 'tsconfig.json'
      ) {
        fs.rmSync(full, { force: true });
      }
    }
  }
}

function measureDirBytes(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += measureDirBytes(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

function main() {
  console.log('[pack] 1/4 Building @vinyl/shared, @vinyl/server, and @vinyl/web...');
  runChecked(pnpmCmd, ['build']);

  console.log('[pack] 2/5 Staging production-only @vinyl/server runtime (hoisted, dereferenced)...');
  fs.rmSync(BUNDLE_ROOT, { recursive: true, force: true });
  fs.mkdirSync(BUNDLE_ROOT, { recursive: true });

  const SERVER_RAW = path.join(BUNDLE_ROOT, '_server_raw');

  // Deploy strictly production dependencies for @vinyl/server with flat hoisted layout
  runChecked(pnpmCmd, [
    '--filter',
    '@vinyl/server',
    'deploy',
    '--prod',
    '--legacy',
    '--config.node-linker=hoisted',
    SERVER_RAW,
  ]);

  // Dereference all symlinks/junctions into real files so electron-builder never drops them on Windows
  fs.cpSync(SERVER_RAW, SERVER_STAGE, { recursive: true, dereference: true });
  fs.rmSync(SERVER_RAW, { recursive: true, force: true });

  // Remove server TypeScript sources from staged dir and explicitly copy compiled JS dist
  fs.rmSync(path.join(SERVER_STAGE, 'src'), { recursive: true, force: true });
  fs.rmSync(path.join(SERVER_STAGE, 'dist'), { recursive: true, force: true });
  copyFilteredDir(path.join(REPO_ROOT, 'apps', 'server', 'dist'), path.join(SERVER_STAGE, 'dist'));

  // Ensure @vinyl/shared compiled dist is present inside staged node_modules (since dist/ is gitignored)
  const stagedShared = path.join(SERVER_STAGE, 'node_modules', '@vinyl', 'shared');
  const repoShared = path.join(REPO_ROOT, 'packages', 'shared');
  fs.mkdirSync(stagedShared, { recursive: true });
  fs.rmSync(path.join(stagedShared, 'src'), { recursive: true, force: true });
  fs.copyFileSync(path.join(repoShared, 'package.json'), path.join(stagedShared, 'package.json'));
  copyFilteredDir(path.join(repoShared, 'dist'), path.join(stagedShared, 'dist'));

  if (!fs.existsSync(path.join(SERVER_STAGE, 'node_modules', 'fastify', 'package.json'))) {
    throw new Error('Staged server bundle is missing node_modules/fastify!');
  }

  console.log('[pack] 3/5 Copying minified @vinyl/web static assets (zero sourcemaps)...');
  copyFilteredDir(path.join(REPO_ROOT, 'apps', 'web', 'dist'), WEB_STAGE);

  console.log('[pack] 4/5 Checking Electron embedded node:sqlite support...');
  const RUNTIME_STAGE = path.join(BUNDLE_ROOT, 'runtime');
  fs.mkdirSync(RUNTIME_STAGE, { recursive: true });

  const electronBin = path.join(
    REPO_ROOT,
    'apps',
    'desktop',
    'node_modules',
    'electron',
    'dist',
    isWin ? 'electron.exe' : 'electron',
  );

  let electronHasSqlite = false;
  if (fs.existsSync(electronBin)) {
    const probe = spawnSync(
      electronBin,
      ['-e', "import('node:sqlite').then(()=>process.exit(0),()=>process.exit(1))"],
      {
        stdio: 'ignore',
        timeout: 10000,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      },
    );
    electronHasSqlite = probe.status === 0;
  }

  if (electronHasSqlite) {
    console.log('[pack] Electron embedded Node supports node:sqlite -> skipping duplicate node binary!');
    fs.writeFileSync(path.join(RUNTIME_STAGE, '.embedded'), 'electron\n', 'utf8');
  } else {
    const targetNode = path.join(RUNTIME_STAGE, isWin ? 'node.exe' : 'node');
    console.log(
      `[pack] Electron build omits node:sqlite -> bundling self-contained ${path.basename(targetNode)} from ${process.execPath}`,
    );
    fs.copyFileSync(process.execPath, targetNode);
  }

  console.log('[pack] 5/5 Pruning sourcemaps, type definitions, docs, and tests...');
  pruneNodeModulesBloat(SERVER_STAGE);

  const serverMb = (measureDirBytes(SERVER_STAGE) / (1024 * 1024)).toFixed(2);
  const webMb = (measureDirBytes(WEB_STAGE) / (1024 * 1024)).toFixed(2);
  const runtimeMb = (measureDirBytes(RUNTIME_STAGE) / (1024 * 1024)).toFixed(2);
  console.log(
    `[pack] Staged payload ready -> server: ${serverMb} MB, web: ${webMb} MB, runtime: ${runtimeMb} MB`,
  );
}

main();
