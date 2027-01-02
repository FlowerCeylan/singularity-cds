import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_TRANSCODE_CACHE_MAX_BYTES } from './utils/transcodeCache.js';

export interface ServerConfig {
  port: number;
  host: string;
  allowLan: boolean;
  dataDir: string;
  dbPath: string;
  coversDir: string;
  transcodeCacheDir: string;
  transcodeCacheMaxBytes: number;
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
  const allowLan =
    process.argv.includes('--allow-lan') ||
    process.env.VINYL_ALLOW_LAN === '1' ||
    process.env.VINYL_ALLOW_LAN === 'true';
  const dataDir = resolveDataDir();
  const coversDir = path.join(dataDir, 'covers');
  const transcodeCacheDir = path.join(dataDir, 'transcode-cache');
  const dbPath = path.join(dataDir, 'library.sqlite');

  const parsedMaxMb = process.env.VINYL_TRANSCODE_CACHE_MAX_MB
    ? Number(process.env.VINYL_TRANSCODE_CACHE_MAX_MB)
    : NaN;
  const transcodeCacheMaxBytes =
    Number.isFinite(parsedMaxMb) && parsedMaxMb > 0
      ? Math.round(parsedMaxMb * 1024 * 1024)
      : DEFAULT_TRANSCODE_CACHE_MAX_BYTES;

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(coversDir, { recursive: true });
  fs.mkdirSync(transcodeCacheDir, { recursive: true });

  // Relative to apps/server/dist or apps/server/src -> ../../web/dist
  const webDistDir = path.resolve(import.meta.dirname, '..', '..', 'web', 'dist');

  return {
    port,
    host,
    allowLan,
    dataDir,
    dbPath,
    coversDir,
    transcodeCacheDir,
    transcodeCacheMaxBytes,
    webDistDir,
  };
}
