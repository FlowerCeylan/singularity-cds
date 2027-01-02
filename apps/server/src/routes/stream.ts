import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ServerConfig } from '../config.js';
import type { LibraryRepository } from '../db/repository.js';
import { detectFfmpeg } from '../utils/ffmpeg.js';
import { parseSingleRange } from '../utils/range.js';
import { ensureLosslessFlacCache } from '../utils/transcodeCache.js';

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

function serveFileWithRange(
  request: FastifyRequest,
  reply: FastifyReply,
  filePath: string,
  contentType: string,
) {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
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

    return reply.send(fs.createReadStream(filePath, { start, end }));
  }

  reply
    .code(200)
    .header('Content-Type', contentType)
    .header('Content-Length', String(fileSize));
  if (request.method === 'HEAD') {
    return reply.send();
  }

  return reply.send(fs.createReadStream(filePath));
}

export function registerStreamRoutes(
  app: FastifyInstance,
  deps: { config: ServerConfig; repo: LibraryRepository },
): void {
  const { config, repo } = deps;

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

    // On-demand disk-cached lossless ALAC/AIFF (and AAC/M4A in stock Electron) -> FLAC
    // Caching to disk enables exact HTTP 206 Partial Content & vinyl needle-drop seeking.
    if (isStockElectronIncompatible) {
      if (!ffmpeg.available) {
        return reply.code(503).send({
          error:
            'This track uses ALAC/AIFF and requires ffmpeg for lossless browser transcoding. Install ffmpeg (macOS: brew install ffmpeg).',
        });
      }

      try {
        const cachedFlacPath = await ensureLosslessFlacCache({
          cacheDir: config.transcodeCacheDir,
          ffmpegPath: ffmpeg.binaryPath,
          sourcePath: absFilePath,
          cacheKeyInput: `${row.id}:${row.mtime_ms}:${row.file_size}`,
          maxCacheBytes: config.transcodeCacheMaxBytes,
          logger: app.log,
        });
        return serveFileWithRange(request, reply, cachedFlacPath, 'audio/flac');
      } catch (err) {
        app.log.warn(
          `[stream] Lossless transcode failed for ${row.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
        return reply.code(500).send({
          error: 'Failed to transcode audio track to lossless FLAC stream',
        });
      }
    }

    const contentType = AUDIO_MIME_BY_EXT[ext] || 'application/octet-stream';
    return serveFileWithRange(request, reply, absFilePath, contentType);
  };

  // Fastify 5 automatically exposes a matching HEAD route for app.get (exposeHeadRoutes: true)
  app.get('/api/stream/local/:id', handleLocalStream);
}
