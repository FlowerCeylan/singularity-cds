import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const pnpmCmd = isWin ? 'pnpm.cmd' : 'pnpm';

const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vinyl-smoke-'));

function cleanup() {
  try {
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup race on Windows
  }
}

const child = spawn(pnpmCmd, ['--filter', '@vinyl/desktop', 'start'], {
  cwd: REPO_ROOT,
  env: {
    ...process.env,
    VINYL_SMOKE_TEST: '1',
    VINYL_DATA_DIR: tmpDataDir,
    VINYL_NODE_BIN: process.execPath,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  shell: isWin,
});

let sawPass = false;

child.stdout.on('data', (chunk) => {
  const text = chunk.toString('utf8');
  process.stdout.write(text);
  if (text.includes('SMOKE_TEST_PASS')) {
    sawPass = true;
  }
});

child.stderr.on('data', (chunk) => {
  process.stderr.write(chunk.toString('utf8'));
});

const timeout = setTimeout(() => {
  console.error('[smoke-runner] Timed out after 40s');
  child.kill('SIGTERM');
  cleanup();
  process.exit(1);
}, 40000);

child.on('exit', (code) => {
  clearTimeout(timeout);
  cleanup();
  if (code === 0 && sawPass) {
    process.exit(0);
  }
  console.error(`[smoke-runner] Failed (exitCode=${code}, sawPass=${sawPass})`);
  process.exit(code || 1);
});
