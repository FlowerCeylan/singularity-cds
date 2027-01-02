import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const pnpmCmd = isWin ? 'pnpm.cmd' : 'pnpm';

const children = [];

function run(command, args, extraEnv = {}) {
  const child = spawn(command, args, {
    cwd: REPO_ROOT,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
    shell: isWin,
  });
  children.push(child);
  return child;
}

function cleanup() {
  for (const child of children) {
    if (!child.pid || child.killed) continue;
    if (isWin) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  }
}

process.on('SIGINT', () => {
  cleanup();
  process.exit(0);
});
process.on('SIGTERM', () => {
  cleanup();
  process.exit(0);
});

async function waitForUrl(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status < 500) return;
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  // 1. Ensure @vinyl/shared is built first
  await new Promise((resolve, reject) => {
    const buildShared = run(pnpmCmd, ['--filter', '@vinyl/shared', 'build']);
    buildShared.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`@vinyl/shared build exited with ${code}`)),
    );
  });

  // 2. Start Fastify dev server + Vite HMR server in parallel
  run(pnpmCmd, ['--filter', '@vinyl/server', 'dev']);
  run(pnpmCmd, ['--filter', '@vinyl/web', 'dev']);

  console.log('[dev:app] Waiting for Fastify API (3001) & Vite HMR (5173)...');
  await Promise.all([
    waitForUrl('http://127.0.0.1:3001/api/health'),
    waitForUrl('http://127.0.0.1:5173'),
  ]);

  console.log('[dev:app] Opening Electron desktop window with instant Vite HMR...');
  const electronProc = run(pnpmCmd, ['--filter', '@vinyl/desktop', 'start'], {
    VINYL_DEV_URL: 'http://127.0.0.1:5173',
  });

  electronProc.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[dev:app] Failed:', err instanceof Error ? err.message : err);
  cleanup();
  process.exit(1);
});
