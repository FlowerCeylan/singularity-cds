import type { RecordAlbum, Track } from '@vinyl/shared';
import { Disc3, Radio, Sparkles } from 'lucide-react';
import { formatDuration } from '../utils/turntableMath';

const VINYL_PRESSING_SWATCHES = [
  { name: '180g Classic Black', hex: '#111113' },
  { name: 'Amber Smoke', hex: '#4c2c14' },
  { name: 'Midnight Cobalt', hex: '#132444' },
  { name: 'Crimson Wax', hex: '#4f1219' },
  { name: 'Forest Moss', hex: '#143326' },
];

interface QualityPanelProps {
  album: RecordAlbum | null;
  activeSide: 'A' | 'B';
  activeTrack: Track | null;
  currentTrackIndex: number;
  currentTimeSec: number;
  isPlaying: boolean;
  analogFxEnabled: boolean;
  onSelectSide: (side: 'A' | 'B') => void;
  onSelectTrack: (trackIndex: number) => void;
  onChangeVinylColor: (hex: string) => void;
}

export function QualityPanel({
  album,
  activeSide,
  activeTrack,
  currentTrackIndex,
  currentTimeSec,
  isPlaying,
  analogFxEnabled,
  onSelectSide,
  onSelectTrack,
  onChangeVinylColor,
}: QualityPanelProps) {
  const sideTracks = album ? album.tracks.filter((t) => t.side === activeSide) : [];
  const quality = activeTrack?.quality;
  const activeVinylColor = album?.pressing?.vinylColor || '#111113';

  return (
    <aside className="quality-panel" aria-label="Audio signal readout and tracklist">
      <div className="panel-header">
        <div className="panel-title-row">
          <Radio size={15} className="accent-icon" />
          <h2 className="panel-heading">SIGNAL MONITOR</h2>
        </div>
        <span
          className={`signal-badge ${analogFxEnabled ? 'is-analog' : ''}`}
          title={
            analogFxEnabled
              ? 'Analog FX active (subtle tube warmth + surface crackle)'
              : 'Main Web Audio playback path has zero forced EQ or coloration'
          }
        >
          {analogFxEnabled ? 'ANALOG FX' : 'PURE DIRECT'}
        </span>
      </div>

      {/* Real-time Audio Quality Readout */}
      <div className="signal-readout">
        {quality ? (
          <>
            <div className="signal-tier-row">
              <span className={`format-pill ${quality.lossless ? 'is-lossless' : ''}`}>
                {quality.format}
                {activeTrack?.needsTranscode ? ' → FLAC' : ''}
              </span>
              {activeTrack?.source === 'netease' && (
                <span className="source-pill is-netease">网易云 VIP</span>
              )}
              {activeTrack?.isTrial && (
                <span className="trial-pill" title="该曲目当前仅返回 30 秒 VIP 试听片段">
                  30s 试听片段
                </span>
              )}
              <span className="tier-label">{quality.tierLabel}</span>
            </div>

            <div className="spec-grid">
              <div className="spec-cell">
                <span className="spec-label">SAMPLE RATE</span>
                <span className="spec-value">
                  {quality.sampleRate
                    ? `${(quality.sampleRate / 1000).toFixed(quality.sampleRate % 1000 === 0 ? 0 : 1)} kHz`
                    : '—'}
                </span>
              </div>
              <div className="spec-cell">
                <span className="spec-label">BIT DEPTH</span>
                <span className="spec-value">
                  {quality.bitDepth ? `${quality.bitDepth}-bit` : quality.lossless ? 'PCM' : 'Lossy'}
                </span>
              </div>
              <div className="spec-cell">
                <span className="spec-label">BITRATE</span>
                <span className="spec-value">
                  {quality.bitrate ? `${quality.bitrate} kbps` : '—'}
                </span>
              </div>
            </div>
          </>
        ) : (
          <div className="signal-empty">
            <Disc3 size={18} />
            <span>Drop a record onto the platter to inspect lossless stream metrics</span>
          </div>
        )}
      </div>

      {/* Active Record Info & Side Selector */}
      {album && (
        <div className="album-monitor-section">
          <div className="now-spinning-meta">
            <div className="now-spinning-titles">
              <h3 className="now-album-title">{album.title}</h3>
              <p className="now-album-artist">
                {album.artist}
                {album.year ? ` · ${album.year}` : ''}
              </p>
            </div>
            <div className="side-switcher" role="group" aria-label="Vinyl side selector">
              <button
                type="button"
                className={`side-btn ${activeSide === 'A' ? 'is-active' : ''}`}
                onClick={() => onSelectSide('A')}
              >
                SIDE A
              </button>
              <button
                type="button"
                className={`side-btn ${activeSide === 'B' ? 'is-active' : ''}`}
                disabled={!album.hasSideB}
                onClick={() => onSelectSide('B')}
                title={album.hasSideB ? 'Flip disc to Side B' : 'Single-sided pressing (<= 22 min)'}
              >
                SIDE B
              </button>
            </div>
          </div>

          {/* Vinyl Pressing Wax Tint */}
          <div className="pressing-row">
            <span className="pressing-label">
              <Sparkles size={12} /> WAX PRESSING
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

          {/* Active Side Tracklist */}
          <ol className="tracklist">
            {sideTracks.map((track, idx) => {
              const isCurrent = idx === currentTrackIndex;
              return (
                <li key={track.id}>
                  <button
                    type="button"
                    className={`track-row ${isCurrent ? 'is-current' : ''}`}
                    onClick={() => onSelectTrack(idx)}
                  >
                    <span className="track-index">
                      {isCurrent && isPlaying ? '▶' : String(track.trackNo || idx + 1).padStart(2, '0')}
                    </span>
                    <span className="track-title-wrap">
                      <span className="track-title">{track.title}</span>
                      <span className="track-sub">
                        {track.quality.format}
                        {track.quality.bitDepth ? ` ${track.quality.bitDepth}b` : ''}
                        {track.quality.sampleRate
                          ? `/${(track.quality.sampleRate / 1000).toFixed(track.quality.sampleRate % 1000 === 0 ? 0 : 1)}k`
                          : ''}
                      </span>
                    </span>
                    <span className="track-time">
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
      )}
    </aside>
  );
}
