import type { RecordAlbum, Track } from '@vinyl/shared';
import { Disc3, Sparkles, X } from 'lucide-react';
import { formatDuration } from '../utils/turntableMath';

const VINYL_PRESSING_SWATCHES = [
  { name: '180g Classic Black', hex: '#111113' },
  { name: 'Amber Smoke', hex: '#4c2c14' },
  { name: 'Midnight Cobalt', hex: '#132444' },
  { name: 'Crimson Wax', hex: '#4f1219' },
  { name: 'Forest Moss', hex: '#143326' },
];

interface QualityPanelProps {
  open: boolean;
  album: RecordAlbum | null;
  activeSide: 'A' | 'B';
  activeTrack: Track | null;
  currentTrackIndex: number;
  currentTimeSec: number;
  isPlaying: boolean;
  analogFxEnabled: boolean;
  onClose: () => void;
  onSelectSide: (side: 'A' | 'B') => void;
  onSelectTrack: (trackIndex: number) => void;
  onChangeVinylColor: (hex: string) => void;
}

/**
 * On-demand Archival Letterpress Liner Notes & Japanese OBI Insert Card.
 * Opens only when clicking the 3D "Now Spinning" jacket stand or pressing [N].
 */
export function QualityPanel({
  open,
  album,
  activeSide,
  activeTrack,
  currentTrackIndex,
  currentTimeSec,
  isPlaying,
  analogFxEnabled,
  onClose,
  onSelectSide,
  onSelectTrack,
  onChangeVinylColor,
}: QualityPanelProps) {
  if (!open) return null;

  const sideTracks = album ? album.tracks.filter((t) => t.side === activeSide) : [];
  const quality = activeTrack?.quality;
  const activeVinylColor = album?.pressing?.vinylColor || '#111113';
  const catalogCode = album?.pressing?.catalogNumber || 'SGL-180G-ST';

  return (
    <div
      className="immersive-drawer-backdrop is-right"
      role="dialog"
      aria-modal="true"
      aria-label="黑胶印刷曲目单与母带规格"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="liner-notes-folio">
        <div className="obi-strip" aria-hidden="true">
          <span className="obi-brand">SINGULARITY</span>
          <span className="obi-vertical-text">
            {album
              ? activeTrack?.source === 'netease'
                ? '高解析度云端黑胶压制盘 · 180g'
                : '直驱发烧母带无损压制 · 180g'
              : 'ARCHIVAL LINER FOLIO'}
          </span>
          <span className="obi-code">{analogFxEnabled ? 'TUBE' : 'DIRECT'}</span>
        </div>

        <div className="folio-paper-sheet">
          <div className="folio-top-stamp">
            <span className="folio-cat-no">{catalogCode}</span>
            <div className="folio-top-right">
              <span className="folio-signal-stamp">
                {analogFxEnabled ? '12AX7 TUBE PHONO' : 'PURE DIRECT PCM'}
              </span>
              <button
                type="button"
                className="folio-close-btn"
                onClick={onClose}
                aria-label="收起曲目内页"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {album ? (
            <>
              <header className="folio-album-header">
                <div className="folio-title-block">
                  <h2 className="folio-album-title">{album.title}</h2>
                  <p className="folio-album-artist">
                    {album.artist}
                    {album.year ? ` — ${album.year}` : ''}
                  </p>
                </div>

                <div className="folio-side-tabs" role="group" aria-label="Vinyl side selector">
                  <button
                    type="button"
                    className={`folio-side-btn ${activeSide === 'A' ? 'is-active' : ''}`}
                    onClick={() => onSelectSide('A')}
                  >
                    SIDE A
                  </button>
                  <button
                    type="button"
                    className={`folio-side-btn ${activeSide === 'B' ? 'is-active' : ''}`}
                    disabled={!album.hasSideB}
                    onClick={() => onSelectSide('B')}
                    title={album.hasSideB ? '按真实流程停盘并翻转至 B 面' : '单面压制唱片 (<= 22 分钟)'}
                  >
                    SIDE B
                  </button>
                </div>
              </header>

              <div className="folio-master-stamp">
                <div className="stamp-cell">
                  <span className="stamp-key">FORMAT</span>
                  <strong className="stamp-val">
                    {quality ? `${quality.format}${activeTrack?.needsTranscode ? ' → FLAC' : ''}` : '—'}
                  </strong>
                </div>
                <div className="stamp-cell">
                  <span className="stamp-key">SAMPLE</span>
                  <strong className="stamp-val">
                    {quality?.sampleRate
                      ? `${(quality.sampleRate / 1000).toFixed(quality.sampleRate % 1000 === 0 ? 0 : 1)} kHz`
                      : '—'}
                  </strong>
                </div>
                <div className="stamp-cell">
                  <span className="stamp-key">DEPTH</span>
                  <strong className="stamp-val">
                    {quality?.bitDepth ? `${quality.bitDepth}-BIT` : quality?.lossless ? 'PCM' : 'LOSSY'}
                  </strong>
                </div>
                <div className="stamp-cell">
                  <span className="stamp-key">RATE</span>
                  <strong className="stamp-val">
                    {quality?.bitrate ? `${quality.bitrate}k` : '—'}
                  </strong>
                </div>
              </div>

              {activeTrack?.isTrial && (
                <div className="folio-trial-notice">
                  当前曲目为网易云 30 秒 VIP 试听压制片段
                </div>
              )}

              <div className="folio-tracklist-section">
                <div className="folio-section-rule">
                  <span>PROGRAM — SIDE {activeSide}</span>
                  <span>CLICK TO CUE ARM</span>
                </div>

                <ol className="folio-tracklist">
                  {sideTracks.map((track, idx) => {
                    const isCurrent = idx === currentTrackIndex;
                    return (
                      <li key={track.id}>
                        <button
                          type="button"
                          className={`folio-track-row ${isCurrent ? 'is-current' : ''}`}
                          onClick={() => onSelectTrack(idx)}
                        >
                          <span className="folio-track-no">
                            {isCurrent && isPlaying
                              ? '◆'
                              : String(track.trackNo || idx + 1).padStart(2, '0')}
                          </span>
                          <span className="folio-track-name" title={track.title}>
                            {track.title}
                          </span>
                          <span className="folio-dotted-leader" aria-hidden="true" />
                          <span className="folio-track-dur">
                            {isCurrent
                              ? `${formatDuration(currentTimeSec)} / ${formatDuration(track.duration)}`
                              : formatDuration(track.duration)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>

              <div className="folio-wax-footer">
                <span className="folio-wax-label">
                  <Sparkles size={11} />
                  180g WAX COMPOUND
                </span>
                <div className="swatch-row">
                  {VINYL_PRESSING_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      className={`wax-swatch ${activeVinylColor.toLowerCase() === swatch.hex ? 'is-selected' : ''}`}
                      style={{ backgroundColor: swatch.hex }}
                      title={swatch.name}
                      aria-label={`Set vinyl pressing to ${swatch.name}`}
                      onClick={() => onChangeVinylColor(swatch.hex)}
                    />
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="folio-empty-card">
              <Disc3 size={28} className="folio-empty-icon" />
              <h3>LINER NOTES FOLIO</h3>
              <p>
                点击桌角左侧的 3D 实木唱片箱挑选一张黑胶，抽出纸袋轻放上主轴后，此处将展开该唱片的印刷曲目单与母带规格。
              </p>
              <div className="folio-ritual-guide">
                <span>物理操作指引：</span>
                <ol>
                  <li>点击唱机左前方 POWER 旋钮通电，点亮频闪灯与 3D 模拟 VU 表</li>
                  <li>点击透明亚克力防尘盖将其掀开</li>
                  <li>点击左侧 3D 木箱抽碟放盘，按下 START 启动转盘</li>
                  <li>拖动 3D 唱头提把落针，或点击右侧 3D 胆前级旋钮与电子管调音</li>
                </ol>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
