import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  NeteaseQualityLevel,
  NeteaseStatusResponse,
  NeteaseSyncResult,
} from '@vinyl/shared';
import {
  AlertCircle,
  Check,
  CloudDownload,
  Crown,
  KeyRound,
  LogOut,
  QrCode,
  RefreshCw,
  X,
} from 'lucide-react';
import { api } from '../api/client';

interface NeteaseModalProps {
  open: boolean;
  onClose: () => void;
  status: NeteaseStatusResponse | null;
  onStatusChanged: (status: NeteaseStatusResponse) => void;
  onSynced: (result: NeteaseSyncResult) => Promise<void>;
}

const QUALITY_OPTIONS: Array<{ value: NeteaseQualityLevel; label: string; desc: string }> = [
  { value: 'hires', label: 'Hi-Res 无损', desc: '最高 24bit / 96kHz FLAC（需黑胶 SVIP / VIP）' },
  { value: 'lossless', label: 'SQ 无损 FLAC', desc: 'CD 级 16bit / 44.1kHz FLAC（推荐黑胶 VIP）' },
  { value: 'exhigh', label: '极高 320kbps', desc: '高码率 MP3，加载极快' },
  { value: 'standard', label: '标准音质', desc: '128kbps 省流模式' },
];

function formatSyncTruncationHint(res: NeteaseSyncResult): string {
  const notes: string[] = [];
  const maxPl = res.limits?.maxPlaylists ?? 12;
  const maxTracks = res.limits?.maxTracksPerPlaylist ?? 48;
  const maxAlbums = res.limits?.maxSubscribedAlbums ?? 12;

  if (
    typeof res.totalPlaylistsAvailable === 'number' &&
    typeof res.syncedPlaylistsCount === 'number' &&
    res.totalPlaylistsAvailable > res.syncedPlaylistsCount
  ) {
    notes.push(`歌单上限 ${maxPl} 个（仅同步前 ${res.syncedPlaylistsCount}/${res.totalPlaylistsAvailable} 个）`);
  }
  if (typeof res.truncatedPlaylistsCount === 'number' && res.truncatedPlaylistsCount > 0) {
    notes.push(`${res.truncatedPlaylistsCount} 个歌单超过 ${maxTracks} 首已截断`);
  }
  if (
    typeof res.totalSubscribedAlbumsAvailable === 'number' &&
    res.totalSubscribedAlbumsAvailable > res.subscribedAlbums
  ) {
    notes.push(`收藏专辑上限 ${maxAlbums} 张（已同步 ${res.subscribedAlbums}/${res.totalSubscribedAlbumsAvailable} 张）`);
  }

  return notes.length > 0 ? `；为防风控已按默认上限截断：${notes.join('，')}` : '';
}

export function NeteaseModal({
  open,
  onClose,
  status,
  onStatusChanged,
  onSynced,
}: NeteaseModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [loginTab, setLoginTab] = useState<'qr' | 'cookie'>('qr');

  // QR state
  const [qrKey, setQrKey] = useState<string | null>(null);
  const [qrImg, setQrImg] = useState<string | null>(null);
  const [qrHint, setQrHint] = useState<string>('正在生成网易云登录二维码...');
  const [qrScannedUser, setQrScannedUser] = useState<{ nickname?: string; avatarUrl?: string } | null>(null);
  const [qrExpired, setQrExpired] = useState(false);

  // Cookie login state
  const [cookieInput, setCookieInput] = useState('');

  // Shared async status
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const loadQrCode = useCallback(async () => {
    setError(null);
    setSuccessMsg(null);
    setQrExpired(false);
    setQrScannedUser(null);
    setQrHint('正在生成网易云登录二维码...');
    setBusy(true);
    try {
      const res = await api.initNeteaseQr();
      setQrKey(res.key);
      setQrImg(res.qrImgBase64);
      setQrHint('请打开手机「网易云音乐」App 扫描上方二维码');
    } catch (err) {
      setQrKey(null);
      setQrImg(null);
      setError(err instanceof Error ? err.message : '生成二维码失败');
    } finally {
      setBusy(false);
    }
  }, []);

  // Automatically fetch QR code when opening modal in logged-out QR tab
  useEffect(() => {
    if (!open || status?.loggedIn || loginTab !== 'qr') return;
    void loadQrCode();
  }, [open, status?.loggedIn, loginTab, loadQrCode]);

  // Poll QR scan status every 2.2s while waiting
  useEffect(() => {
    if (!open || status?.loggedIn || loginTab !== 'qr' || !qrKey || qrExpired) {
      return;
    }

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await api.pollNeteaseQr(qrKey);
        if (cancelled) return;

        if (res.status === 'waiting') {
          setQrHint(res.message);
        } else if (res.status === 'scanned') {
          setQrHint(res.message);
          setQrScannedUser({ nickname: res.nickname, avatarUrl: res.avatarUrl });
        } else if (res.status === 'expired') {
          setQrExpired(true);
          setQrHint(res.message);
        } else if (res.status === 'risk_blocked') {
          setQrExpired(true);
          setError(res.message);
        } else if (res.status === 'authorized') {
          setQrKey(null);
          const freshStatus = await api.getNeteaseStatus();
          onStatusChanged(freshStatus);
          setSuccessMsg(`登录成功！欢迎回来，${freshStatus.profile?.nickname ?? 'VIP 乐迷'}。正在同步你的歌单与收藏专辑...`);
          // Auto-sync right after login for seamless experience
          setSyncing(true);
          try {
            const syncRes = await api.syncNeteaseLibrary();
            await onSynced(syncRes);
            const afterStatus = await api.getNeteaseStatus();
            onStatusChanged(afterStatus);
            setSuccessMsg(
              `已同步 ${syncRes.albums} 张网易云黑胶唱片（共 ${syncRes.tracks} 首曲目，包含 ${syncRes.playlists} 张歌单压片与 ${syncRes.subscribedAlbums} 张收藏专辑）${formatSyncTruncationHint(syncRes)}`,
            );
          } finally {
            setSyncing(false);
          }
        } else if (res.status === 'error') {
          setError(res.message);
        }
      } catch {
        // Transient network hiccup during polling; retry on next tick
      }
    };

    const timer = window.setInterval(() => void poll(), 2200);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, status?.loggedIn, loginTab, qrKey, qrExpired, onStatusChanged, onSynced]);

  const handleCookieSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cookieInput.trim()) return;
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await api.loginNeteaseCookie(cookieInput.trim());
      setCookieInput('');
      onStatusChanged(res.status);
      setSuccessMsg(`已通过 Cookie 登录：${res.profile.nickname}（${res.profile.vipLabel}）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cookie 验证失败');
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    setError(null);
    setSuccessMsg(null);
    setSyncing(true);
    try {
      const res = await api.syncNeteaseLibrary();
      await onSynced(res);
      const freshStatus = await api.getNeteaseStatus();
      onStatusChanged(freshStatus);
      setSuccessMsg(
        `同步完成：${res.albums} 张网易云黑胶唱片（共 ${res.tracks} 首曲目，耗时 ${(res.durationMs / 1000).toFixed(1)}s）${formatSyncTruncationHint(res)}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '同步曲库失败');
    } finally {
      setSyncing(false);
    }
  };

  const handleQualityChange = async (level: NeteaseQualityLevel) => {
    setError(null);
    try {
      const updated = await api.updateNeteaseSettings(level);
      onStatusChanged(updated);
      setSuccessMsg(`已切换网易云目标音质为 ${QUALITY_OPTIONS.find((o) => o.value === level)?.label}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '音质设置保存失败');
    }
  };

  const handleLogout = async () => {
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await api.logoutNetease();
      onStatusChanged(res.status);
      await onSynced({ albums: 0, tracks: 0, playlists: 0, subscribedAlbums: 0, durationMs: 0 });
      setSuccessMsg('已退出网易云音乐并清除本地凭证');
    } catch (err) {
      setError(err instanceof Error ? err.message : '退出失败');
    } finally {
      setBusy(false);
    }
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      onClose();
    }
  };

  const profile = status?.profile ?? null;

  return (
    <dialog
      ref={dialogRef}
      className="library-dialog netease-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={handleBackdropClick}
      aria-labelledby="netease-dialog-title"
    >
      <div className="dialog-card">
        <header className="dialog-header">
          <div>
            <h2 id="netease-dialog-title">网易云音乐 VIP 连接与曲库同步</h2>
            <p className="dialog-subtitle">
              通过本地隔离的开放 API 适配器登录，凭证仅保存于本机数据目录（macOS/Linux 自动设置 chmod 600，Windows 依赖用户目录权限）
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭窗口">
            <X size={18} />
          </button>
        </header>

        <div className="dialog-body">
          {status?.loggedIn && profile ? (
            <>
              {/* Logged-In VIP Account Card */}
              <div className="ncm-profile-card">
                <div className="ncm-profile-left">
                  {profile.avatarUrl ? (
                    <img
                      src={profile.avatarUrl}
                      alt={profile.nickname}
                      className="ncm-avatar"
                    />
                  ) : (
                    <div className="ncm-avatar-fallback">{profile.nickname.slice(0, 1)}</div>
                  )}
                  <div className="ncm-profile-meta">
                    <div className="ncm-name-row">
                      <strong>{profile.nickname}</strong>
                      <span className={`ncm-vip-badge ${profile.isVip ? 'is-vip' : ''}`}>
                        <Crown size={11} />
                        {profile.vipLabel}
                      </span>
                    </div>
                    <span className="ncm-sync-sub">
                      已压制 {status.syncedAlbumCount} 张云端黑胶唱片
                      {status.lastSyncedAt
                        ? ` · 上次同步 ${new Date(status.lastSyncedAt).toLocaleTimeString()}`
                        : ''}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  className="ghost-btn"
                  disabled={busy || syncing}
                  onClick={() => void handleLogout()}
                >
                  <LogOut size={14} />
                  退出登录
                </button>
              </div>

              {/* Audio Quality Tier Selector */}
              <div className="ncm-quality-section">
                <h3>流媒体无损音质偏好</h3>
                <div className="ncm-quality-grid">
                  {QUALITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`ncm-quality-card ${status.preferredLevel === opt.value ? 'is-selected' : ''}`}
                      onClick={() => void handleQualityChange(opt.value)}
                    >
                      <strong>{opt.label}</strong>
                      <span>{opt.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* One-Click Sync Action */}
              <div className="ncm-sync-bar">
                <p>
                  自动同步「我喜欢的音乐」、自建/收藏歌单（超过 12 首自动压制为 Disc 1 / Disc 2 并自动分 A/B 面）及收藏专辑。
                </p>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={syncing}
                  onClick={() => void handleSync()}
                >
                  <CloudDownload size={15} className={syncing ? 'spin-icon' : ''} />
                  {syncing ? '正在同步云端曲库...' : '立即同步歌单与专辑'}
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Login Method Tabs */}
              <div className="ncm-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={loginTab === 'qr'}
                  className={`ncm-tab-btn ${loginTab === 'qr' ? 'is-active' : ''}`}
                  onClick={() => setLoginTab('qr')}
                >
                  <QrCode size={14} />
                  App 扫码登录（推荐）
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={loginTab === 'cookie'}
                  className={`ncm-tab-btn ${loginTab === 'cookie' ? 'is-active' : ''}`}
                  onClick={() => setLoginTab('cookie')}
                >
                  <KeyRound size={14} />
                  MUSIC_U Cookie 导入（风控兜底）
                </button>
              </div>

              {loginTab === 'qr' ? (
                <div className="ncm-qr-stage">
                  <div className={`ncm-qr-frame ${qrExpired ? 'is-expired' : ''}`}>
                    {qrImg ? (
                      <img src={qrImg} alt="网易云音乐扫码登录二维码" />
                    ) : (
                      <div className="ncm-qr-placeholder">
                        <RefreshCw size={24} className={busy ? 'spin-icon' : ''} />
                      </div>
                    )}
                    {qrExpired && (
                      <button
                        type="button"
                        className="ncm-qr-refresh-overlay"
                        onClick={() => void loadQrCode()}
                      >
                        <RefreshCw size={18} />
                        <span>点击刷新二维码</span>
                      </button>
                    )}
                  </div>

                  <div className="ncm-qr-status">
                    {qrScannedUser?.nickname && (
                      <span className="ncm-scanned-user">已识别账号：{qrScannedUser.nickname}</span>
                    )}
                    <p>{qrHint}</p>
                    <button
                      type="button"
                      className="ghost-btn"
                      disabled={busy}
                      onClick={() => void loadQrCode()}
                    >
                      <RefreshCw size={13} className={busy ? 'spin-icon' : ''} />
                      重新生成二维码
                    </button>
                  </div>
                </div>
              ) : (
                <form className="ncm-cookie-form" onSubmit={handleCookieSubmit}>
                  <p className="ncm-cookie-help">
                    若扫码遇到网易云网络风控（-462 / 8821），可在浏览器打开{' '}
                    <code>music.163.com</code> 登录会员后，按 F12 → Application → Cookies 复制{' '}
                    <code>MUSIC_U</code> 的值粘贴在下方：
                  </p>
                  <textarea
                    rows={3}
                    value={cookieInput}
                    onChange={(e) => setCookieInput(e.target.value)}
                    placeholder="直接粘贴 MUSIC_U 值，或完整 MUSIC_U=...; __csrf=... 字符串"
                    disabled={busy}
                  />
                  <button
                    type="submit"
                    className="primary-btn"
                    disabled={busy || cookieInput.trim().length < 10}
                  >
                    <KeyRound size={14} />
                    {busy ? '正在验证 VIP 凭证...' : '验证并登录网易云'}
                  </button>
                </form>
              )}
            </>
          )}

          {error && (
            <div className="feedback-banner is-error" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="feedback-banner is-ok" role="status">
              <Check size={15} />
              <span>{successMsg}</span>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
