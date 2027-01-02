import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  neteaseCookieLoginSchema,
  neteaseSettingsSchema,
  type NeteaseTrackStreamMeta,
} from '@vinyl/shared';
import { detectFfmpeg } from '../../utils/ffmpeg.js';
import { resolveAudioMimeType } from './discPressing.js';
import type { NeteaseAdapter } from './NeteaseAdapter.js';

function swapProtocol(url: string): string | null {
  if (url.startsWith('https://')) return `http://${url.slice('https://'.length)}`;
  if (url.startsWith('http://')) return `https://${url.slice('http://'.length)}`;
  return null;
}

export function registerNeteaseRoutes(
  app: FastifyInstance,
  deps: { netease: NeteaseAdapter },
): void {
  const { netease } = deps;

  app.get('/api/netease/status', async () => {
    return netease.getStatus();
  });

  app.post('/api/netease/qr/init', async (_request, reply) => {
    try {
      return await netease.initQrLogin();
    } catch (err) {
      return reply
        .code(502)
        .send({ error: err instanceof Error ? err.message : '初始化网易云二维码失败' });
    }
  });

  app.get('/api/netease/qr/status', async (request, reply) => {
    const query = request.query as { key?: string };
    if (!query.key || !query.key.trim()) {
      return reply.code(400).send({ error: 'Missing QR key' });
    }
    try {
      return await netease.checkQrStatus(query.key.trim());
    } catch (err) {
      return reply
        .code(502)
        .send({ error: err instanceof Error ? err.message : '检查扫码状态失败' });
    }
  });

  app.post('/api/netease/login/cookie', async (request, reply) => {
    const parsed = neteaseCookieLoginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid cookie' });
    }
    try {
      const profile = await netease.loginWithCookie(parsed.data.cookie);
      return { profile, status: netease.getStatus() };
    } catch (err) {
      return reply
        .code(401)
        .send({ error: err instanceof Error ? err.message : 'Cookie 登录验证失败' });
    }
  });

  app.post('/api/netease/logout', async () => {
    netease.logout();
    return { ok: true, status: netease.getStatus() };
  });

  app.patch('/api/netease/settings', async (request, reply) => {
    const parsed = neteaseSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid quality level' });
    }
    return netease.setPreferredLevel(parsed.data.preferredLevel);
  });

  app.post('/api/netease/sync', async (_request, reply) => {
    try {
      return await netease.syncLibrary();
    } catch (err) {
      return reply
        .code(502)
        .send({ error: err instanceof Error ? err.message : '同步网易云曲库失败' });
    }
  });

  app.get('/api/netease/track-meta/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const resolved = await netease.resolveStreamUrl(id);
      const payload: NeteaseTrackStreamMeta = {
        trackId: id,
        isTrial: resolved.isTrial,
        quality: resolved.quality,
      };
      return payload;
    } catch (err) {
      return reply
        .code(502)
        .send({ error: err instanceof Error ? err.message : '获取曲目音质失败' });
    }
  });

  /**
   * Same-origin cached cover proxy for NetEase album art so Three.js WebGL CanvasTexture
   * never encounters CORS tainting.
   */
  app.get('/api/netease/cover', async (request, reply) => {
    const query = request.query as { url?: string };
    if (!query.url) {
      return reply.code(400).send({ error: 'Missing url parameter' });
    }
    try {
      const { filePath, contentType } = await netease.fetchCachedCover(query.url);
      reply
        .header('Content-Type', contentType)
        .header('Cache-Control', 'public, max-age=31536000, immutable')
        .header('Access-Control-Allow-Origin', '*');
      return reply.send(fs.createReadStream(filePath));
    } catch (err) {
      return reply
        .code(404)
        .send({ error: err instanceof Error ? err.message : 'Cover unavailable' });
    }
  });

  /**
   * Universal HTTP 206 Partial Content + CORS streaming proxy for NetEase CDN.
   * Forwards browser Range requests, normalizes Content-Type (never application/octet-stream),
   * falls back across http/https if CDN edge refuses TLS, and refreshes signed URL once on 403.
   */
  const handleNeteaseStream = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) => {
    const { id } = request.params;
    const rangeHeader = request.headers.range;

    reply.header('Access-Control-Allow-Origin', '*');
    reply.header('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Range, Content-Length');

    const fetchCdnUrl = async (targetUrl: string, sendRange: boolean) => {
      const headers: Record<string, string> = {
        Accept: '*/*',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36',
      };
      if (sendRange && rangeHeader) {
        headers.Range = rangeHeader;
      }

      const method = request.method === 'HEAD' ? 'HEAD' : 'GET';
      try {
        return await fetch(targetUrl, { method, headers });
      } catch (firstErr) {
        const altUrl = swapProtocol(targetUrl);
        if (!altUrl) throw firstErr;
        return await fetch(altUrl, { method, headers });
      }
    };

    const fetchUpstream = async (forceRefresh: boolean) => {
      const resolved = await netease.resolveStreamUrl(id, { forceRefresh });
      const needsAacTranscode = resolved.format === 'AAC' && detectFfmpeg().available;
      const upstream = await fetchCdnUrl(resolved.url, !needsAacTranscode);
      return { resolved, upstream, needsAacTranscode };
    };

    try {
      let attempt = await fetchUpstream(false);
      // Auto-refresh signed NetEase CDN URL once on upstream 403
      if (attempt.upstream.status === 403) {
        await attempt.upstream.body?.cancel().catch(() => {});
        attempt = await fetchUpstream(true);
      }

      const { resolved, upstream, needsAacTranscode } = attempt;
      if (!upstream.ok && upstream.status !== 206) {
        app.log.warn(`[netease-stream] CDN HTTP ${upstream.status} for ${id}`);
        return reply.code(upstream.status).send({
          error: `NetEase CDN returned HTTP ${upstream.status}`,
        });
      }

      // Stock Electron cannot decode proprietary AAC/M4A natively -> transcode to lossless FLAC on the fly
      if (needsAacTranscode) {
        if (request.method === 'HEAD' || !upstream.body) {
          await upstream.body?.cancel().catch(() => {});
          reply.code(200);
          reply.header('Content-Type', 'audio/flac');
          reply.header('Accept-Ranges', 'none');
          reply.header('Cache-Control', 'no-store');
          return reply.send();
        }

        const ffmpeg = detectFfmpeg();
        const proc = spawn(
          ffmpeg.binaryPath,
          ['-v', 'error', '-i', 'pipe:0', '-vn', '-c:a', 'flac', '-f', 'flac', 'pipe:1'],
          { stdio: ['pipe', 'pipe', 'pipe'] },
        );

        const upstreamReadable = Readable.fromWeb(upstream.body as unknown as NodeReadableStream);
        upstreamReadable.pipe(proc.stdin);

        reply.raw.on('close', () => {
          if (!reply.raw.writableEnded) {
            if (!upstreamReadable.destroyed) upstreamReadable.destroy();
            if (!proc.killed) proc.kill('SIGTERM');
          }
        });

        reply.code(200);
        reply.header('Content-Type', 'audio/flac');
        reply.header('Accept-Ranges', 'none');
        reply.header('Cache-Control', 'no-store');
        return reply.send(proc.stdout);
      }

      const contentType = resolveAudioMimeType(
        resolved.format,
        resolved.url,
        upstream.headers.get('content-type'),
      );
      const contentRange = upstream.headers.get('content-range');
      const contentLength = upstream.headers.get('content-length');
      const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';

      reply.code(upstream.status);
      reply.header('Content-Type', contentType);
      reply.header('Accept-Ranges', acceptRanges);
      reply.header('Cache-Control', 'no-store');
      if (contentRange) reply.header('Content-Range', contentRange);
      if (contentLength) reply.header('Content-Length', contentLength);

      if (request.method === 'HEAD' || !upstream.body) {
        return reply.send();
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeReadableStream);
      reply.raw.on('close', () => {
        if (!reply.raw.writableEnded && !nodeStream.destroyed) {
          nodeStream.destroy();
        }
      });

      return reply.send(nodeStream);
    } catch (err) {
      app.log.warn(`[netease-stream] Failed for ${id}: ${err instanceof Error ? err.message : String(err)}`);
      return reply
        .code(502)
        .send({ error: err instanceof Error ? err.message : '网易云音频代理流请求失败' });
    }
  };

  // Fastify 5 automatically exposes HEAD for app.get (no duplicate app.head!)
  app.get('/api/stream/netease/:id', handleNeteaseStream);
}
