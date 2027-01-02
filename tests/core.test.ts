import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createDatabase } from '../apps/server/src/db/client.ts';
import { LibraryRepository } from '../apps/server/src/db/repository.ts';
import {
  extractNeteaseSongId,
  pressPlaylistIntoVinylDiscs,
  resolveAudioMimeType,
  sanitizeNeteaseCookie,
} from '../apps/server/src/adapters/netease/discPressing.ts';
import { assignVinylSides } from '../apps/server/src/scanner/sideSplitter.ts';
import { parseSingleRange } from '../apps/server/src/utils/range.ts';
import {
  TONEARM_INNER_DEG,
  TONEARM_OUTER_DEG,
  computeGrooveBands,
  computeVinylWarpHeight,
  dbfsToNormalizedVU,
  playbackToTonearmAngle,
  radialFractionToPlayback,
  snapPitchWithCenterDetent,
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

  it('snaps pitch fader into 0.0% Quartz center detent and bounds 180g vinyl micro-warp', () => {
    assert.deepEqual(snapPitchWithCenterDetent(0.18), { value: 0, snappedToZero: true });
    assert.deepEqual(snapPitchWithCenterDetent(-0.22), { value: 0, snappedToZero: true });
    assert.deepEqual(snapPitchWithCenterDetent(3.44), { value: 3.4, snappedToZero: false });
    assert.deepEqual(snapPitchWithCenterDetent(12), { value: 8, snappedToZero: false });

    for (let angle = 0; angle < Math.PI * 2; angle += 0.3) {
      const h = computeVinylWarpHeight(angle, 0.72, 0.005);
      assert.ok(Math.abs(h) <= 0.00501, `Expected warp height within amplitude, got ${h}`);
    }
  });
});

describe('NetEase VIP playlist vinyl pressing & SQLite unification', () => {
  it('splits long playlists (>12 tracks or >44 min) into Disc 1 / Disc 2 with Side A/B', () => {
    const raw = Array.from({ length: 16 }, (_, i) => ({
      songId: String(1000 + i),
      title: `Song ${i + 1}`,
      artist: 'NCM Artist',
      durationSec: 210, // 3.5 min each -> 12 tracks = 42 min (Disc 1), 4 tracks = 14 min (Disc 2)
    }));

    const discs = pressPlaylistIntoVinylDiscs(raw);
    assert.equal(discs.length, 2);
    assert.equal(discs[0]!.tracks.length, 12);
    assert.equal(discs[1]!.tracks.length, 4);
    assert.ok(discs[0]!.tracks.some((t) => t.side === 'B'));
    assert.ok(discs[1]!.tracks.every((t) => t.side === 'A'));
  });

  it('persists synced NetEase records in node:sqlite and preserves custom wax color across re-syncs', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vinyl-ncm-test-'));
    try {
      const db = createDatabase(path.join(tmpDir, 'ncm.sqlite'));
      const repo = new LibraryRepository(db);

      repo.replaceNeteaseLibrary([
        {
          id: 'ncm:pl:999',
          title: '我喜欢的音乐',
          artist: 'VIP User',
          coverUrl: 'https://p1.music.126.net/demo.jpg',
          tracks: [
            {
              id: 'ncm:12345',
              songId: '12345',
              title: 'Blue in Green',
              artist: 'Miles Davis',
              trackNo: 1,
              side: 'A',
              duration: 337,
              format: 'FLAC',
              lossless: true,
              sampleRate: 96000,
              bitDepth: 24,
              bitrate: 2400,
            },
          ],
        },
      ]);

      const ncmAlbums = repo.listAlbums({ source: 'netease' });
      assert.equal(ncmAlbums.length, 1);
      assert.equal(ncmAlbums[0]!.source, 'netease');
      assert.ok(ncmAlbums[0]!.coverUrl?.startsWith('/api/netease/cover?url='));

      repo.updateAlbumPressing('ncm:pl:999', { vinylColor: '#4f1219' });
      repo.updateNeteaseTrackStreamInfo('12345', {
        format: 'FLAC',
        lossless: true,
        sampleRate: 96000,
        bitDepth: 24,
        bitrate: 2800,
        isTrial: true,
      });

      const afterTrial = repo.getAlbumById('ncm:pl:999');
      assert.equal(afterTrial?.pressing?.vinylColor, '#4f1219');
      assert.equal(afterTrial?.tracks[0]?.isTrial, true);

      // Re-sync should preserve custom vinyl wax color
      repo.replaceNeteaseLibrary([
        {
          id: 'ncm:pl:999',
          title: '我喜欢的音乐',
          artist: 'VIP User',
          coverUrl: 'https://p1.music.126.net/demo.jpg',
          tracks: [
            {
              id: 'ncm:12345',
              songId: '12345',
              title: 'Blue in Green',
              artist: 'Miles Davis',
              trackNo: 1,
              side: 'A',
              duration: 337,
              format: 'FLAC',
              lossless: true,
            },
          ],
        },
      ]);

      assert.equal(repo.getAlbumById('ncm:pl:999')?.pressing?.vinylColor, '#4f1219');
      db.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('maps 3D vinyl radial groove fractions directly onto track timestamps', () => {
    const bands = computeGrooveBands([
      {
        id: 'ncm:1',
        albumId: 'ncm:pl:1',
        source: 'netease',
        title: 'Opening',
        artist: 'Artist',
        trackNo: 1,
        side: 'A',
        duration: 180,
        quality: { format: 'FLAC', lossless: true, tierLabel: 'SQ FLAC' },
      },
      {
        id: 'ncm:2',
        albumId: 'ncm:pl:1',
        source: 'netease',
        title: 'Finale',
        artist: 'Artist',
        trackNo: 2,
        side: 'A',
        duration: 180,
        quality: { format: 'FLAC', lossless: true, tierLabel: 'SQ FLAC' },
      },
    ]);

    const outer = radialFractionToPlayback(bands, 0.1);
    const inner = radialFractionToPlayback(bands, 0.85);
    assert.equal(outer?.trackIndex, 0);
    assert.equal(inner?.trackIndex, 1);
  });
});

describe('NetEase duplicate song across multiple playlists regression', () => {
  it('allows the same NetEase songId across multiple playlists/albums and extracts raw songId cleanly', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vinyl-ncm-dup-'));
    try {
      const db = createDatabase(path.join(tmpDir, 'dup.sqlite'));
      const repo = new LibraryRepository(db);

      const saved = repo.replaceNeteaseLibrary([
        {
          id: 'ncm:pl:101',
          title: '我喜欢的音乐',
          artist: 'User',
          tracks: [
            {
              id: 'ncm:pl:101:t1:555666',
              songId: '555666',
              title: 'Shared Song',
              artist: 'Artist A',
              trackNo: 1,
              side: 'A',
              duration: 240,
              format: 'FLAC',
              lossless: true,
            },
          ],
        },
        {
          id: 'ncm:pl:202',
          title: '深夜爵士',
          artist: 'User',
          tracks: [
            {
              id: 'ncm:pl:202:t1:555666',
              songId: '555666',
              title: 'Shared Song',
              artist: 'Artist A',
              trackNo: 1,
              side: 'A',
              duration: 240,
              format: 'FLAC',
              lossless: true,
            },
          ],
        },
      ]);

      assert.equal(saved.albums, 2);
      assert.equal(saved.tracks, 2);
      assert.equal(extractNeteaseSongId('ncm:pl:101:t1:555666'), '555666');
      assert.equal(extractNeteaseSongId('ncm:pl:101:d2:t8:555666'), '555666');
      assert.equal(extractNeteaseSongId('ncm:555666'), '555666');
      assert.equal(extractNeteaseSongId('555666'), '555666');
      assert.equal(extractNeteaseSongId('invalid-id'), null);
      db.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('NetEase cookie sanitization & audio MIME normalization', () => {
  it('strips Set-Cookie metadata attributes and appends os=pc', () => {
    const dirtyQrCookie =
      'MUSIC_U=abc123token; Max-Age=1296000; Expires=Fri, 15 Jan 2027 00:00:00 GMT; Path=/; HTTPOnly;; __csrf=csrf999; Path=/; SameSite=Lax';
    assert.equal(
      sanitizeNeteaseCookie(dirtyQrCookie),
      'MUSIC_U=abc123token; __csrf=csrf999; os=pc',
    );
    assert.equal(sanitizeNeteaseCookie('bare_music_u_value'), 'MUSIC_U=bare_music_u_value; os=pc');
  });

  it('never passes application/octet-stream to Electron HTMLAudioElement', () => {
    assert.equal(
      resolveAudioMimeType('FLAC', 'http://m701.music.126.net/abc.flac', 'application/octet-stream'),
      'audio/flac',
    );
    assert.equal(
      resolveAudioMimeType('MP3', 'http://m8.music.126.net/abc.mp3', 'binary/octet-stream'),
      'audio/mpeg',
    );
    assert.equal(
      resolveAudioMimeType('MP3', 'http://m8.music.126.net/abc.mp3', 'audio/mpeg; charset=utf-8'),
      'audio/mpeg',
    );
  });
});
