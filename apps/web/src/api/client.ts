import type {
  HealthResponse,
  LibraryRoot,
  NeteaseProfile,
  NeteaseQrInitResponse,
  NeteaseQrStatusResponse,
  NeteaseQualityLevel,
  NeteaseStatusResponse,
  NeteaseSyncResult,
  NeteaseTrackStreamMeta,
  RecordAlbum,
  ScanResult,
  Track,
  UpdatePressingInput,
} from '@vinyl/shared';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const payload = (await res.json()) as { error?: string };
      if (payload.error) message = payload.error;
    } catch {
      // ignore non-JSON error
    }
    throw new Error(message);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export const api = {
  getHealth: () => requestJson<HealthResponse>('/api/health'),

  listRoots: () => requestJson<LibraryRoot[]>('/api/roots'),

  addRoot: (absPath: string, label?: string) =>
    requestJson<LibraryRoot>('/api/roots', {
      method: 'POST',
      body: JSON.stringify({ absPath, label }),
    }),

  removeRoot: (id: string) =>
    requestJson<void>(`/api/roots/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  pickMacosFolder: async (): Promise<{ absPath: string; label: string } | null> => {
    if (typeof window !== 'undefined' && window.vinylDesktop?.pickFolder) {
      return window.vinylDesktop.pickFolder();
    }
    const res = await fetch('/api/roots/pick-macos', { method: 'POST' });
    if (res.status === 204) return null;
    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(payload.error || 'Folder picker unavailable');
    }
    return (await res.json()) as { absPath: string; label: string };
  },

  scanLibrary: (force = false) =>
    requestJson<ScanResult>('/api/library/scan', {
      method: 'POST',
      body: JSON.stringify({ force }),
    }),

  listAlbums: (params?: { source?: 'all' | 'local' | 'netease'; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.source && params.source !== 'all') qs.set('source', params.source);
    if (params?.q?.trim()) qs.set('q', params.q.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<RecordAlbum[]>(`/api/library/albums${suffix}`);
  },

  updatePressing: (albumId: string, input: UpdatePressingInput) =>
    requestJson<RecordAlbum>(`/api/library/albums/${encodeURIComponent(albumId)}/pressing`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  getTrackStreamUrl: (track: Pick<Track, 'id' | 'source'>) => {
    if (track.source === 'netease') {
      return `/api/stream/netease/${encodeURIComponent(track.id)}`;
    }
    return `/api/stream/local/${encodeURIComponent(track.id)}`;
  },

  // NetEase Cloud Music VIP endpoints
  getNeteaseStatus: () => requestJson<NeteaseStatusResponse>('/api/netease/status'),

  initNeteaseQr: () =>
    requestJson<NeteaseQrInitResponse>('/api/netease/qr/init', { method: 'POST' }),

  pollNeteaseQr: (key: string) =>
    requestJson<NeteaseQrStatusResponse>(
      `/api/netease/qr/status?key=${encodeURIComponent(key)}`,
    ),

  loginNeteaseCookie: (cookie: string) =>
    requestJson<{ profile: NeteaseProfile; status: NeteaseStatusResponse }>(
      '/api/netease/login/cookie',
      {
        method: 'POST',
        body: JSON.stringify({ cookie }),
      },
    ),

  logoutNetease: () =>
    requestJson<{ ok: boolean; status: NeteaseStatusResponse }>('/api/netease/logout', {
      method: 'POST',
    }),

  updateNeteaseSettings: (preferredLevel: NeteaseQualityLevel) =>
    requestJson<NeteaseStatusResponse>('/api/netease/settings', {
      method: 'PATCH',
      body: JSON.stringify({ preferredLevel }),
    }),

  syncNeteaseLibrary: () =>
    requestJson<NeteaseSyncResult>('/api/netease/sync', { method: 'POST' }),

  getNeteaseTrackMeta: (trackId: string) =>
    requestJson<NeteaseTrackStreamMeta>(
      `/api/netease/track-meta/${encodeURIComponent(trackId)}`,
    ),
};
