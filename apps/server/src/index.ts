import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { loadConfig } from './config.js';
import { createDatabase } from './db/client.js';
import { LibraryRepository } from './db/repository.js';
import { registerLibraryRoutes } from './routes/library.js';
import { registerStreamRoutes } from './routes/stream.js';
import { NeteaseAdapter } from './adapters/netease/NeteaseAdapter.js';
import { registerNeteaseRoutes } from './adapters/netease/routes.js';
import { LibraryWatcher } from './scanner/watcher.js';
import { detectFfmpeg } from './utils/ffmpeg.js';
import {
  isAllowedApiOrigin,
  isAllowedHostHeader,
  isPublicMediaRoute,
} from './utils/security.js';

async function main() {
  const config = loadConfig();
  const db = createDatabase(config.dbPath);
  const repo = new LibraryRepository(db);
  const netease = new NeteaseAdapter(config.dataDir, config.coversDir, repo);
  const watcher = new LibraryWatcher(db, config.coversDir);

  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL || 'info',
    },
  });

  const originPolicy = { allowLan: config.allowLan };

  // Defend local API routes against cross-origin browser abuse & DNS rebinding
  app.addHook('onRequest', async (request, reply) => {
    if (!isAllowedHostHeader(request.headers.host, originPolicy)) {
      return reply.code(403).send({ error: 'Forbidden host header' });
    }

    if (
      request.url.startsWith('/api/') &&
      !isPublicMediaRoute(request.url, request.method) &&
      !isAllowedApiOrigin(request.headers.origin, originPolicy)
    ) {
      return reply.code(403).send({ error: 'Forbidden cross-origin API request' });
    }
  });

  await app.register(cors, {
    origin: (origin, callback) => {
      callback(null, isAllowedApiOrigin(origin, originPolicy));
    },
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    exposedHeaders: ['Accept-Ranges', 'Content-Range', 'Content-Length'],
  });

  registerLibraryRoutes(app, { config, db, repo, watcher });
  registerStreamRoutes(app, { config, repo });
  registerNeteaseRoutes(app, { netease });

  // In production / standalone macOS mode, serve the built frontend directly from Fastify
  if (fs.existsSync(path.join(config.webDistDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: config.webDistDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'API route not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  watcher.start();

  const shutdown = async () => {
    await watcher.stop();
    await app.close();
    db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  const address = await app.listen({ port: config.port, host: config.host });

  const ffmpeg = detectFfmpeg();
  app.log.info(
    `Vinyl Turntable server ready at ${address} (Node ${process.version}, ffmpeg: ${ffmpeg.available ? ffmpeg.binaryPath : 'not found'}, data: ${config.dataDir})`,
  );
  // Machine-readable readiness handshake consumed by @vinyl/desktop Electron shell
  process.stdout.write(`\nVINYL_SERVER_READY ${address}\n`);
}

main().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
