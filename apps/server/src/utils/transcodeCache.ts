import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_TRANSCODE_CACHE_MAX_BYTES = 512 * 1024 * 1024; // 512 MiB

export interface TranscodeCacheLogger {
  warn: (msg: string) => void;
}

export interface EnsureFlacCacheParams {
  cacheDir: string;
  ffmpegPath: string;
  sourcePath: string;
  cacheKeyInput: string;
  maxCacheBytes?: number;
  logger?: TranscodeCacheLogger;
}

// Deduplicates simultaneous requests (e.g. HEAD + Range 0- + Range X-Y) for the same track
const inFlightTranscodes = new Map<string, Promise<string>>();

export function buildTranscodeCacheFilename(cacheKeyInput: string): string {
  const hash = crypto.createHash('sha1').update(cacheKeyInput).digest('hex');
  return `${hash}.flac`;
}

/**
 * Evicts the least-recently-used `.flac` files in `cacheDir` until total size is within `maxBytes`.
 * Never deletes `keepPath` (the file just created or requested).
 */
export async function pruneTranscodeCache(
  cacheDir: string,
  maxBytes: number = DEFAULT_TRANSCODE_CACHE_MAX_BYTES,
  keepPath?: string,
): Promise<number> {
  if (maxBytes <= 0 || !fs.existsSync(cacheDir)) {
    return 0;
  }

  const entries = await fsp.readdir(cacheDir);
  const files: Array<{ filePath: string; size: number; mtimeMs: number }> = [];
  let totalBytes = 0;

  for (const name of entries) {
    if (!name.endsWith('.flac')) continue;
    const filePath = path.join(cacheDir, name);
    try {
      const stat = await fsp.stat(filePath);
      if (!stat.isFile()) continue;
      totalBytes += stat.size;
      files.push({ filePath, size: stat.size, mtimeMs: stat.mtimeMs });
    } catch {
      // File may have been removed concurrently
    }
  }

  if (totalBytes <= maxBytes) {
    return 0;
  }

  // Sort oldest first for LRU eviction
  files.sort((a, b) => a.mtimeMs - b.mtimeMs);
  const resolvedKeep = keepPath ? path.resolve(keepPath) : null;
  let removed = 0;

  for (const item of files) {
    if (totalBytes <= maxBytes) break;
    if (resolvedKeep && path.resolve(item.filePath) === resolvedKeep) continue;
    try {
      await fsp.unlink(item.filePath);
      totalBytes -= item.size;
      removed++;
    } catch {
      // Ignore concurrent deletion errors
    }
  }

  return removed;
}

function runFfmpegToFile(
  ffmpegPath: string,
  sourcePath: string,
  tmpPath: string,
  logger?: TranscodeCacheLogger,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      ffmpegPath,
      ['-v', 'error', '-y', '-i', sourcePath, '-vn', '-c:a', 'flac', '-f', 'flac', tmpPath],
      { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
    );

    let stderrText = '';
    proc.stderr.on('data', (chunk: Buffer) => {
      stderrText += chunk.toString('utf8');
    });

    proc.once('error', (err) => {
      reject(err);
    });

    proc.once('close', (code) => {
      if (stderrText.trim() && logger) {
        logger.warn(`[ffmpeg] ${stderrText.trim()}`);
      }
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `ffmpeg transcode exited with code ${code ?? 'unknown'}${stderrText.trim() ? `: ${stderrText.trim()}` : ''}`,
          ),
        );
      }
    });
  });
}

/**
 * Ensures a lossless FLAC copy of an Electron-incompatible local track (ALAC/AIFF/M4A/AAC)
 * exists on disk so `/api/stream/local/:id` can serve exact HTTP 206 Partial Content byte ranges
 * and support instant vinyl needle-drop seeking.
 */
export async function ensureLosslessFlacCache(params: EnsureFlacCacheParams): Promise<string> {
  const {
    cacheDir,
    ffmpegPath,
    sourcePath,
    cacheKeyInput,
    maxCacheBytes = DEFAULT_TRANSCODE_CACHE_MAX_BYTES,
    logger,
  } = params;

  await fsp.mkdir(cacheDir, { recursive: true });
  const targetPath = path.join(cacheDir, buildTranscodeCacheFilename(cacheKeyInput));

  // Fast path: cached file already exists
  try {
    const stat = await fsp.stat(targetPath);
    if (stat.isFile() && stat.size > 0) {
      const now = new Date();
      void fsp.utimes(targetPath, now, now).catch(() => {});
      return targetPath;
    }
  } catch {
    // Cache miss
  }

  const existingJob = inFlightTranscodes.get(targetPath);
  if (existingJob) {
    return existingJob;
  }

  const job = (async () => {
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    try {
      await runFfmpegToFile(ffmpegPath, sourcePath, tmpPath, logger);
      const tmpStat = await fsp.stat(tmpPath);
      if (!tmpStat.isFile() || tmpStat.size <= 0) {
        throw new Error('ffmpeg produced an empty FLAC output file');
      }
      await fsp.rename(tmpPath, targetPath);
      void pruneTranscodeCache(cacheDir, maxCacheBytes, targetPath).catch(() => {});
      return targetPath;
    } catch (err) {
      await fsp.unlink(tmpPath).catch(() => {});
      throw err;
    }
  })();

  inFlightTranscodes.set(targetPath, job);
  try {
    return await job;
  } finally {
    inFlightTranscodes.delete(targetPath);
  }
}
