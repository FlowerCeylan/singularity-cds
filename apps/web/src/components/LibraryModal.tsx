import { useEffect, useRef, useState } from 'react';
import type { HealthResponse, LibraryRoot, ScanResult } from '@vinyl/shared';
import { AlertCircle, Check, FolderOpen, FolderPlus, RefreshCw, Trash2, X } from 'lucide-react';
import { api } from '../api/client';

interface LibraryModalProps {
  open: boolean;
  onClose: () => void;
  health: HealthResponse | null;
  roots: LibraryRoot[];
  onRootsChanged: () => Promise<void>;
  onScanCompleted: (result: ScanResult) => Promise<void>;
}

export function LibraryModal({
  open,
  onClose,
  health,
  roots,
  onRootsChanged,
  onScanCompleted,
}: LibraryModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [absPath, setAbsPath] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      onClose();
    }
  };

  const handlePickMacos = async () => {
    setError(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const picked = await api.pickMacosFolder();
      if (!picked) return;
      await api.addRoot(picked.absPath, picked.label);
      await onRootsChanged();
      const scanRes = await api.scanLibrary(false);
      await onScanCompleted(scanRes);
      setStatusMessage(
        `已添加 "${picked.label}" 并完成扫描：+${scanRes.added} 新增，${scanRes.skipped} 未变更（${scanRes.durationMs}ms）`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法打开 Finder 选择文件夹');
    } finally {
      setBusy(false);
    }
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!absPath.trim()) return;
    setError(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const created = await api.addRoot(absPath.trim(), label.trim() || undefined);
      setAbsPath('');
      setLabel('');
      await onRootsChanged();
      const scanRes = await api.scanLibrary(false);
      await onScanCompleted(scanRes);
      setStatusMessage(
        `已添加 "${created.label}"：+${scanRes.added} 新增，${scanRes.updated} 更新（${scanRes.durationMs}ms）`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加目录失败');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (id: string) => {
    setError(null);
    setBusy(true);
    try {
      await api.removeRoot(id);
      await onRootsChanged();
      const scanRes = await api.scanLibrary(false);
      await onScanCompleted(scanRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : '移除目录失败');
    } finally {
      setBusy(false);
    }
  };

  const handleScan = async (force: boolean) => {
    setError(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const res = await api.scanLibrary(force);
      await onScanCompleted(res);
      setStatusMessage(
        `${force ? '全量' : '增量'}扫描完成：+${res.added} 新增 / ~${res.updated} 更新 / -${res.removed} 移除 / ${res.skipped} 跳过（${res.durationMs}ms）`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '扫描失败');
    } finally {
      setBusy(false);
    }
  };

  const isMacos = health?.platform === 'darwin';
  const hasDesktopPicker = typeof window !== 'undefined' && Boolean(window.vinylDesktop?.pickFolder);
  const canUseNativePicker = hasDesktopPicker || isMacos;

  return (
    <dialog
      ref={dialogRef}
      className="library-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={handleBackdropClick}
      aria-labelledby="library-dialog-title"
    >
      <div className="dialog-card">
        <header className="dialog-header">
          <div>
            <h2 id="library-dialog-title">本地无损曲库管理</h2>
            <p className="dialog-subtitle">
              支持 FLAC · WAV（含无标签 DAW 导出目录）· ALAC (.m4a) · AIFF · MP3 · AAC
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭窗口">
            <X size={18} />
          </button>
        </header>

        <div className="dialog-body">
          {canUseNativePicker && (
            <div className="macos-picker-banner">
              <div>
                <strong>{isMacos ? 'macOS Finder 快速导入' : '系统原生文件夹快速导入'}</strong>
                <p>直接唤起系统原生文件夹选择器，自动读取封面并按 22 分钟自动分 A/B 面。</p>
              </div>
              <button
                type="button"
                className="primary-btn"
                disabled={busy}
                onClick={handlePickMacos}
              >
                <FolderOpen size={15} />
                选择音乐文件夹
              </button>
            </div>
          )}

          <form className="manual-root-form" onSubmit={handleAddManual}>
            <div className="form-fields">
              <label className="field-group">
                <span>本地目录绝对路径（支持 ~ 开头）</span>
                <input
                  type="text"
                  value={absPath}
                  onChange={(e) => setAbsPath(e.target.value)}
                  placeholder={isMacos ? '~/Music/Lossless' : 'C:\\Users\\You\\Music\\Lossless'}
                  disabled={busy}
                />
              </label>
              <label className="field-group field-label-sm">
                <span>显示名称（可选）</span>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Hi-Res Archive"
                  disabled={busy}
                />
              </label>
            </div>
            <button type="submit" className="secondary-btn" disabled={busy || !absPath.trim()}>
              <FolderPlus size={15} />
              添加并扫描
            </button>
          </form>

          {error && (
            <div className="feedback-banner is-error" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}

          {statusMessage && (
            <div className="feedback-banner is-ok" role="status">
              <Check size={15} />
              <span>{statusMessage}</span>
            </div>
          )}

          <div className="roots-section">
            <div className="roots-header">
              <h3>已监听目录 ({roots.length})</h3>
              <div className="scan-actions">
                <button
                  type="button"
                  className="ghost-btn"
                  disabled={busy || roots.length === 0}
                  onClick={() => void handleScan(false)}
                >
                  <RefreshCw size={13} className={busy ? 'spin-icon' : ''} />
                  增量扫描
                </button>
                <button
                  type="button"
                  className="ghost-btn"
                  disabled={busy || roots.length === 0}
                  onClick={() => void handleScan(true)}
                >
                  强制重扫
                </button>
              </div>
            </div>

            {roots.length === 0 ? (
              <p className="empty-roots-hint">
                暂未配置音乐目录。添加任意包含 FLAC / WAV / ALAC 的目录后，唱片将自动上架。
              </p>
            ) : (
              <ul className="roots-list">
                {roots.map((root) => (
                  <li key={root.id} className="root-item">
                    <div className="root-info">
                      <span className="root-label">{root.label}</span>
                      <code className="root-path">{root.absPath}</code>
                    </div>
                    <button
                      type="button"
                      className="icon-btn danger"
                      disabled={busy}
                      onClick={() => void handleRemove(root.id)}
                      aria-label={`移除目录 ${root.label}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {health && (
            <footer className="diagnostics-bar">
              <span>Node {health.nodeVersion}</span>
              <span>·</span>
              <span>OS: {health.platform}</span>
              <span>·</span>
              <span className={health.ffmpegAvailable ? 'diag-ok' : 'diag-warn'}>
                ffmpeg: {health.ffmpegAvailable ? '已就绪 (ALAC 无损转码可用)' : '未安装 (brew install ffmpeg)'}
              </span>
            </footer>
          )}
        </div>
      </div>
    </dialog>
  );
}
