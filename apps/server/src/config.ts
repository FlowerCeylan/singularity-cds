import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface ServerConfig {
  port: number;
  host: string;
  dataDir: string;
  dbPath: string;
  coversDir: string;
  webDistDir: string;
}

/**
 * Resolves a cross-platform persistent application data directory:
 * - macOS: ~/Library/Application Support/vinyl-player
 * - Windows: %APPDATA%/vinyl-player
 * - Linux: $XDG_DATA_HOME/vinyl-player or ~/.local/share/vinyl-player
 */
export function resolveDataDir(): string {
  const override = process.env.VINYL_DATA_DIR?.trim();
  if (override) {
    return path.resolve(override);
  }

  const home = os.homedir();
  switch (process.platform) {
    case 'darwin':
      return path.join(home, 'Library', 'Application Support', 'vinyl-player');
    case 'win32':
      return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'vinyl-player');
    default:
      return path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'vinyl-player');
  }
}

export function loadConfig(): ServerConfig {
  const parsedPort = process.env.PORT !== undefined ? Number(process.env.PORT) : 3001;
  const port = Number.isFinite(parsedPort) && parsedPort >= 0 ? parsedPort : 3001;
  const host = process.env.HOST || '127.0.0.1';
  const dataDir = resolveDataDir();
  const coversDir = path.join(dataDir, 'covers');
  const dbPath = path.join(dataDir, 'library.sqlite');

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(coversDir, { recursive: true });

  // Packaged standalone .exe passes VINYL_WEB_DIST_DIR pointing into resources/web
  const webDistDir = process.env.VINYL_WEB_DIST_DIR?.trim()
    ? path.resolve(process.env.VINYL_WEB_DIST_DIR.trim())
    : path.resolve(import.meta.dirname, '..', '..', 'web', 'dist');

  return {
    port,
    host,
    dataDir,
    dbPath,
    coversDir,
    webDistDir,
  };
}
