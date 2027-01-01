import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { parseFile } from 'music-metadata';
import type { AudioFormat, ScanResult } from '@vinyl/shared';
import type { LibraryRootRow, TrackRow } from '../db/client.js';
import { assignVinylSides } from './sideSplitter.js';

const AUDIO_EXTENSIONS = new Set([
  '.flac',
  '.wav',
  '.m4a',
  '.mp3',
  '.aac',
  '.ogg',
  '.opus',
  '.aiff',
  '.aif',
]);

const FOLDER_COVER_NAMES = [
  'cover.jpg',
  'cover.jpeg',
  'cover.png',
  'cover.webp',
  'folder.jpg',
  'folder.jpeg',
  'folder.png',
  'folder.webp',
  'front.jpg',
  'front.jpeg',
  'front.png',
  'front.webp',
  'artwork.jpg',
  'artwork.png',
];

function sha1(input: string | Uint8Array): string {
  return crypto.createHash('sha1').update(input).digest('hex');
}

function toPosixRelative(rootAbs: string, fileAbs: string): string {
  const rel = path.relative(rootAbs, fileAbs);
  return rel.split(path.sep).join('/');
}

function inferImageExt(mimeType?: string, fallbackName?: string): string {
  const lowerMime = (mimeType || '').toLowerCase();
  if (lowerMime.includes('png')) return 'png';
  if (lowerMime.includes('webp')) return 'webp';
  if (lowerMime.includes('jpeg') || lowerMime.includes('jpg')) return 'jpg';

  if (fallbackName) {
    const ext = path.extname(fallbackName).toLowerCase().replace('.', '');
    if (ext === 'jpeg') return 'jpg';
    if (ext === 'jpg' || ext === 'png' || ext === 'webp') return ext;
  }
  return 'jpg';
}

async function cacheCoverBuffer(
  coversDir: string,
  data: Uint8Array,
  ext: string,
): Promise<{ hash: string; ext: string }> {
  const hash = sha1(data);
  const filePath = path.join(coversDir, `${hash}.${ext}`);
  if (!fs.existsSync(filePath)) {
    await fsp.writeFile(filePath, data);
  }
  return { hash, ext };
}

async function findFolderCover(
  dirPath: string,
  coversDir: string,
  dirCoverCache: Map<string, { hash: string; ext: string } | null>,
): Promise<{ hash: string; ext: string } | null> {
  if (dirCoverCache.has(dirPath)) {
    return dirCoverCache.get(dirPath) ?? null;
  }

  try {
    const entries = await fsp.readdir(dirPath, { withFileTypes: true });
    const lowerMap = new Map<string, string>();
    for (const entry of entries) {
      if (entry.isFile() && !entry.name.startsWith('._')) {
        lowerMap.set(entry.name.toLowerCase(), entry.name);
      }
    }

    for (const candidate of FOLDER_COVER_NAMES) {
      const matched = lowerMap.get(candidate);
      if (matched) {
        const absImg = path.join(dirPath, matched);
        const bytes = await fsp.readFile(absImg);
        const ext = inferImageExt(undefined, matched);
        const cached = await cacheCoverBuffer(coversDir, bytes, ext);
        dirCoverCache.set(dirPath, cached);
        return cached;
      }
    }
  } catch {
    // Ignore unreadable directory
  }

  dirCoverCache.set(dirPath, null);
  return null;
}

function detectFormat(
  ext: string,
  codec?: string,
  losslessFlag?: boolean,
): { format: AudioFormat; lossless: boolean; needsTranscode: boolean } {
  const normalizedExt = ext.toLowerCase();
  const normalizedCodec = (codec || '').toLowerCase();

  if (normalizedCodec.includes('alac')) {
    return { format: 'ALAC', lossless: true, needsTranscode: true };
  }
  if (normalizedExt === '.flac' || normalizedCodec.includes('flac')) {
    return { format: 'FLAC', lossless: true, needsTranscode: false };
  }
  if (normalizedExt === '.wav' || normalizedCodec.includes('pcm')) {
    return { format: 'WAV', lossless: true, needsTranscode: false };
  }
  if (normalizedExt === '.aiff' || normalizedExt === '.aif') {
    return { format: 'AIFF', lossless: true, needsTranscode: true };
  }
  if (normalizedExt === '.m4a') {
    if (losslessFlag) {
      return { format: 'ALAC', lossless: true, needsTranscode: true };
    }
    return { format: 'AAC', lossless: false, needsTranscode: false };
  }
  if (normalizedExt === '.aac' || normalizedCodec.includes('aac')) {
    return { format: 'AAC', lossless: false, needsTranscode: false };
  }
  if (normalizedExt === '.mp3' || normalizedCodec.includes('mpeg')) {
    return { format: 'MP3', lossless: false, needsTranscode: false };
  }
  if (normalizedExt === '.opus' || normalizedCodec.includes('opus')) {
    return { format: 'OPUS', lossless: false, needsTranscode: false };
  }
  if (normalizedExt === '.ogg' || normalizedCodec.includes('vorbis')) {
    return { format: 'OGG', lossless: false, needsTranscode: false };
  }

  return {
    format: 'UNKNOWN',
    lossless: Boolean(losslessFlag),
    needsTranscode: false,
  };
}

function parseLeadingTrackNo(fileName: string): number {
  const match = fileName.match(/^(\d{1,3})[\s._-]+/);
  if (match && match[1]) {
    return Number.parseInt(match[1], 10);
  }
  return 0;
}

function cleanTrackTitleFromFilename(fileName: string): string {
  const base = path.parse(fileName).name;
  const stripped = base.replace(/^\d{1,3}[\s._-]+/, '').trim();
  return stripped || base;
}

async function collectAudioFiles(dir: string, out: string[]): Promise<void> {
  let entries: fs.Dirent[];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    // Skip hidden files, macOS AppleDouble resource forks (._*), and node_modules
    if (
      entry.name.startsWith('.') ||
      entry.name.startsWith('._') ||
      entry.name === 'node_modules'
    ) {
      continue;
    }

    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectAudioFiles(fullPath, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (AUDIO_EXTENSIONS.has(ext)) {
        out.push(fullPath);
      }
    }
  }
}

export async function scanLocalLibrary(
  db: DatabaseSync,
  coversDir: string,
  options: { force?: boolean } = {},
): Promise<ScanResult> {
  const startedAt = Date.now();
  const force = Boolean(options.force);

  const roots = db
    .prepare('SELECT id, abs_path, label, created_at FROM library_roots')
    .all() as unknown as LibraryRootRow[];

  const existingTracks = db
    .prepare('SELECT id, root_id, relative_path, mtime_ms, file_size, album_id FROM tracks')
    .all() as unknown as Pick<
    TrackRow,
    'id' | 'root_id' | 'relative_path' | 'mtime_ms' | 'file_size' | 'album_id'
  >[];

  const existingByKey = new Map<string, (typeof existingTracks)[number]>();
  for (const row of existingTracks) {
    existingByKey.set(`${row.root_id}::${row.relative_path}`, row);
  }

  const seenKeys = new Set<string>();
  const touchedAlbumIds = new Set<string>();
  const dirCoverCache = new Map<string, { hash: string; ext: string } | null>();

  let added = 0;
  let updated = 0;
  let skipped = 0;

  const upsertAlbumStmt = db.prepare(`
    INSERT INTO albums (id, source, title, artist, year, cover_hash, cover_ext, updated_at)
    VALUES (?, 'local', ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      artist = excluded.artist,
      year = COALESCE(excluded.year, albums.year),
      cover_hash = COALESCE(excluded.cover_hash, albums.cover_hash),
      cover_ext = COALESCE(excluded.cover_ext, albums.cover_ext),
      updated_at = excluded.updated_at
  `);

  const upsertTrackStmt = db.prepare(`
    INSERT INTO tracks (
      id, album_id, root_id, relative_path, mtime_ms, file_size,
      title, artist, track_no, side, duration, format, lossless,
      sample_rate, bit_depth, bitrate, needs_transcode
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'A', ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      album_id = excluded.album_id,
      mtime_ms = excluded.mtime_ms,
      file_size = excluded.file_size,
      title = excluded.title,
      artist = excluded.artist,
      track_no = excluded.track_no,
      duration = excluded.duration,
      format = excluded.format,
      lossless = excluded.lossless,
      sample_rate = excluded.sample_rate,
      bit_depth = excluded.bit_depth,
      bitrate = excluded.bitrate,
      needs_transcode = excluded.needs_transcode
  `);

  for (const root of roots) {
    if (!fs.existsSync(root.abs_path)) {
      continue;
    }

    const audioFiles: string[] = [];
    await collectAudioFiles(root.abs_path, audioFiles);

    for (const fileAbs of audioFiles) {
      const relPosix = toPosixRelative(root.abs_path, fileAbs);
      const key = `${root.id}::${relPosix}`;
      seenKeys.add(key);

      let stat: fs.Stats;
      try {
        stat = await fsp.stat(fileAbs);
      } catch {
        continue;
      }

      const mtimeMs = Math.round(stat.mtimeMs);
      const fileSize = stat.size;
      const existing = existingByKey.get(key);

      if (!force && existing && existing.mtime_ms === mtimeMs && existing.file_size === fileSize) {
        skipped++;
        continue;
      }

      try {
        const metadata = await parseFile(fileAbs, { duration: true });
        const { common, format: metaFormat } = metadata;

        const parentDir = path.dirname(fileAbs);
        const parentFolderName = path.basename(parentDir) || root.label;
        const fileName = path.basename(fileAbs);
        const ext = path.extname(fileName);

        // Tagless WAV/DAW fallback: group by parent folder name
        const hasAlbumTag = Boolean(common.album && common.album.trim().length > 0);
        const albumTitle = hasAlbumTag ? common.album!.trim() : parentFolderName;
        const albumArtist =
          common.albumartist?.trim() ||
          common.artist?.trim() ||
          (hasAlbumTag ? 'Unknown Artist' : 'Studio / Local Pressing');

        // Include parentDir hash when tagless so distinct folders with same name don't collide
        const albumIdentity = hasAlbumTag
          ? `local:tag:${albumArtist.toLowerCase()}::${albumTitle.toLowerCase()}`
          : `local:folder:${root.id}::${toPosixRelative(root.abs_path, parentDir).toLowerCase()}`;
        const albumId = `local:${sha1(albumIdentity).slice(0, 16)}`;

        const trackId = `local:${sha1(key).slice(0, 20)}`;
        const trackTitle = common.title?.trim() || cleanTrackTitleFromFilename(fileName);
        const trackArtist = common.artist?.trim() || albumArtist;
        const trackNo = common.track?.no ?? parseLeadingTrackNo(fileName);
        const duration = Number.isFinite(metaFormat.duration) ? metaFormat.duration! : 0;

        const { format, lossless, needsTranscode } = detectFormat(
          ext,
          metaFormat.codec,
          metaFormat.lossless,
        );

        const sampleRate = metaFormat.sampleRate ? Math.round(metaFormat.sampleRate) : null;
        const bitDepth = metaFormat.bitsPerSample ? Math.round(metaFormat.bitsPerSample) : null;
        const bitrate = metaFormat.bitrate ? Math.round(metaFormat.bitrate / 1000) : null;

        // Extract embedded cover art first, then fall back to folder cover.{jpg,png,webp}
        let coverInfo: { hash: string; ext: string } | null = null;
        const embeddedPic = common.picture?.[0];
        if (embeddedPic && embeddedPic.data && embeddedPic.data.length > 0) {
          const imgExt = inferImageExt(embeddedPic.format);
          coverInfo = await cacheCoverBuffer(coversDir, embeddedPic.data, imgExt);
        } else {
          coverInfo = await findFolderCover(parentDir, coversDir, dirCoverCache);
        }

        const now = Date.now();
        upsertAlbumStmt.run(
          albumId,
          albumTitle,
          albumArtist,
          common.year ?? null,
          coverInfo?.hash ?? null,
          coverInfo?.ext ?? null,
          now,
        );

        upsertTrackStmt.run(
          trackId,
          albumId,
          root.id,
          relPosix,
          mtimeMs,
          fileSize,
          trackTitle,
          trackArtist,
          trackNo,
          duration,
          format,
          lossless ? 1 : 0,
          sampleRate,
          bitDepth,
          bitrate,
          needsTranscode ? 1 : 0,
        );

        touchedAlbumIds.add(albumId);
        if (existing) {
          if (existing.album_id !== albumId) {
            touchedAlbumIds.add(existing.album_id);
          }
          updated++;
        } else {
          added++;
        }
      } catch (err) {
        console.warn(`[scanner] Failed to parse ${fileAbs}:`, err instanceof Error ? err.message : err);
      }
    }
  }

  // Remove stale tracks that no longer exist on disk
  let removed = 0;
  const deleteTrackStmt = db.prepare('DELETE FROM tracks WHERE id = ?');
  for (const [key, row] of existingByKey.entries()) {
    if (!seenKeys.has(key)) {
      deleteTrackStmt.run(row.id);
      touchedAlbumIds.add(row.album_id);
      removed++;
    }
  }

  // Remove empty albums
  db.exec(`DELETE FROM albums WHERE source = 'local' AND id NOT IN (SELECT DISTINCT album_id FROM tracks)`);

  // Recompute Side A / Side B splits for all affected albums
  const getAlbumTracksStmt = db.prepare(
    'SELECT id, track_no, duration FROM tracks WHERE album_id = ? ORDER BY track_no ASC, relative_path ASC',
  );
  const updateTrackSideStmt = db.prepare('UPDATE tracks SET side = ? WHERE id = ?');

  for (const albumId of touchedAlbumIds) {
    const albumTracks = getAlbumTracksStmt.all(albumId) as unknown as Array<{
      id: string;
      track_no: number;
      duration: number;
    }>;
    if (albumTracks.length === 0) continue;

    const sideMap = assignVinylSides(
      albumTracks.map((t, idx) => ({
        id: t.id,
        trackNo: t.track_no > 0 ? t.track_no : idx + 1,
        duration: t.duration,
      })),
    );

    for (const [trackId, side] of sideMap.entries()) {
      updateTrackSideStmt.run(side, trackId);
    }
  }

  return {
    added,
    updated,
    removed,
    skipped,
    durationMs: Date.now() - startedAt,
  };
}
