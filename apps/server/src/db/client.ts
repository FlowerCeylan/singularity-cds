import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL } from './schema.ts';

export function createDatabase(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA_SQL);
  return db;
}

export interface LibraryRootRow {
  id: string;
  abs_path: string;
  label: string;
  created_at: number;
}

export interface AlbumRow {
  id: string;
  source: string;
  title: string;
  artist: string;
  year: number | null;
  cover_hash: string | null;
  cover_ext: string | null;
  dominant_color: string | null;
  vinyl_color: string | null;
  catalog_number: string | null;
  record_label: string | null;
  updated_at: number;
}

export interface TrackRow {
  id: string;
  album_id: string;
  root_id: string;
  relative_path: string;
  mtime_ms: number;
  file_size: number;
  title: string;
  artist: string;
  track_no: number;
  side: string;
  duration: number;
  format: string;
  lossless: number;
  sample_rate: number | null;
  bit_depth: number | null;
  bitrate: number | null;
  needs_transcode: number;
}

export interface TrackWithRootRow extends TrackRow {
  root_abs_path: string;
}

export interface NeteaseAlbumRow {
  id: string;
  title: string;
  artist: string;
  year: number | null;
  cover_url: string | null;
  dominant_color: string | null;
  vinyl_color: string | null;
  catalog_number: string | null;
  record_label: string | null;
  updated_at: number;
}

export interface NeteaseTrackRow {
  id: string;
  song_id: string;
  album_id: string;
  title: string;
  artist: string;
  track_no: number;
  side: string;
  duration: number;
  format: string;
  lossless: number;
  sample_rate: number | null;
  bit_depth: number | null;
  bitrate: number | null;
  is_trial: number;
}

