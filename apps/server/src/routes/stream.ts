import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { LibraryRepository } from '../db/repository.js';
import { detectFfmpeg } from '../utils/ffmpeg.js';
import { parseSingleRange } from '../utils/range.js';

const AUDIO_MIME_BY_EXT: Record<string, string> = {
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff',
};

export function registerStreamRoutes(
  app: FastifyInstance,
  deps: { repo: LibraryRepository },
): void {
  const { repo } = deps;

  const handleLocalStream = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) => {
    const found = repo.getTrackWithRoot(request.params.id);
    if (!found) {
      return reply.code(404).send({ error: 'Track not found' });
    }

    const { row, absFilePath } = found;
    if (!fs.existsSync(absFilePath)) {
      return reply.code(404).send({ error: 'Audio file missing from disk' });
    }

    // Always expose CORS for Web Audio AnalyserNode crossOrigin="anonymous"
    reply.header('Access-Control-Allow-Origin', '*');
    reply.header('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Range, Content-Length');

    const ext = path.extname(absFilePath).toLowerCase();
    const ffmpeg = detectFfmpeg();
    const isStockElectronIncompatible =
      row.needs_transcode === 1 ||
      ((row.format === 'AAC' || ext === '.m4a' || ext === '.aac') && ffmpeg.available);

    // On-demand lossless ALAC/AIFF (and AAC/M4A in stock Electron) -> FLAC transcode
    if (isStockElectronIncompatible) {
      if (!ffmpeg.available) {
        return reply.code(503).send({
          error:
            'This track uses ALAC/AIFF and requires ffmpeg for lossless browser transcoding. Install ffmpeg (macOS: brew install ffmpeg).',
        });
      }

      if (request.method === 'HEAD') {
        reply.header('Content-Type', 'audio/flac');
        reply.header('Accept-Ranges', 'none');
        return reply.code(200).send();
      }

      const proc = spawn(
        ffmpeg.binaryPath,
        ['-v', 'error', '-i', absFilePath, '-vn', '-c:a', 'flac', '-f', 'flac', 'pipe:1'],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );

      reply.raw.on('close', () => {
        if (!reply.raw.writableEnded && !proc.killed) {
          proc.kill('SIGTERM');
        }
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        const msg = chunk.toString().trim();
        if (msg) {
          app.log.warn(`[ffmpeg] ${msg}`);
        }
      });

      reply.header('Content-Type', 'audio/flac');
      reply.header('Cache-Control', 'no-store');
      return reply.code(200).send(proc.stdout);
    }

    const stat = fs.statSync(absFilePath);
    const fileSize = stat.size;
    const contentType = AUDIO_MIME_BY_EXT[ext] || 'application/octet-stream';
    const rangeHeader = request.headers.range;

    reply.header('Accept-Ranges', 'bytes');
    reply.header('Cache-Control', 'no-cache');

    if (rangeHeader) {
      const parsed = parseSingleRange(rangeHeader, fileSize);
      if (parsed === 'invalid') {
        reply.header('Content-Range', `bytes */${fileSize}`);
        return reply.code(416).send({ error: 'Requested Range Not Satisfiable' });
      }

      const { start, end } = parsed;
      const chunkSize = end - start + 1;

      reply
        .code(206)
        .header('Content-Type', contentType)
        .header('Content-Range', `bytes ${start}-${end}/${fileSize}`)
        .header('Content-Length', String(chunkSize));

      if (request.method === 'HEAD') {
        return reply.send();
      }

      return reply.send(fs.createReadStream(absFilePath, { start, end }));
    }

    reply
      .code(200)
      .header('Content-Type', contentType)
      .header('Content-Length', String(fileSize));
    if (request.method === 'HEAD') {
      return reply.send();
    }

    return reply.send(fs.createReadStream(absFilePath));
  };

  // Fastify 5 automatically exposes a matching HEAD route for app.get (exposeHeadRoutes: true)
  app.get('/api/stream/local/:id', handleLocalStream);
}
