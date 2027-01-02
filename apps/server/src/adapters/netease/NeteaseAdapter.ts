import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type {
  AudioFormat,
  AudioQuality,
  NeteaseProfile,
  NeteaseQrInitResponse,
  NeteaseQrStatusResponse,
  NeteaseQualityLevel,
  NeteaseStatusResponse,
  NeteaseSyncResult,
} from '@vinyl/shared';
import type { LibraryRepository, NeteaseAlbumUpsert } from '../../db/repository.js';
import { assignVinylSides } from '../../scanner/sideSplitter.js';
import { detectFfmpeg } from '../../utils/ffmpeg.js';
import {
  extractNeteaseSongId,
  pressPlaylistIntoVinylDiscs,
  resolveNeteaseSyncLimits,
  sanitizeNeteaseCookie,
  type RawNeteaseTrack,
} from './discPressing.js';

interface NcmApiResponse {
  status?: number;
  body?: Record<string, unknown>;
  cookie?: string[];
}

type NcmApiFn = (params?: Record<string, unknown>) => Promise<NcmApiResponse>;

interface NcmModule {
  login_qr_key: NcmApiFn;
  login_qr_create: NcmApiFn;
  login_qr_check: NcmApiFn;
  login_status: NcmApiFn;
  user_account: NcmApiFn;
  user_playlist: NcmApiFn;
  playlist_track_all: NcmApiFn;
  album_sublist: NcmApiFn;
  album: NcmApiFn;
  song_url_v1: NcmApiFn;
  song_url?: NcmApiFn;
}

interface PersistedSession {
  cookie: string;
  profile: NeteaseProfile | null;
  preferredLevel: NeteaseQualityLevel;
  lastSyncedAt: number | null;
}

export interface ResolvedNeteaseStream {
  songId: string;
  url: string;
  format: AudioFormat;
  lossless: boolean;
  sampleRate?: number;
  bitDepth?: number;
  bitrate?: number;
  isTrial: boolean;
  quality: AudioQuality;
  expiresAt: number;
}

const STREAM_URL_CACHE_TTL_MS = 8 * 60 * 1000; // 8 min (CDN URLs expire ~20 min)

function ensureTmpTokens(): void {
  const tmpDir = os.tmpdir();
  for (const name of ['anonymous_token', 'xeapi_public_key']) {
    const filePath = path.join(tmpDir, name);
    if (!fs.existsSync(filePath)) {
      try {
        fs.writeFileSync(filePath, '', { flag: 'a' });
      } catch {
        // ignore non-fatal tmpdir permission issues
      }
    }
  }
}

function formatVipLabel(vipType: number): string {
  if (vipType >= 11) return '黑胶 VIP';
  if (vipType > 0) return '网易云会员';
  return '免费账号';
}

function toHttpsUrl(url?: unknown): string | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  return url.trim().replace(/^http:\/\//i, 'https://');
}

function extractArtists(ar: unknown): string {
  if (!Array.isArray(ar)) return 'Unknown Artist';
  const names = ar
    .map((item) => (item && typeof item === 'object' ? (item as { name?: string }).name : ''))
    .filter((name): name is string => Boolean(name && name.trim()));
  return names.length > 0 ? names.join(' / ') : 'Unknown Artist';
}

function normalizeAudioFormat(rawType?: unknown, level?: string): {
  format: AudioFormat;
  lossless: boolean;
} {
  const t = typeof rawType === 'string' ? rawType.toLowerCase() : '';
  if (t === 'flac' || level === 'lossless' || level === 'hires' || level === 'jyeffect' || level === 'jymaster') {
    return { format: 'FLAC', lossless: true };
  }
  if (t === 'mp3') return { format: 'MP3', lossless: false };
  if (t === 'm4a' || t === 'aac') return { format: 'AAC', lossless: false };
  if (t === 'ogg') return { format: 'OGG', lossless: false };
  if (t === 'wav') return { format: 'WAV', lossless: true };
  return { format: 'MP3', lossless: false };
}

function buildQualityObj(params: {
  format: AudioFormat;
  lossless: boolean;
  sampleRate?: number;
  bitDepth?: number;
  bitrate?: number;
  isTrial: boolean;
}): AudioQuality {
  const srKhz = params.sampleRate
    ? Number((params.sampleRate / 1000).toFixed(params.sampleRate % 1000 === 0 ? 0 : 1))
    : null;

  let base: string;
  if (params.lossless) {
    const isHiRes =
      (params.bitDepth && params.bitDepth >= 24) ||
      (params.sampleRate && params.sampleRate > 48000);
    const prefix = isHiRes ? 'Hi-Res' : 'SQ 无损';
    const specs: string[] = [];
    if (params.bitDepth) specs.push(`${params.bitDepth}bit`);
    if (srKhz) specs.push(`${srKhz}kHz`);
    base = `${prefix}${specs.length > 0 ? ` ${specs.join(' / ')}` : ''} ${params.format}`;
  } else {
    base = `${params.bitrate ? `${params.bitrate}kbps ` : ''}${params.format}`;
  }

  return {
    format: params.format,
    lossless: params.lossless,
    sampleRate: params.sampleRate,
    bitDepth: params.bitDepth,
    bitrate: params.bitrate,
    tierLabel: params.isTrial ? `${base} (30s VIP试听)` : base,
  };
}

export class NeteaseAdapter {
  private readonly sessionPath: string;
  private readonly coversDir: string;
  private readonly repo: LibraryRepository;
  private apiModule: NcmModule | null = null;
  private session: PersistedSession;
  private readonly urlCache = new Map<string, ResolvedNeteaseStream>();

  constructor(dataDir: string, coversDir: string, repo: LibraryRepository) {
    this.sessionPath = path.join(dataDir, 'netease-session.json');
    this.coversDir = coversDir;
    this.repo = repo;
    this.session = this.loadSession();
  }

  private getApi(): NcmModule {
    if (!this.apiModule) {
      ensureTmpTokens();
      const require = createRequire(import.meta.url);
      this.apiModule = require('@mf-creations/neteasecloudmusicapi') as NcmModule;
    }
    return this.apiModule;
  }

  private loadSession(): PersistedSession {
    try {
      if (fs.existsSync(this.sessionPath)) {
        const raw = fs.readFileSync(this.sessionPath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedSession>;
        return {
          cookie: typeof parsed.cookie === 'string' ? sanitizeNeteaseCookie(parsed.cookie) : '',
          profile: parsed.profile ?? null,
          preferredLevel: parsed.preferredLevel ?? 'lossless',
          lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
        };
      }
    } catch {
      // Ignore corrupt session file and reset
    }
    return {
      cookie: '',
      profile: null,
      preferredLevel: 'lossless',
      lastSyncedAt: null,
    };
  }

  private saveSession(): void {
    const payload = JSON.stringify(this.session, null, 2);
    fs.writeFileSync(this.sessionPath, payload, { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(this.sessionPath, 0o600);
    } catch {
      // Ignore chmod error on Windows
    }
  }

  getStatus(): NeteaseStatusResponse {
    return {
      loggedIn: Boolean(this.session.cookie && this.session.profile),
      profile: this.session.profile,
      preferredLevel: this.session.preferredLevel,
      syncedAlbumCount: this.repo.countNeteaseAlbums(),
      lastSyncedAt: this.session.lastSyncedAt,
    };
  }

  setPreferredLevel(level: NeteaseQualityLevel): NeteaseStatusResponse {
    this.session.preferredLevel = level;
    this.urlCache.clear();
    this.saveSession();
    return this.getStatus();
  }

  async initQrLogin(): Promise<NeteaseQrInitResponse> {
    const api = this.getApi();
    const keyRes = await api.login_qr_key({ timestamp: Date.now() });
    const keyBody = (keyRes.body ?? {}) as { code?: number; data?: { unikey?: string }; message?: string };
    const unikey = keyBody.data?.unikey;

    if (!unikey) {
      const code = keyBody.code ?? 500;
      throw new Error(
        code === -462 || code === 8810 || code === 8821
          ? `网易云风控拦截 (${code})：请切换网络或改用下方「Cookie 登录」`
          : keyBody.message || `获取网易云二维码失败 (code ${code})`,
      );
    }

    const createRes = await api.login_qr_create({
      key: unikey,
      qrimg: true,
      timestamp: Date.now(),
    });
    const createBody = (createRes.body ?? {}) as {
      data?: { qrurl?: string; qrimg?: string };
    };

    const qrImgBase64 = createBody.data?.qrimg || '';
    const qrUrl = createBody.data?.qrurl || '';
    if (!qrImgBase64) {
      throw new Error('生成网易云登录二维码图片失败');
    }

    return {
      key: unikey,
      qrImgBase64,
      qrUrl,
    };
  }

  async checkQrStatus(key: string): Promise<NeteaseQrStatusResponse> {
    const api = this.getApi();
    const res = await api.login_qr_check({ key, timestamp: Date.now() });
    const body = (res.body ?? {}) as {
      code?: number;
      message?: string;
      cookie?: string;
      nickname?: string;
      avatarUrl?: string;
    };

    const code = Number(body.code ?? 0);

    if (code === 800) {
      return { status: 'expired', code, message: '二维码已过期，请点击刷新' };
    }
    if (code === 801) {
      return { status: 'waiting', code, message: '请使用手机网易云音乐 App 扫码登录' };
    }
    if (code === 802) {
      return {
        status: 'scanned',
        code,
        message: '已扫码，请在手机端点击「确认登录」',
        nickname: body.nickname,
        avatarUrl: toHttpsUrl(body.avatarUrl) ?? undefined,
      };
    }
    if (code === 803) {
      const cookieStr =
        typeof body.cookie === 'string' && body.cookie.trim()
          ? body.cookie.trim()
          : Array.isArray(res.cookie)
            ? res.cookie.join('; ')
            : '';

      if (!cookieStr) {
        return {
          status: 'error',
          code,
          message: '扫码成功但未返回登录凭证，请改用 Cookie 登录',
        };
      }

      const profile = await this.verifyAndStoreCookie(cookieStr);
      return {
        status: 'authorized',
        code,
        message: `欢迎回来，${profile.nickname}`,
        profile,
      };
    }

    if (code === -462 || code === -460 || code === 8810 || code === 8821) {
      return {
        status: 'risk_blocked',
        code,
        message: `网易云触发网络风控 (错误码 ${code})，请关闭代理或切换至「Cookie 登录」一键导入 MUSIC_U`,
      };
    }

    return {
      status: 'error',
      code,
      message: body.message || `未知扫码状态 (code ${code})`,
    };
  }

  async loginWithCookie(rawCookie: string): Promise<NeteaseProfile> {
    const normalized = sanitizeNeteaseCookie(rawCookie);
    if (!normalized) {
      throw new Error('Cookie 不能为空');
    }
    return this.verifyAndStoreCookie(normalized);
  }

  private async verifyAndStoreCookie(rawCookie: string): Promise<NeteaseProfile> {
    const cookie = sanitizeNeteaseCookie(rawCookie);
    const api = this.getApi();
    const statusRes = await api.login_status({ cookie, timestamp: Date.now() });
    const statusBody = (statusRes.body ?? {}) as {
      data?: {
        account?: { id?: number; vipType?: number };
        profile?: { userId?: number; nickname?: string; avatarUrl?: string; vipType?: number };
      };
    };

    let account = statusBody.data?.account;
    let profile = statusBody.data?.profile;

    if (!profile?.userId && !account?.id) {
      const accRes = await api.user_account({ cookie, timestamp: Date.now() });
      const accBody = (accRes.body ?? {}) as {
        account?: { id?: number; vipType?: number };
        profile?: { userId?: number; nickname?: string; avatarUrl?: string; vipType?: number };
      };
      account = accBody.account;
      profile = accBody.profile;
    }

    const userId = profile?.userId || account?.id;
    if (!userId) {
      throw new Error('网易云凭证无效或已过期，请重新扫码或确认 MUSIC_U Cookie 是否完整');
    }

    const vipType = Number(profile?.vipType ?? account?.vipType ?? 0);
    const resolvedProfile: NeteaseProfile = {
      userId,
      nickname: profile?.nickname || `网易云用户 ${userId}`,
      avatarUrl: toHttpsUrl(profile?.avatarUrl),
      vipType,
      isVip: vipType > 0,
      vipLabel: formatVipLabel(vipType),
    };

    this.session.cookie = cookie;
    this.session.profile = resolvedProfile;
    this.urlCache.clear();
    this.saveSession();

    return resolvedProfile;
  }

  logout(): void {
    this.session = {
      cookie: '',
      profile: null,
      preferredLevel: this.session.preferredLevel,
      lastSyncedAt: null,
    };
    this.urlCache.clear();
    this.saveSession();
    this.repo.clearNeteaseLibrary();
  }

  async syncLibrary(): Promise<NeteaseSyncResult> {
    if (!this.session.cookie || !this.session.profile) {
      throw new Error('请先登录网易云音乐账号');
    }

    const startedAt = Date.now();
    const api = this.getApi();
    const cookie = this.session.cookie;
    const uid = this.session.profile.userId;
    const limits = resolveNeteaseSyncLimits();

    const albumsToPersist: NeteaseAlbumUpsert[] = [];
    let playlistDiscsCount = 0;
    let syncedPlaylistsCount = 0;
    let totalPlaylistsAvailable = 0;
    let truncatedPlaylistsCount = 0;
    let subscribedAlbumCount = 0;
    let totalSubscribedAlbumsAvailable = 0;

    // 1. Fetch user's playlists (includes "我喜欢的音乐" as the first playlist)
    try {
      const plRes = await api.user_playlist({
        uid,
        limit: Math.max(20, limits.maxPlaylists + 8),
        offset: 0,
        cookie,
      });
      const playlists = ((plRes.body ?? {}) as { playlist?: Array<Record<string, unknown>> }).playlist ?? [];
      totalPlaylistsAvailable = playlists.length;

      // Press top N playlists sequentially into vinyl records to keep sync snappy & rate-limit friendly
      const selectedPlaylists = playlists.slice(0, limits.maxPlaylists);
      for (const pl of selectedPlaylists) {
        const plId = String(pl.id ?? '');
        if (!plId) continue;

        const plName = String(pl.name ?? '网易云歌单');
        const plCover = toHttpsUrl(pl.coverImgUrl);
        const reportedTrackCount = Number(pl.trackCount ?? 0);
        const creatorName =
          pl.creator && typeof pl.creator === 'object'
            ? String((pl.creator as { nickname?: string }).nickname || this.session.profile.nickname)
            : this.session.profile.nickname;

        try {
          const trackRes = await api.playlist_track_all({
            id: plId,
            limit: limits.maxTracksPerPlaylist,
            offset: 0,
            cookie,
          });
          const songs = ((trackRes.body ?? {}) as { songs?: Array<Record<string, unknown>> }).songs ?? [];
          if (reportedTrackCount > limits.maxTracksPerPlaylist) {
            truncatedPlaylistsCount++;
          }
          const rawTracks: RawNeteaseTrack[] = songs
            .map((s) => ({
              songId: String(s.id ?? ''),
              title: String(s.name ?? 'Untitled'),
              artist: extractArtists(s.ar),
              durationSec: Math.max(1, Number(s.dt ?? 0) / 1000),
              fee: Number(s.fee ?? 0),
              sq: Boolean(s.sq),
              hr: Boolean(s.hr),
            }))
            .filter((t) => Boolean(t.songId));

          const discs = pressPlaylistIntoVinylDiscs(rawTracks);
          for (const disc of discs) {
            const discSuffix = disc.totalDiscs > 1 ? ` · Disc ${disc.discNumber}` : '';
            const albumId =
              disc.totalDiscs > 1
                ? `ncm:pl:${plId}:d${disc.discNumber}`
                : `ncm:pl:${plId}`;

            albumsToPersist.push({
              id: albumId,
              title: `${plName}${discSuffix}`,
              artist: creatorName,
              coverUrl: plCover,
              catalogNumber: `NCM-PL-${plId}`,
              recordLabel: '网易云音乐 · 精选黑胶',
              tracks: disc.tracks.map((t, trackIdx) => ({
                id: `${albumId}:t${trackIdx + 1}:${t.songId}`,
                songId: t.songId,
                title: t.title,
                artist: t.artist,
                trackNo: t.trackNo,
                side: t.side,
                duration: t.durationSec,
                format: t.hr || t.sq ? 'FLAC' : 'MP3',
                lossless: Boolean(t.hr || t.sq),
                sampleRate: t.hr ? 96000 : t.sq ? 44100 : 44100,
                bitDepth: t.hr ? 24 : t.sq ? 16 : undefined,
                bitrate: t.hr ? 2400 : t.sq ? 999 : 320,
                isTrial: false,
              })),
            });
            playlistDiscsCount++;
          }
          if (discs.length > 0) {
            syncedPlaylistsCount++;
          }
        } catch (err) {
          console.warn(`[netease] Skip playlist ${plId}:`, err instanceof Error ? err.message : err);
        }
      }
    } catch (err) {
      console.warn('[netease] Failed to fetch playlists:', err instanceof Error ? err.message : err);
    }

    // 2. Fetch user's subscribed studio albums
    if (limits.maxSubscribedAlbums > 0) {
      try {
        const subRes = await api.album_sublist({
          limit: Math.max(18, limits.maxSubscribedAlbums + 6),
          offset: 0,
          cookie,
        });
        const subBody = (subRes.body ?? {}) as {
          data?: Array<Record<string, unknown>>;
          count?: number;
        };
        const subAlbums = subBody.data ?? [];
        totalSubscribedAlbumsAvailable = Math.max(subAlbums.length, Number(subBody.count ?? 0));

        for (const item of subAlbums.slice(0, limits.maxSubscribedAlbums)) {
          const albId = String(item.id ?? '');
          if (!albId) continue;

        try {
          const detailRes = await api.album({ id: albId, cookie });
          const body = (detailRes.body ?? {}) as {
            album?: Record<string, unknown>;
            songs?: Array<Record<string, unknown>>;
          };
          const albInfo = body.album ?? item;
          const songs = body.songs ?? [];
          if (songs.length === 0) continue;

          const publishTime = Number(albInfo.publishTime ?? 0);
          const year = publishTime > 0 ? new Date(publishTime).getFullYear() : null;

          const numbered = songs
            .map((s, idx) => ({
              songId: String(s.id ?? ''),
              title: String(s.name ?? 'Untitled'),
              artist: extractArtists(s.ar),
              trackNo: Number(s.no ?? idx + 1) || idx + 1,
              durationSec: Math.max(1, Number(s.dt ?? 0) / 1000),
              sq: Boolean(s.sq),
              hr: Boolean(s.hr),
            }))
            .filter((t) => Boolean(t.songId));

          const sideMap = assignVinylSides(
            numbered.map((t) => ({
              id: t.songId,
              trackNo: t.trackNo,
              duration: t.durationSec,
            })),
          );

          const recordAlbumId = `ncm:alb:${albId}`;
          albumsToPersist.push({
            id: recordAlbumId,
            title: String(albInfo.name ?? item.name ?? 'Untitled Album'),
            artist: extractArtists(albInfo.artists ?? item.artists),
            year,
            coverUrl: toHttpsUrl(albInfo.picUrl ?? item.picUrl),
            catalogNumber: `NCM-LP-${albId}`,
            recordLabel: String(albInfo.company ?? '网易云音乐 · 收藏专辑'),
            tracks: numbered.map((t, trackIdx) => ({
              id: `${recordAlbumId}:t${trackIdx + 1}:${t.songId}`,
              songId: t.songId,
              title: t.title,
              artist: t.artist,
              trackNo: t.trackNo,
              side: sideMap.get(t.songId) ?? 'A',
              duration: t.durationSec,
              format: t.hr || t.sq ? 'FLAC' : 'MP3',
              lossless: Boolean(t.hr || t.sq),
              sampleRate: t.hr ? 96000 : t.sq ? 44100 : 44100,
              bitDepth: t.hr ? 24 : t.sq ? 16 : undefined,
              bitrate: t.hr ? 2400 : t.sq ? 999 : 320,
              isTrial: false,
            })),
          });
          subscribedAlbumCount++;
        } catch (err) {
          console.warn(`[netease] Skip album ${albId}:`, err instanceof Error ? err.message : err);
        }
      }
      } catch (err) {
        console.warn('[netease] Failed to fetch subscribed albums:', err instanceof Error ? err.message : err);
      }
    }

    const saved = this.repo.replaceNeteaseLibrary(albumsToPersist);
    this.session.lastSyncedAt = Date.now();
    this.saveSession();

    return {
      albums: saved.albums,
      tracks: saved.tracks,
      playlists: playlistDiscsCount,
      subscribedAlbums: subscribedAlbumCount,
      durationMs: Date.now() - startedAt,
      totalPlaylistsAvailable,
      syncedPlaylistsCount,
      truncatedPlaylistsCount,
      totalSubscribedAlbumsAvailable,
      limits,
    };
  }

  /**
   * Resolves a fresh playable CDN URL for a NetEase song on demand (never persisted long-term).
   * Keeps the exact CDN protocol (many NetEase CDN nodes are HTTP-only), retries with randomCNIP
   * and legacy song_url if needed, and prefers Electron-native FLAC/MP3 when ffmpeg is unavailable.
   */
  async resolveStreamUrl(
    rawTrackId: string,
    options: { forceRefresh?: boolean } = {},
  ): Promise<ResolvedNeteaseStream> {
    const songId = extractNeteaseSongId(rawTrackId);
    if (!songId) {
      throw new Error(`Invalid NetEase song ID: ${rawTrackId}`);
    }

    const level = this.session.preferredLevel || 'lossless';
    const cacheKey = `${songId}:${level}`;
    const cached = this.urlCache.get(cacheKey);
    if (!options.forceRefresh && cached && cached.expiresAt > Date.now()) {
      return cached;
    }

    const api = this.getApi();
    const ffmpegAvailable = detectFfmpeg().available;
    const fallbackChain: NeteaseQualityLevel[] =
      level === 'hires'
        ? ['hires', 'lossless', 'exhigh', 'standard']
        : level === 'lossless'
          ? ['lossless', 'exhigh', 'standard']
          : level === 'exhigh'
            ? ['exhigh', 'standard']
            : ['standard'];

    const tryPickItem = (
      item: Record<string, unknown> | undefined,
      candidateLevel: string,
    ): ResolvedNeteaseStream | null => {
      const rawUrl = typeof item?.url === 'string' ? item.url.trim() : '';
      if (!item || !rawUrl) return null;

      const rawLevel = String(item.level ?? candidateLevel);
      const { format, lossless } = normalizeAudioFormat(item.type, rawLevel);
      // Stock Electron cannot decode proprietary AAC/M4A natively unless ffmpeg transcodes it
      if (format === 'AAC' && !ffmpegAvailable) {
        return null;
      }

      const isTrial = Boolean(item.freeTrialInfo);
      const bitrate = item.br ? Math.round(Number(item.br) / 1000) : undefined;
      const sampleRate = item.sr
        ? Math.round(Number(item.sr))
        : lossless
          ? rawLevel === 'hires'
            ? 96000
            : 44100
          : 44100;
      const bitDepth = lossless ? (rawLevel === 'hires' ? 24 : 16) : undefined;

      const quality = buildQualityObj({
        format,
        lossless,
        sampleRate,
        bitDepth,
        bitrate,
        isTrial,
      });

      this.repo.updateNeteaseTrackStreamInfo(songId, {
        format,
        lossless,
        sampleRate,
        bitDepth,
        bitrate,
        isTrial,
      });

      const resolved: ResolvedNeteaseStream = {
        songId,
        url: rawUrl,
        format,
        lossless,
        sampleRate,
        bitDepth,
        bitrate,
        isTrial,
        quality,
        expiresAt: Date.now() + STREAM_URL_CACHE_TTL_MS,
      };
      this.urlCache.set(cacheKey, resolved);
      return resolved;
    };

    // Pass 1: Direct request with user's VIP cookie
    // Pass 2: Retry with randomCNIP: true (helps when Mac is behind VPN / overseas IP)
    for (const randomCNIP of [false, true]) {
      for (const candidateLevel of fallbackChain) {
        try {
          const res = await api.song_url_v1({
            id: songId,
            level: candidateLevel,
            cookie: this.session.cookie,
            ...(randomCNIP ? { randomCNIP: true } : {}),
          });

          const list = ((res.body ?? {}) as { data?: Array<Record<string, unknown>> }).data ?? [];
          const picked = tryPickItem(list[0], candidateLevel);
          if (picked) return picked;
        } catch {
          // Try next fallback tier
        }
      }
    }

    // Pass 3: Legacy song_url fallback (returns reliable MP3/FLAC CDN URLs for older tracks)
    if (api.song_url) {
      try {
        const legacyRes = await api.song_url({
          id: songId,
          br: 999000,
          cookie: this.session.cookie,
          randomCNIP: true,
        });
        const list = ((legacyRes.body ?? {}) as { data?: Array<Record<string, unknown>> }).data ?? [];
        const picked = tryPickItem(list[0], 'exhigh');
        if (picked) return picked;
      } catch {
        // Fall through to error
      }
    }

    throw new Error('该曲目暂无可用音源（可能受版权限制或需黑胶 VIP，或请检查网络代理设置）');
  }

  /**
   * Fetches and disk-caches NetEase album covers (*.126.net) so Three.js WebGL textures
   * can read them with Access-Control-Allow-Origin: * without tainting Canvas.
   */
  async fetchCachedCover(remoteUrl: string): Promise<{ filePath: string; contentType: string }> {
    let parsed: URL;
    try {
      parsed = new URL(remoteUrl);
    } catch {
      throw new Error('Invalid cover URL');
    }

    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      !/(^|\.)126\.net$/i.test(parsed.hostname)
    ) {
      throw new Error('Unsupported cover host');
    }

    // Request crisp 640x640 square cover suitable for 3D center labels
    const sizedUrl = `${parsed.origin}${parsed.pathname}?param=640y640`;
    const hash = crypto.createHash('sha1').update(sizedUrl).digest('hex');

    for (const [ext, mime] of [
      ['jpg', 'image/jpeg'],
      ['png', 'image/png'],
      ['webp', 'image/webp'],
    ] as const) {
      const existing = path.join(this.coversDir, `ncm_${hash}.${ext}`);
      if (fs.existsSync(existing)) {
        return { filePath: existing, contentType: mime };
      }
    }

    const upstream = await fetch(sizedUrl, {
      headers: {
        Referer: 'https://music.163.com/',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36',
      },
    });

    if (!upstream.ok) {
      throw new Error(`Cover fetch failed (${upstream.status})`);
    }

    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
    const buffer = Buffer.from(await upstream.arrayBuffer());
    const filePath = path.join(this.coversDir, `ncm_${hash}.${ext}`);
    await fsp.writeFile(filePath, buffer);
    return { filePath, contentType };
  }
}
