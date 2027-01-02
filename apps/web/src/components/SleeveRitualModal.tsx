import { useEffect, useRef, useState } from 'react';
import type { RecordAlbum } from '@vinyl/shared';
import { Disc3, Layers, RotateCcw, X } from 'lucide-react';
import { foleyEngine } from '../audio/FoleyEngine';
import { formatDuration } from '../utils/turntableMath';

interface SleeveRitualModalProps {
  album: RecordAlbum | null;
  currentLoadedAlbum: RecordAlbum | null;
  dustCoverOpen: boolean;
  isBusyRitual: boolean;
  onClose: () => void;
  onOpenDustCover: () => void;
  onEjectCurrentRecord: () => Promise<void>;
  onPlaceExtractedRecord: (album: RecordAlbum) => void;
}

/**
 * Tactile 12" cardboard jacket & rice-paper inner sleeve extraction ritual.
 * Preserves the authentic physical steps before a vinyl LP meets the turntable spindle:
 *   1. Inspect outer jacket & pull the 180g vinyl disc clear of its paper inner sleeve
 *   2. Ensure the acrylic dust cover is lifted open
 *   3. If another LP occupies the rubber mat, lift arm / brake platter / return it to its sleeve first
 *   4. Seat the extracted disc onto the center spindle & prop the jacket on the desk stand
 */
export function SleeveRitualModal({
  album,
  currentLoadedAlbum,
  dustCoverOpen,
  isBusyRitual,
  onClose,
  onOpenDustCover,
  onEjectCurrentRecord,
  onPlaceExtractedRecord,
}: SleeveRitualModalProps) {
  const [pullProgress, setPullProgress] = useState(0);
  const [draggingDisc, setDraggingDisc] = useState(false);
  const dragStartRef = useRef<{ x: number; startProgress: number } | null>(null);
  const lastSoundBucketRef = useRef(0);

  useEffect(() => {
    setPullProgress(0);
    setDraggingDisc(false);
    lastSoundBucketRef.current = 0;
  }, [album?.id]);

  useEffect(() => {
    if (!album) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [album, onClose]);

  if (!album) return null;

  const isExtracted = pullProgress >= 0.85;
  const hasOtherLoaded = Boolean(currentLoadedAlbum && currentLoadedAlbum.id !== album.id);
  const isAlreadyMounted = Boolean(currentLoadedAlbum && currentLoadedAlbum.id === album.id);
  const waxColor = album.pressing?.vinylColor || '#111113';

  const triggerSlideFoley = (nextProgress: number) => {
    const bucket = Math.floor(nextProgress * 4);
    if (bucket !== lastSoundBucketRef.current && nextProgress > 0.08) {
      lastSoundBucketRef.current = bucket;
      foleyEngine.playSleeveSlide(0.75 + nextProgress * 0.45);
    }
  };

  const handleDiscPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingDisc(true);
    dragStartRef.current = { x: e.clientX, startProgress: pullProgress };
    foleyEngine.playSleeveSlide(0.65);
  };

  const handleDiscPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const next = Math.max(0, Math.min(1, dragStartRef.current.startProgress + dx / 185));
    setPullProgress(next);
    triggerSlideFoley(next);
  };

  const handleDiscPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    dragStartRef.current = null;
    setDraggingDisc(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
    if (pullProgress >= 0.78) {
      setPullProgress(1);
    }
  };

  const sideACount = album.tracks.filter((t) => t.side === 'A').length;
  const sideBCount = album.tracks.filter((t) => t.side === 'B').length;
  const primaryFormat = album.tracks[0]?.quality.tierLabel || 'Lossless Master';

  return (
    <div
      className="sleeve-ritual-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`取出黑胶唱片：${album.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sleeve-ritual-bench">
        <button
          type="button"
          className="ritual-close-btn"
          onClick={onClose}
          aria-label="放回唱片箱"
        >
          <X size={16} />
        </button>

        <div className="ritual-header">
          <span className="ritual-eyebrow">SLEEVE INSPECTION &amp; EXTRACTION BENCH</span>
          <h2>{album.title}</h2>
          <p>
            {album.artist}
            {album.year ? ` · ${album.year}` : ''} · {primaryFormat} ·{' '}
            {sideACount > 0 ? `Side A (${sideACount})` : ''}
            {sideBCount > 0 ? ` / Side B (${sideBCount})` : ''} · {formatDuration(album.totalDuration)}
          </p>
        </div>

        {/* Interactive 12" Outer Jacket + Rice-Paper Inner Sleeve + 180g Vinyl Pull Stage */}
        <div className="ritual-stage">
          <div className="ritual-sleeve-assembly">
            {/* Translucent anti-static rice-paper inner sleeve peeking slightly out */}
            <div
              className="ritual-inner-paper"
              style={{
                transform: `translateX(${(pullProgress * 46).toFixed(1)}px)`,
              }}
              aria-hidden="true"
            />

            {/* Draggable 180g Vinyl Record sliding out of the sleeve */}
            <div
              className={`ritual-vinyl-disc ${draggingDisc ? 'is-dragging' : ''} ${isExtracted ? 'is-free' : ''}`}
              style={
                {
                  '--wax-color': waxColor,
                  transform: `translateX(${(26 + pullProgress * 188).toFixed(1)}px) rotate(${(pullProgress * 34).toFixed(1)}deg)`,
                } as React.CSSProperties
              }
              onPointerDown={handleDiscPointerDown}
              onPointerMove={handleDiscPointerMove}
              onPointerUp={handleDiscPointerUp}
              title="按住黑胶边缘向右缓缓抽出"
            >
              <div className="ritual-disc-sheen" />
              <div className="ritual-disc-label">
                {album.coverUrl ? (
                  <img src={album.coverUrl} alt="" draggable={false} />
                ) : (
                  <Disc3 size={28} />
                )}
                <span className="ritual-spindle-hole" />
              </div>
              {!isExtracted && (
                <span className="ritual-pull-hint">向右抽出 →</span>
              )}
            </div>

            {/* 12" Cardboard Outer Jacket */}
            <div className="ritual-outer-jacket">
              <div className="ritual-spine-crease" aria-hidden="true" />
              {album.coverUrl ? (
                <img src={album.coverUrl} alt={album.title} draggable={false} />
              ) : (
                <div className="ritual-jacket-fallback">
                  <Disc3 size={42} />
                  <strong>{album.title}</strong>
                  <span>{album.artist}</span>
                </div>
              )}
              <div className="ritual-jacket-ringwear" aria-hidden="true" />
            </div>
          </div>

          {/* Fine manual pull slider (accessible fallback & smooth fine control) */}
          <div className="ritual-pull-meter">
            <span>{isExtracted ? '黑胶已完全抽出纸袋' : '按住右侧唱片边缘向右抽出（或拖动下方推条）'}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(pullProgress * 100)}
              onChange={(e) => {
                const next = Number(e.target.value) / 100;
                setPullProgress(next);
                triggerSlideFoley(next);
              }}
              aria-label="抽出黑胶进度"
            />
          </div>
        </div>

        {/* Authentic Step-by-Step Physical Checklist Before Seating on Spindle */}
        <div className="ritual-steps-bar">
          <div className={`ritual-step-pill ${isExtracted ? 'is-complete' : 'is-pending'}`}>
            <span className="step-index">01</span>
            <span>{isExtracted ? '已抽出 180g 唱片' : '从防静电纸袋中抽出黑胶'}</span>
          </div>

          <div className={`ritual-step-pill ${dustCoverOpen ? 'is-complete' : 'is-blocked'}`}>
            <span className="step-index">02</span>
            <span>{dustCoverOpen ? '亚克力防尘盖已开启' : '防尘盖闭合中（需先掀开）'}</span>
            {!dustCoverOpen && (
              <button
                type="button"
                className="ritual-inline-btn"
                onClick={onOpenDustCover}
              >
                <Layers size={12} />
                掀开防尘盖
              </button>
            )}
          </div>

          <div className={`ritual-step-pill ${!hasOtherLoaded ? 'is-complete' : 'is-blocked'}`}>
            <span className="step-index">03</span>
            <span>
              {isAlreadyMounted
                ? '该唱片已在转盘上'
                : hasOtherLoaded
                  ? `盘面占用中：《${currentLoadedAlbum?.title}》`
                  : '橡胶避震盘面空闲'}
            </span>
            {hasOtherLoaded && (
              <button
                type="button"
                className="ritual-inline-btn"
                disabled={isBusyRitual}
                onClick={() => void onEjectCurrentRecord()}
              >
                <RotateCcw size={12} />
                {isBusyRitual ? '正在收碟...' : '先收起旧唱片'}
              </button>
            )}
          </div>
        </div>

        <div className="ritual-footer">
          <button type="button" className="ghost-btn" onClick={onClose}>
            塞回纸袋放回木箱
          </button>

          <button
            type="button"
            className="brass-action-btn"
            disabled={!isExtracted || !dustCoverOpen || hasOtherLoaded || isAlreadyMounted || isBusyRitual}
            onClick={() => onPlaceExtractedRecord(album)}
          >
            <Disc3 size={15} />
            <span>
              {isAlreadyMounted
                ? '已在唱盘上'
                : !isExtracted
                  ? '请先抽出黑胶'
                  : !dustCoverOpen
                    ? '请先掀开防尘盖'
                    : hasOtherLoaded
                      ? '请先收起盘上旧碟'
                      : '轻放上转盘主轴，封套立于桌面架'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
