import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { detectFfmpeg } from '../apps/server/src/utils/ffmpeg.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const SERVER_ENTRY = path.join(REPO_ROOT, 'apps', 'server', 'dist', 'index.js');

/**
 * Generates a valid 1-second 44.1kHz 16-bit stereo PCM WAV buffer (440 Hz sine wave).
 */
function createTestWavBuffer(durationSec = 1): Buffer {
  const sampleRate = 44100;
  const numChannels = 2;
  const bitsPerSample = 16;
  const numSamples = sampleRate * durationSec;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 12000);
    const offset = 44 + i * blockAlign;
    buf.writeInt16LE(sample, offset);
    buf.writeInt16LE(sample, offset + 2);
  }
  return buf;
}

// Valid 1x1 PNG binary
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function startCompiledServer(dataDir: string): Promise<{
  baseUrl: string;
  stop: () => Promise<void>;
}> {
  assert.ok(
    fs.existsSync(SERVER_ENTRY),
    `Expected compiled server at ${SERVER_ENTRY}. Run "pnpm build" first.`,
  );

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_ENTRY], {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        PORT: '0',
        HOST: '127.0.0.1',
        VINYL_DATA_DIR: dataDir,
        LOG_LEVEL: 'error',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let settled = false;
    let stdoutBuf = '';
    let stderrBuf = '';

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGTERM');
        reject(new Error(`Server startup timeout.\nSTDERR:\n${stderrBuf}`));
      }
    }, 15000);

    const stop = async () => {
      if (child.exitCode === null && !child.killed) {
        child.kill('SIGTERM');
        await new Promise<void>((done) => {
          const force = setTimeout(() => {
            try {
              child.kill('SIGKILL');
            } catch {
              // ignore
            }
            done();
          }, 3000);
          child.once('exit', () => {
            clearTimeout(force);
            done();
          });
        });
      }
    };

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('VINYL_SERVER_READY ')) {
          const baseUrl = trimmed.slice('VINYL_SERVER_READY '.length).trim();
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve({ baseUrl, stop });
          }
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString('utf8');
    });

    child.once('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Server exited early with code ${code}.\nSTDERR:\n${stderrBuf}`));
      }
    });
  });
}

describe('Live Fastify server E2E (cross-platform WAV scan + HTTP 206 Range + CORS)', () => {
  it('scans a tagless WAV folder with cover.png and serves exact 206 Partial Content with CORS', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vinyl-e2e-'));
    const dataDir = path.join(tmpRoot, 'data');
    const musicRoot = path.join(tmpRoot, 'Music');
    const albumDir = path.join(musicRoot, 'Studio Session 2027');
    fs.mkdirSync(albumDir, { recursive: true });

    const wavBytes = createTestWavBuffer(1);
    fs.writeFileSync(path.join(albumDir, '01 - Midnight Tape.wav'), wavBytes);
    fs.writeFileSync(path.join(albumDir, 'cover.png'), TINY_PNG);

    let server: { baseUrl: string; stop: () => Promise<void> } | null = null;
    try {
      server = await startCompiledServer(dataDir);

      // 1. Health check
      const healthRes = await fetch(`${server.baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const health = (await healthRes.json()) as {
        ok: boolean;
        platform: string;
        ffmpegAvailable: boolean;
      };
      assert.equal(health.ok, true);
      assert.equal(health.platform, process.platform);

      // 1b. Security: block cross-origin browser requests to API routes while allowing localhost
      const evilOriginRes = await fetch(`${server.baseUrl}/api/roots`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
        },
        body: JSON.stringify({ absPath: musicRoot, label: 'Blocked' }),
      });
      assert.equal(evilOriginRes.status, 403);

      const evilNeteaseRes = await fetch(`${server.baseUrl}/api/netease/status`, {
        headers: { Origin: 'https://evil.example' },
      });
      assert.equal(evilNeteaseRes.status, 403);

      const localOriginRes = await fetch(`${server.baseUrl}/api/health`, {
        headers: { Origin: 'http://127.0.0.1:5173' },
      });
      assert.equal(localOriginRes.status, 200);
      assert.equal(localOriginRes.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173');

      // 2. Register local root
      const addRootRes = await fetch(`${server.baseUrl}/api/roots`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ absPath: musicRoot, label: 'E2E Music' }),
      });
      assert.equal(addRootRes.status, 201);

      // 3. Scan tagless WAV folder
      const scanRes = await fetch(`${server.baseUrl}/api/library/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: false }),
      });
      assert.equal(scanRes.status, 200);
      const scan = (await scanRes.json()) as { added: number };
      assert.equal(scan.added, 1);

      // 4. Verify unified RecordAlbum output
      const albumsRes = await fetch(`${server.baseUrl}/api/library/albums`);
      assert.equal(albumsRes.status, 200);
      const albums = (await albumsRes.json()) as Array<{
        title: string;
        coverUrl: string | null;
        tracks: Array<{
          id: string;
          title: string;
          quality: { format: string; lossless: boolean; sampleRate?: number; bitDepth?: number };
        }>;
      }>;
      assert.equal(albums.length, 1);
      const album = albums[0]!;
      assert.equal(album.title, 'Studio Session 2027');
      assert.ok(album.coverUrl?.startsWith('/api/covers/'));
      assert.equal(album.tracks.length, 1);
      const track = album.tracks[0]!;
      assert.equal(track.title, 'Midnight Tape');
      assert.equal(track.quality.format, 'WAV');
      assert.equal(track.quality.lossless, true);
      assert.equal(track.quality.sampleRate, 44100);
      assert.equal(track.quality.bitDepth, 16);

      // 5. Verify cached cover art with CORS
      const coverRes = await fetch(`${server.baseUrl}${album.coverUrl}`);
      assert.equal(coverRes.status, 200);
      assert.equal(coverRes.headers.get('access-control-allow-origin'), '*');
      assert.equal(coverRes.headers.get('content-type'), 'image/png');

      // 6. Verify HTTP 206 Partial Content + Content-Range + Accept-Ranges + CORS
      const streamUrl = `${server.baseUrl}/api/stream/local/${encodeURIComponent(track.id)}`;
      const rangeRes = await fetch(streamUrl, {
        headers: { Range: 'bytes=0-1023' },
      });
      assert.equal(rangeRes.status, 206);
      assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
      assert.equal(rangeRes.headers.get('content-range'), `bytes 0-1023/${wavBytes.length}`);
      assert.equal(rangeRes.headers.get('access-control-allow-origin'), '*');
      const chunk = Buffer.from(await rangeRes.arrayBuffer());
      assert.equal(chunk.length, 1024);
      assert.deepEqual(chunk, wavBytes.subarray(0, 1024));

      // 7. Verify HTTP 416 for invalid byte range
      const badRangeRes = await fetch(streamUrl, {
        headers: { Range: 'bytes=99999999-999999999' },
      });
      assert.equal(badRangeRes.status, 416);

      // 8. Verify HEAD request works cleanly on Fastify 5 auto-exposed route
      const headRes = await fetch(streamUrl, { method: 'HEAD' });
      assert.equal(headRes.status, 200);
      assert.equal(headRes.headers.get('accept-ranges'), 'bytes');

      // 9. When ffmpeg is available, verify ALAC (.m4a) cached lossless FLAC transcode honors HTTP 206 Range
      const ffmpeg = detectFfmpeg();
      if (health.ffmpegAvailable && ffmpeg.available) {
        const wavPath = path.join(albumDir, '01 - Midnight Tape.wav');
        const alacPath = path.join(albumDir, '02 - Lossless ALAC.m4a');
        const encode = spawnSync(
          ffmpeg.binaryPath,
          ['-v', 'error', '-y', '-i', wavPath, '-c:a', 'alac', alacPath],
          { stdio: 'pipe', windowsHide: true },
        );
        assert.equal(encode.status, 0, `ffmpeg ALAC fixture generation failed: ${encode.stderr?.toString()}`);

        const rescanRes = await fetch(`${server.baseUrl}/api/library/scan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ force: false }),
        });
        assert.equal(rescanRes.status, 200);
        const rescan = (await rescanRes.json()) as { added: number };
        assert.equal(rescan.added, 1);

        const albumsAfterRes = await fetch(`${server.baseUrl}/api/library/albums`);
        const albumsAfter = (await albumsAfterRes.json()) as Array<{
          tracks: Array<{
            id: string;
            title: string;
            needsTranscode?: boolean;
            quality: { format: string; lossless: boolean };
          }>;
        }>;
        const alacTrack = albumsAfter[0]?.tracks.find((t) => t.title.includes('Lossless ALAC'));
        assert.ok(alacTrack, 'Expected scanned ALAC track');
        assert.equal(alacTrack.quality.format, 'ALAC');
        assert.equal(alacTrack.quality.lossless, true);
        assert.equal(alacTrack.needsTranscode, true);

        const alacStreamUrl = `${server.baseUrl}/api/stream/local/${encodeURIComponent(alacTrack.id)}`;
        const alacRangeRes = await fetch(alacStreamUrl, {
          headers: { Range: 'bytes=0-1023' },
        });
        assert.equal(alacRangeRes.status, 206);
        assert.equal(alacRangeRes.headers.get('content-type'), 'audio/flac');
        assert.equal(alacRangeRes.headers.get('accept-ranges'), 'bytes');
        assert.match(alacRangeRes.headers.get('content-range') || '', /^bytes 0-1023\/\d+$/);
        assert.equal(alacRangeRes.headers.get('access-control-allow-origin'), '*');
        const alacChunk = Buffer.from(await alacRangeRes.arrayBuffer());
        assert.equal(alacChunk.length, 1024);
        assert.equal(alacChunk.subarray(0, 4).toString('ascii'), 'fLaC');
      }
    } catch (err) {
      const raw = err instanceof Error ? `${err.message} | ${err.stack ?? ''}` : String(err);
      const singleLine = raw.replace(/\r?\n/g, ' \\n ').slice(0, 800);
      process.stdout.write(`\n::error title=E2E Server Test Failed::${singleLine}\n`);
      throw err;
    } finally {
      if (server) {
        await server.stop();
      }
      try {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      } catch {
        // Ignore transient Windows file handle release delay
      }
    }
  });
});
