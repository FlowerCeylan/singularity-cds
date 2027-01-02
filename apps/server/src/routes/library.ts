import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import {
  albumsQuerySchema,
  createRootSchema,
  scanRequestSchema,
  updatePressingSchema,
  type HealthResponse,
} from '@vinyl/shared';
import type { ServerConfig } from '../config.js';
import type { LibraryRepository } from '../db/repository.js';
import { scanLocalLibrary } from '../scanner/localScanner.js';
import type { LibraryWatcher } from '../scanner/watcher.js';
import { detectFfmpeg } from '../utils/ffmpeg.js';

const execFileAsync = promisify(execFile);

const COVER_MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export function registerLibraryRoutes(
  app: FastifyInstance,
  deps: {
    config: ServerConfig;
    db: DatabaseSync;
    repo: LibraryRepository;
    watcher: LibraryWatcher;
  },
): void {
  const { config, db, repo, watcher } = deps;

  app.get('/api/health', async (): Promise<HealthResponse> => {
    const ffmpeg = detectFfmpeg();
    return {
      ok: true,
      nodeVersion: process.version,
      ffmpegAvailable: ffmpeg.available,
      platform: process.platform,
      dataDir: config.dataDir,
    };
  });

  app.get('/api/roots', async () => {
    return repo.listRoots();
  });

  app.post('/api/roots', async (request, reply) => {
    const parsed = createRootSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid body' });
    }

    const resolved = path.resolve(parsed.data.absPath.replace(/^~(?=$|\/|\\)/, os.homedir()));
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      return reply.code(400).send({ error: `Directory not found: ${resolved}` });
    }

    const root = repo.addRoot(resolved, parsed.data.label);
    void watcher.restart();
    return reply.code(201).send(root);
  });

  app.delete('/api/roots/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const removed = repo.removeRoot(id);
    if (!removed) {
      return reply.code(404).send({ error: 'Root not found' });
    }
    void watcher.restart();
    return reply.code(204).send();
  });

  /**
   * macOS convenience endpoint: opens the native Finder folder picker via AppleScript
   * so macOS users don't have to copy-paste paths manually.
   */
  app.post('/api/roots/pick-macos', async (_request, reply) => {
    if (process.platform !== 'darwin') {
      return reply.code(501).send({
        error: 'Native Finder picker is only available on macOS. Please enter a folder path manually.',
      });
    }

    try {
      const { stdout } = await execFileAsync('osascript', [
        '-e',
        'POSIX path of (choose folder with prompt "Select your local lossless music folder")',
      ]);
      const picked = stdout.trim().replace(/\/+$/, '');
      if (!picked) {
        return reply.code(204).send();
      }
      return { absPath: picked, label: path.basename(picked) };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('-128') || msg.toLowerCase().includes('user canceled')) {
        return reply.code(204).send();
      }
      return reply.code(500).send({ error: 'Failed to open macOS folder picker' });
    }
  });

  app.post('/api/library/scan', async (request, reply) => {
    const parsed = scanRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid scan request' });
    }
    const result = await scanLocalLibrary(db, config.coversDir, {
      force: parsed.data.force,
    });
    return result;
  });

  app.get('/api/library/albums', async (request, reply) => {
    const parsed = albumsQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid query parameters' });
    }
    return repo.listAlbums(parsed.data);
  });

  app.get('/api/library/albums/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const album = repo.getAlbumById(id);
    if (!album) {
      return reply.code(404).send({ error: 'Album not found' });
    }
    return album;
  });

  app.patch('/api/library/albums/:id/pressing', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = updatePressingSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid body' });
    }
    const updated = repo.updateAlbumPressing(id, parsed.data);
    if (!updated) {
      return reply.code(404).send({ error: 'Album not found' });
    }
    return updated;
  });

  app.get('/api/covers/:hash', async (request, reply) => {
    const { hash } = request.params as { hash: string };
    if (!/^[a-f0-9]{40}$/i.test(hash)) {
      return reply.code(400).send({ error: 'Invalid cover hash' });
    }

    const dbExt = repo.findCoverExtByHash(hash);
    const extsToTry = dbExt ? [dbExt, 'jpg', 'png', 'webp'] : ['jpg', 'png', 'webp'];

    for (const ext of extsToTry) {
      const filePath = path.join(config.coversDir, `${hash}.${ext}`);
      if (fs.existsSync(filePath)) {
        const mime = COVER_MIME_BY_EXT[ext] || 'application/octet-stream';
        reply
          .header('Content-Type', mime)
          .header('Cache-Control', 'public, max-age=31536000, immutable')
          .header('Access-Control-Allow-Origin', '*');
        return reply.send(fs.createReadStream(filePath));
      }
    }

    return reply.code(404).send({ error: 'Cover not found' });
  });
}
