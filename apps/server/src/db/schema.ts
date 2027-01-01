export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS library_roots (
  id TEXT PRIMARY KEY,
  abs_path TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS albums (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'local',
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  year INTEGER,
  cover_hash TEXT,
  cover_ext TEXT,
  dominant_color TEXT,
  vinyl_color TEXT DEFAULT '#111113',
  catalog_number TEXT,
  record_label TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tracks (
  id TEXT PRIMARY KEY,
  album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  root_id TEXT NOT NULL REFERENCES library_roots(id) ON DELETE CASCADE,
  relative_path TEXT NOT NULL,
  mtime_ms INTEGER NOT NULL,
  file_size INTEGER NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  track_no INTEGER NOT NULL DEFAULT 0,
  side TEXT NOT NULL DEFAULT 'A',
  duration REAL NOT NULL,
  format TEXT NOT NULL,
  lossless INTEGER NOT NULL,
  sample_rate INTEGER,
  bit_depth INTEGER,
  bitrate INTEGER,
  needs_transcode INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tracks_root_rel
  ON tracks(root_id, relative_path);

CREATE INDEX IF NOT EXISTS idx_tracks_album_side
  ON tracks(album_id, side, track_no);

CREATE TABLE IF NOT EXISTS netease_albums (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  year INTEGER,
  cover_url TEXT,
  dominant_color TEXT,
  vinyl_color TEXT DEFAULT '#111113',
  catalog_number TEXT,
  record_label TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS netease_tracks (
  id TEXT PRIMARY KEY,
  song_id TEXT NOT NULL,
  album_id TEXT NOT NULL REFERENCES netease_albums(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  track_no INTEGER NOT NULL DEFAULT 0,
  side TEXT NOT NULL DEFAULT 'A',
  duration REAL NOT NULL,
  format TEXT NOT NULL DEFAULT 'FLAC',
  lossless INTEGER NOT NULL DEFAULT 1,
  sample_rate INTEGER,
  bit_depth INTEGER,
  bitrate INTEGER,
  is_trial INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_ncm_tracks_album_side
  ON netease_tracks(album_id, side, track_no);
`;
