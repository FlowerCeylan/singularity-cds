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
import type { AlbumRow, LibraryRootRow, TrackRow, TrackWithRootRow } from '../db/client.js';

function formatTierLabel(row: TrackRow): string {
  const fmt = row.format as AudioFormat;
  const lossless = row.lossless === 1;
  const srKhz = row.sample_rate
    ? Number((row.sample_rate / 1000).toFixed(row.sample_rate % 1000 === 0 ? 0 : 1))
    : null;

  if (lossless) {
    const isHiRes =
      (row.bit_depth && row.bit_depth >= 24) || (row.sample_rate && row.sample_rate > 48000);
    const prefix = isHiRes ? 'Hi-Res' : 'Lossless';
    const specs: string[] = [];
    if (row.bit_depth) specs.push(`${row.bit_depth}bit`);
    if (srKhz) specs.push(`${srKhz}kHz`);
    const specStr = specs.length > 0 ? `${specs.join(' / ')} ` : '';
    const transcodeNote = row.needs_transcode === 1 ? ' → FLAC' : '';
    return `${prefix} ${specStr}${fmt}${transcodeNote}`.trim();
  }

  const kbps = row.bitrate ? `${row.bitrate}kbps ` : '';
  return `${kbps}${fmt}`.trim();
}

function mapTrack(row: TrackRow): Track {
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

function mapAlbum(row: AlbumRow, tracks: Track[]): RecordAlbum {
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

  listAlbums(filters: { source?: string; q?: string } = {}): RecordAlbum[] {
    const clauses: string[] = [];
    const params: string[] = [];

    if (filters.source && filters.source !== 'all') {
      clauses.push('source = ?');
      params.push(filters.source);
    }

    if (filters.q && filters.q.trim().length > 0) {
      const pattern = `%${filters.q.trim().toLowerCase()}%`;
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
      list.push(mapTrack(row));
      tracksByAlbum.set(row.album_id, list);
    }

    return albumRows.map((a) => mapAlbum(a, tracksByAlbum.get(a.id) ?? []));
  }

  getAlbumById(id: string): RecordAlbum | null {
    const albumRow = this.db
      .prepare('SELECT * FROM albums WHERE id = ?')
      .get(id) as unknown as AlbumRow | undefined;

    if (!albumRow) return null;

    const trackRows = this.db
      .prepare(
        'SELECT * FROM tracks WHERE album_id = ? ORDER BY side ASC, track_no ASC, relative_path ASC',
      )
      .all(id) as unknown as TrackRow[];

    return mapAlbum(albumRow, trackRows.map(mapTrack));
  }

  updateAlbumPressing(id: string, input: UpdatePressingInput): RecordAlbum | null {
    const existing = this.db
      .prepare('SELECT * FROM albums WHERE id = ?')
      .get(id) as unknown as AlbumRow | undefined;

    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE albums SET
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
