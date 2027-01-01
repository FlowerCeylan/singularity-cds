import crypto from 'node:crypto';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AudioFormat,
  AudioQuality,
  AudioSource,
  LibraryRoot,
  RecordAlbum,
  Track,
  UpdatePressingInput,
} from '@vinyl/shared';
import type {
  AlbumRow,
  LibraryRootRow,
  NeteaseAlbumRow,
  NeteaseTrackRow,
  TrackRow,
  TrackWithRootRow,
} from './client.js';

export interface NeteaseAlbumUpsert {
  id: string;
  title: string;
  artist: string;
  year?: number | null;
  coverUrl?: string | null;
  catalogNumber?: string | null;
  recordLabel?: string | null;
  tracks: Array<{
    id: string;
    songId: string;
    title: string;
    artist: string;
    trackNo: number;
    side: 'A' | 'B';
    duration: number;
    format: AudioFormat;
    lossless: boolean;
    sampleRate?: number | null;
    bitDepth?: number | null;
    bitrate?: number | null;
    isTrial?: boolean;
  }>;
}

function formatTierLabel(params: {
  format: string;
  lossless: number;
  sample_rate: number | null;
  bit_depth: number | null;
  bitrate: number | null;
  needs_transcode?: number;
  is_trial?: number;
}): string {
  const fmt = params.format as AudioFormat;
  const lossless = params.lossless === 1;
  const srKhz = params.sample_rate
    ? Number((params.sample_rate / 1000).toFixed(params.sample_rate % 1000 === 0 ? 0 : 1))
    : null;

  let base: string;
  if (lossless) {
    const isHiRes =
      (params.bit_depth && params.bit_depth >= 24) ||
      (params.sample_rate && params.sample_rate > 48000);
    const prefix = isHiRes ? 'Hi-Res' : 'Lossless';
    const specs: string[] = [];
    if (params.bit_depth) specs.push(`${params.bit_depth}bit`);
    if (srKhz) specs.push(`${srKhz}kHz`);
    const specStr = specs.length > 0 ? `${specs.join(' / ')} ` : '';
    const transcodeNote = params.needs_transcode === 1 ? ' → FLAC' : '';
    base = `${prefix} ${specStr}${fmt}${transcodeNote}`.trim();
  } else {
    const kbps = params.bitrate ? `${params.bitrate}kbps ` : '';
    base = `${kbps}${fmt}`.trim();
  }

  return params.is_trial === 1 ? `${base} (30s 试听)` : base;
}

function mapLocalTrack(row: TrackRow): Track {
  const quality: AudioQuality = {
    format: (row.format as AudioFormat) || 'UNKNOWN',
    lossless: row.lossless === 1,
    sampleRate: row.sample_rate ?? undefined,
    bitDepth: row.bit_depth ?? undefined,
    bitrate: row.bitrate ?? undefined,
    tierLabel: formatTierLabel(row),
  };

  return {
    id: row.id,
    albumId: row.album_id,
    source: 'local',
    title: row.title,
    artist: row.artist,
    trackNo: row.track_no,
    side: row.side === 'B' ? 'B' : 'A',
    duration: row.duration,
    quality,
    needsTranscode: row.needs_transcode === 1,
  };
}

function mapLocalAlbum(row: AlbumRow, tracks: Track[]): RecordAlbum {
  const totalDuration = tracks.reduce((sum, t) => sum + t.duration, 0);
  const hasSideB = tracks.some((t) => t.side === 'B');

  return {
    id: row.id,
    source: (row.source as AudioSource) || 'local',
    title: row.title,
    artist: row.artist,
    year: row.year ?? undefined,
    coverUrl: row.cover_hash ? `/api/covers/${row.cover_hash}` : null,
    totalDuration,
    hasSideB,
    pressing: {
      catalogNumber: row.catalog_number ?? undefined,
      label: row.record_label ?? undefined,
      dominantColor: row.dominant_color ?? undefined,
      vinylColor: row.vinyl_color ?? '#111113',
    },
    tracks,
  };
}

function mapNeteaseTrack(row: NeteaseTrackRow): Track {
  const quality: AudioQuality = {
    format: (row.format as AudioFormat) || 'FLAC',
    lossless: row.lossless === 1,
    sampleRate: row.sample_rate ?? undefined,
    bitDepth: row.bit_depth ?? undefined,
    bitrate: row.bitrate ?? undefined,
    tierLabel: formatTierLabel(row),
  };

  return {
    id: row.id,
    albumId: row.album_id,
    source: 'netease',
    title: row.title,
    artist: row.artist,
    trackNo: row.track_no,
    side: row.side === 'B' ? 'B' : 'A',
    duration: row.duration,
    quality,
    isTrial: row.is_trial === 1,
  };
}

function mapNeteaseAlbum(row: NeteaseAlbumRow, tracks: Track[]): RecordAlbum {
  const totalDuration = tracks.reduce((sum, t) => sum + t.duration, 0);
  const hasSideB = tracks.some((t) => t.side === 'B');

  return {
    id: row.id,
    source: 'netease',
    title: row.title,
    artist: row.artist,
    year: row.year ?? undefined,
    coverUrl: row.cover_url
      ? `/api/netease/cover?url=${encodeURIComponent(row.cover_url)}`
      : null,
    totalDuration,
    hasSideB,
    pressing: {
      catalogNumber: row.catalog_number ?? undefined,
      label: row.record_label ?? 'NetEase Cloud Music',
      dominantColor: row.dominant_color ?? undefined,
      vinylColor: row.vinyl_color ?? '#111113',
    },
    tracks,
  };
}

export class LibraryRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  listRoots(): LibraryRoot[] {
    const rows = this.db
      .prepare('SELECT id, abs_path, label, created_at FROM library_roots ORDER BY created_at DESC')
      .all() as unknown as LibraryRootRow[];

    return rows.map((r) => ({
      id: r.id,
      absPath: r.abs_path,
      label: r.label,
      createdAt: r.created_at,
    }));
  }

  addRoot(absPath: string, label?: string): LibraryRoot {
    const normalized = path.resolve(absPath);
    const existing = this.db
      .prepare('SELECT id, abs_path, label, created_at FROM library_roots WHERE abs_path = ?')
      .get(normalized) as unknown as LibraryRootRow | undefined;

    if (existing) {
      return {
        id: existing.id,
        absPath: existing.abs_path,
        label: existing.label,
        createdAt: existing.created_at,
      };
    }

    const id = `root_${crypto.randomBytes(6).toString('hex')}`;
    const resolvedLabel = label?.trim() || path.basename(normalized) || normalized;
    const createdAt = Date.now();

    this.db
      .prepare('INSERT INTO library_roots (id, abs_path, label, created_at) VALUES (?, ?, ?, ?)')
      .run(id, normalized, resolvedLabel, createdAt);

    return { id, absPath: normalized, label: resolvedLabel, createdAt };
  }

  removeRoot(id: string): boolean {
    const result = this.db.prepare('DELETE FROM library_roots WHERE id = ?').run(id);
    if (result.changes > 0) {
      this.db.exec(
        `DELETE FROM albums WHERE source = 'local' AND id NOT IN (SELECT DISTINCT album_id FROM tracks)`,
      );
      return true;
    }
    return false;
  }

  private listLocalAlbums(q?: string): RecordAlbum[] {
    const clauses: string[] = [];
    const params: string[] = [];

    if (q && q.trim().length > 0) {
      const pattern = `%${q.trim().toLowerCase()}%`;
      clauses.push('(LOWER(title) LIKE ? OR LOWER(artist) LIKE ?)');
      params.push(pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const albumRows = this.db
      .prepare(`SELECT * FROM albums ${whereSql} ORDER BY updated_at DESC, title ASC`)
      .all(...params) as unknown as AlbumRow[];

    if (albumRows.length === 0) return [];

    const allTrackRows = this.db
      .prepare('SELECT * FROM tracks ORDER BY side ASC, track_no ASC, relative_path ASC')
      .all() as unknown as TrackRow[];

    const tracksByAlbum = new Map<string, Track[]>();
    for (const row of allTrackRows) {
      const list = tracksByAlbum.get(row.album_id) ?? [];
      list.push(mapLocalTrack(row));
      tracksByAlbum.set(row.album_id, list);
    }

    return albumRows.map((a) => mapLocalAlbum(a, tracksByAlbum.get(a.id) ?? []));
  }

  private listNeteaseAlbums(q?: string): RecordAlbum[] {
    const clauses: string[] = [];
    const params: string[] = [];

    if (q && q.trim().length > 0) {
      const pattern = `%${q.trim().toLowerCase()}%`;
      clauses.push('(LOWER(title) LIKE ? OR LOWER(artist) LIKE ?)');
      params.push(pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const albumRows = this.db
      .prepare(`SELECT * FROM netease_albums ${whereSql} ORDER BY updated_at DESC, title ASC`)
      .all(...params) as unknown as NeteaseAlbumRow[];

    if (albumRows.length === 0) return [];

    const allTrackRows = this.db
      .prepare('SELECT * FROM netease_tracks ORDER BY side ASC, track_no ASC')
      .all() as unknown as NeteaseTrackRow[];

    const tracksByAlbum = new Map<string, Track[]>();
    for (const row of allTrackRows) {
      const list = tracksByAlbum.get(row.album_id) ?? [];
      list.push(mapNeteaseTrack(row));
      tracksByAlbum.set(row.album_id, list);
    }

    return albumRows.map((a) => mapNeteaseAlbum(a, tracksByAlbum.get(a.id) ?? []));
  }

  listAlbums(filters: { source?: string; q?: string } = {}): RecordAlbum[] {
    const source = filters.source || 'all';
    const result: RecordAlbum[] = [];

    if (source === 'all' || source === 'local') {
      result.push(...this.listLocalAlbums(filters.q));
    }
    if (source === 'all' || source === 'netease') {
      result.push(...this.listNeteaseAlbums(filters.q));
    }

    return result;
  }

  getAlbumById(id: string): RecordAlbum | null {
    if (id.startsWith('ncm:')) {
      const albumRow = this.db
        .prepare('SELECT * FROM netease_albums WHERE id = ?')
        .get(id) as unknown as NeteaseAlbumRow | undefined;
      if (!albumRow) return null;

      const trackRows = this.db
        .prepare('SELECT * FROM netease_tracks WHERE album_id = ? ORDER BY side ASC, track_no ASC')
        .all(id) as unknown as NeteaseTrackRow[];

      return mapNeteaseAlbum(albumRow, trackRows.map(mapNeteaseTrack));
    }

    const albumRow = this.db
      .prepare('SELECT * FROM albums WHERE id = ?')
      .get(id) as unknown as AlbumRow | undefined;

    if (!albumRow) return null;

    const trackRows = this.db
      .prepare(
        'SELECT * FROM tracks WHERE album_id = ? ORDER BY side ASC, track_no ASC, relative_path ASC',
      )
      .all(id) as unknown as TrackRow[];

    return mapLocalAlbum(albumRow, trackRows.map(mapLocalTrack));
  }

  updateAlbumPressing(id: string, input: UpdatePressingInput): RecordAlbum | null {
    const table = id.startsWith('ncm:') ? 'netease_albums' : 'albums';
    const existing = this.db
      .prepare(`SELECT id FROM ${table} WHERE id = ?`)
      .get(id) as unknown as { id: string } | undefined;

    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE ${table} SET
          vinyl_color = COALESCE(?, vinyl_color),
          catalog_number = COALESCE(?, catalog_number),
          record_label = COALESCE(?, record_label),
          dominant_color = COALESCE(?, dominant_color),
          updated_at = ?
        WHERE id = ?`,
      )
      .run(
        input.vinylColor ?? null,
        input.catalogNumber ?? null,
        input.label ?? null,
        input.dominantColor ?? null,
        Date.now(),
        id,
      );

    return this.getAlbumById(id);
  }

  replaceNeteaseLibrary(albums: NeteaseAlbumUpsert[]): { albums: number; tracks: number } {
    // Preserve any user-customized wax vinyl_color across syncs
    const existingColors = new Map<string, string>();
    const colorRows = this.db
      .prepare('SELECT id, vinyl_color FROM netease_albums WHERE vinyl_color IS NOT NULL')
      .all() as unknown as Array<{ id: string; vinyl_color: string }>;
    for (const row of colorRows) {
      existingColors.set(row.id, row.vinyl_color);
    }

    const now = Date.now();
    let trackCount = 0;

    this.db.exec('BEGIN');
    try {
      this.db.exec('DELETE FROM netease_tracks');
      this.db.exec('DELETE FROM netease_albums');

      const insertAlbum = this.db.prepare(`
        INSERT OR REPLACE INTO netease_albums (
          id, title, artist, year, cover_url, vinyl_color, catalog_number, record_label, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const insertTrack = this.db.prepare(`
        INSERT OR REPLACE INTO netease_tracks (
          id, song_id, album_id, title, artist, track_no, side,
          duration, format, lossless, sample_rate, bit_depth, bitrate, is_trial
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (let i = 0; i < albums.length; i++) {
        const alb = albums[i]!;
        const savedColor = existingColors.get(alb.id) ?? '#111113';
        // Descending timestamp preserves synced display order (Favorites first, then playlists & albums)
        insertAlbum.run(
          alb.id,
          alb.title,
          alb.artist,
          alb.year ?? null,
          alb.coverUrl ?? null,
          savedColor,
          alb.catalogNumber ?? null,
          alb.recordLabel ?? 'NetEase Cloud Music',
          now - i,
        );

        for (const t of alb.tracks) {
          insertTrack.run(
            t.id,
            t.songId,
            alb.id,
            t.title,
            t.artist,
            t.trackNo,
            t.side,
            t.duration,
            t.format,
            t.lossless ? 1 : 0,
            t.sampleRate ?? null,
            t.bitDepth ?? null,
            t.bitrate ?? null,
            t.isTrial ? 1 : 0,
          );
          trackCount++;
        }
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return { albums: albums.length, tracks: trackCount };
  }

  clearNeteaseLibrary(): void {
    this.db.exec('DELETE FROM netease_tracks');
    this.db.exec('DELETE FROM netease_albums');
  }

  countNeteaseAlbums(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM netease_albums')
      .get() as unknown as { count: number } | undefined;
    return row?.count ?? 0;
  }

  updateNeteaseTrackStreamInfo(
    songId: string,
    info: {
      format: AudioFormat;
      lossless: boolean;
      sampleRate?: number;
      bitDepth?: number;
      bitrate?: number;
      isTrial: boolean;
    },
  ): void {
    this.db
      .prepare(
        `UPDATE netease_tracks SET
          format = ?,
          lossless = ?,
          sample_rate = COALESCE(?, sample_rate),
          bit_depth = COALESCE(?, bit_depth),
          bitrate = COALESCE(?, bitrate),
          is_trial = ?
        WHERE song_id = ?`,
      )
      .run(
        info.format,
        info.lossless ? 1 : 0,
        info.sampleRate ?? null,
        info.bitDepth ?? null,
        info.bitrate ?? null,
        info.isTrial ? 1 : 0,
        songId,
      );
  }

  getTrackWithRoot(trackId: string): { row: TrackWithRootRow; absFilePath: string } | null {
    const row = this.db
      .prepare(
        `SELECT t.*, r.abs_path AS root_abs_path
         FROM tracks t
         JOIN library_roots r ON r.id = t.root_id
         WHERE t.id = ?`,
      )
      .get(trackId) as unknown as TrackWithRootRow | undefined;

    if (!row) return null;

    // Portable resolution from root_id + POSIX relative_path
    const absFilePath = path.resolve(row.root_abs_path, ...row.relative_path.split('/'));
    return { row, absFilePath };
  }

  findCoverExtByHash(hash: string): string | null {
    const row = this.db
      .prepare('SELECT cover_ext FROM albums WHERE cover_hash = ? LIMIT 1')
      .get(hash) as unknown as { cover_ext: string | null } | undefined;
    return row?.cover_ext ?? null;
  }
}
