import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createDatabase } from '../apps/server/src/db/client.ts';
import { LibraryRepository } from '../apps/server/src/db/repository.ts';
import { assignVinylSides } from '../apps/server/src/scanner/sideSplitter.ts';
import { parseSingleRange } from '../apps/server/src/utils/range.ts';
import {
  TONEARM_INNER_DEG,
  TONEARM_OUTER_DEG,
  computeGrooveBands,
  dbfsToNormalizedVU,
  playbackToTonearmAngle,
  stepCriticallyDampedVU,
  tonearmAngleToPlayback,
} from '../apps/web/src/utils/turntableMath.ts';

describe('HTTP 206 Range parser', () => {
  it('parses standard explicit byte ranges', () => {
    assert.deepEqual(parseSingleRange('bytes=0-1023', 4096), { start: 0, end: 1023 });
  });

  it('clamps open-ended ranges to fileSize - 1', () => {
    assert.deepEqual(parseSingleRange('bytes=1024-', 4096), { start: 1024, end: 4095 });
  });

  it('parses suffix byte ranges', () => {
    assert.deepEqual(parseSingleRange('bytes=-512', 4096), { start: 3584, end: 4095 });
  });

  it('rejects out-of-bounds and malformed ranges with invalid (416)', () => {
    assert.equal(parseSingleRange('bytes=5000-6000', 4096), 'invalid');
    assert.equal(parseSingleRange('bytes=100-50', 4096), 'invalid');
    assert.equal(parseSingleRange('items=0-10', 4096), 'invalid');
  });
});

describe('Vinyl Side A / Side B splitter', () => {
  it('keeps short albums (<= 22 min) strictly on Side A', () => {
    const sides = assignVinylSides([
      { id: 't1', trackNo: 1, duration: 300 },
      { id: 't2', trackNo: 2, duration: 320 },
      { id: 't3', trackNo: 3, duration: 280 },
    ]);
    assert.equal(sides.get('t1'), 'A');
    assert.equal(sides.get('t2'), 'A');
    assert.equal(sides.get('t3'), 'A');
  });

  it('splits albums > 22 min near the midpoint without breaking tracks', () => {
    const sides = assignVinylSides([
      { id: 't1', trackNo: 1, duration: 400 },
      { id: 't2', trackNo: 2, duration: 410 },
      { id: 't3', trackNo: 3, duration: 390 },
      { id: 't4', trackNo: 4, duration: 420 },
    ]);
    assert.equal(sides.get('t1'), 'A');
    assert.equal(sides.get('t2'), 'A');
    assert.equal(sides.get('t3'), 'B');
    assert.equal(sides.get('t4'), 'B');
  });
});

describe('node:sqlite WAL database & portable LibraryRepository', () => {
  it('persists roots, albums, tracks with POSIX relative_path and resolves native paths cleanly', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vinyl-test-'));
    try {
      const dbPath = path.join(tmpDir, 'test.sqlite');
      const db = createDatabase(dbPath);
      const repo = new LibraryRepository(db);

      const musicRoot = path.join(tmpDir, 'Music');
      fs.mkdirSync(musicRoot, { recursive: true });
      const root = repo.addRoot(musicRoot, 'Lossless');
      assert.equal(repo.listRoots().length, 1);

      db.prepare(
        `INSERT INTO albums (id, source, title, artist, year, updated_at)
         VALUES ('local:alb1', 'local', 'Kind of Blue', 'Miles Davis', 1959, ?)`,
      ).run(Date.now());

      db.prepare(
        `INSERT INTO tracks (
          id, album_id, root_id, relative_path, mtime_ms, file_size,
          title, artist, track_no, side, duration, format, lossless,
          sample_rate, bit_depth, bitrate, needs_transcode
        ) VALUES (
          'local:trk1', 'local:alb1', ?, 'Jazz/01 So What.flac', 1000, 123456,
          'So What', 'Miles Davis', 1, 'A', 562, 'FLAC', 1,
          96000, 24, 3200, 0
        )`,
      ).run(root.id);

      const albums = repo.listAlbums({ q: 'miles' });
      assert.equal(albums.length, 1);
      assert.equal(albums[0]?.tracks[0]?.quality.tierLabel, 'Hi-Res 24bit / 96kHz FLAC');

      const resolved = repo.getTrackWithRoot('local:trk1');
      assert.ok(resolved);
      assert.equal(resolved.absFilePath, path.resolve(musicRoot, 'Jazz', '01 So What.flac'));

      const updated = repo.updateAlbumPressing('local:alb1', { vinylColor: '#4c2c14' });
      assert.equal(updated?.pressing?.vinylColor, '#4c2c14');

      db.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Turntable groove geometry & IEC 60268-17 VU ballistics', () => {
  const sampleTracks = [
    {
      id: 'local:1',
      albumId: 'local:a',
      source: 'local' as const,
      title: 'Track 1',
      artist: 'Artist',
      trackNo: 1,
      side: 'A' as const,
      duration: 200,
      quality: { format: 'FLAC' as const, lossless: true, tierLabel: 'Lossless FLAC' },
    },
    {
      id: 'local:2',
      albumId: 'local:a',
      source: 'local' as const,
      title: 'Track 2',
      artist: 'Artist',
      trackNo: 2,
      side: 'A' as const,
      duration: 200,
      quality: { format: 'FLAC' as const, lossless: true, tierLabel: 'Lossless FLAC' },
    },
  ];

  it('round-trips playback timestamp to tonearm angle and back accurately', () => {
    const bands = computeGrooveBands(sampleTracks);
    assert.equal(bands.length, 2);
    assert.equal(bands[0]!.startAngleDeg, TONEARM_OUTER_DEG);
    assert.ok(Math.abs(bands[1]!.endAngleDeg - TONEARM_INNER_DEG) < 0.001);

    const midTrack2Angle = playbackToTonearmAngle(bands, 1, 100);
    const resolved = tonearmAngleToPlayback(bands, midTrack2Angle);
    assert.ok(resolved);
    assert.equal(resolved.trackIndex, 1);
    assert.ok(Math.abs(resolved.seekSeconds - 100) < 0.5);
  });

  it('converges critically-damped VU step response smoothly without overshoot', () => {
    const target = dbfsToNormalizedVU(-14); // 0 VU
    let x = 0;
    let v = 0;
    for (let i = 0; i < 60; i++) {
      const next = stepCriticallyDampedVU(x, v, target, 1 / 60);
      x = next.x;
      v = next.v;
      assert.ok(x <= target + 1e-6, `Expected no overshoot, got ${x} > ${target}`);
    }
    assert.ok(Math.abs(x - target) < 0.01);
  });
});
