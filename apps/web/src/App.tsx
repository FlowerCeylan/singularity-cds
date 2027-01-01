import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import type {
  HealthResponse,
  LibraryRoot,
  NeteaseStatusResponse,
  PlinthFinish,
  RecordAlbum,
  ScanResult,
  Track,
  TurntableRPM,
} from '@vinyl/shared';
import { Cloud, Crown, Disc3, FolderPlus, RefreshCw } from 'lucide-react';
import { api } from './api/client';
import { audioEngine } from './audio/AudioEngine';
import { foleyEngine } from './audio/FoleyEngine';
import { LibraryModal } from './components/LibraryModal';
import { NeteaseModal } from './components/NeteaseModal';
import { QualityPanel } from './components/QualityPanel';
import { RecordShelf, type ShelfSourceFilter } from './components/RecordShelf';
import { TurntableDeck } from './components/TurntableDeck';

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [roots, setRoots] = useState<LibraryRoot[]>([]);
  const [neteaseStatus, setNeteaseStatus] = useState<NeteaseStatusResponse | null>(null);
  const [albums, setAlbums] = useState<RecordAlbum[]>([]);
  const [sourceFilter, setSourceFilter] = useState<ShelfSourceFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [libraryModalOpen, setLibraryModalOpen] = useState(false);
  const [neteaseModalOpen, setNeteaseModalOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Active platter & playback state
  const [loadedAlbumId, setLoadedAlbumId] = useState<string | null>(null);
  const [activeSide, setActiveSide] = useState<'A' | 'B'>('A');
  const [currentTrackIndex, setCurrentTrackIndex] = useState(0);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [flipTrigger, setFlipTrigger] = useState(0);

  // Hardware controls
  const [powerOn, setPowerOn] = useState(true);
  const [spinning, setSpinning] = useState(false);
  const [rpm, setRpm] = useState<TurntableRPM>(33.333);
  const [pitchPercent, setPitchPercent] = useState(0);
  const [cueLeverUp, setCueLeverUp] = useState(true);
  const [autoReturn, setAutoReturn] = useState(true);
  const [dustCoverOpen, setDustCoverOpen] = useState(true);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [plinthFinish, setPlinthFinish] = useState<PlinthFinish>('silver');

  // Opt-in Analog FX (strictly bypassed by default -> Pure Direct!)
  const [analogFxEnabled, setAnalogFxEnabled] = useState(false);
  const [warmthLevel, setWarmthLevel] = useState(0.35);
  const [crackleLevel, setCrackleLevel] = useState(0.28);
  const [foleyEnabled, setFoleyEnabled] = useState(true);

  const [draggingAlbum, setDraggingAlbum] = useState<RecordAlbum | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );

  // Keep loadedAlbum visible even if user switches shelf filter tabs
  const [pinnedAlbum, setPinnedAlbum] = useState<RecordAlbum | null>(null);
  const loadedAlbum = useMemo(
    () => albums.find((a) => a.id === loadedAlbumId) ?? (pinnedAlbum?.id === loadedAlbumId ? pinnedAlbum : null),
    [albums, loadedAlbumId, pinnedAlbum],
  );

  const sideTracks = useMemo(() => {
    if (!loadedAlbum) return [];
    const filtered = loadedAlbum.tracks.filter((t) => t.side === activeSide);
    return filtered.length > 0 ? filtered : loadedAlbum.tracks;
  }, [loadedAlbum, activeSide]);

  const activeTrack = sideTracks[currentTrackIndex] ?? null;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshLibrary = useCallback(
    async (opts?: { source?: ShelfSourceFilter; q?: string }) => {
      const list = await api.listAlbums({
        source: opts?.source ?? sourceFilter,
        q: opts?.q ?? searchQuery,
      });
      setAlbums(list);
    },
    [searchQuery, sourceFilter],
  );

  const refreshRoots = useCallback(async () => {
    const list = await api.listRoots();
    setRoots(list);
  }, []);

  // Initial hydration
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [h, r, ncm, a] = await Promise.all([
          api.getHealth(),
          api.listRoots(),
          api.getNeteaseStatus(),
          api.listAlbums(),
        ]);
        if (!active) return;
        setHealth(h);
        setRoots(r);
        setNeteaseStatus(ncm);
        setAlbums(a);
      } catch (err) {
        if (!active) return;
        showToast(
          err instanceof Error
            ? `连接本地服务失败：${err.message}`
            : '无法连接到本地音频服务',
        );
      }
    })();
    return () => {
      active = false;
    };
  }, [showToast]);

  // Debounced search & source tab refresh
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshLibrary({ source: sourceFilter, q: searchQuery }).catch(() => {});
    }, 150);
    return () => window.clearTimeout(timer);
  }, [searchQuery, sourceFilter, refreshLibrary]);

  // Sync analog pitch / RPM to AudioEngine playbackRate
  useEffect(() => {
    const rate = (rpm / 33.333) * (1 + pitchPercent / 100);
    audioEngine.setPlaybackRate(rate);
  }, [rpm, pitchPercent]);

  useEffect(() => {
    audioEngine.setVolume(volume);
  }, [volume]);

  useEffect(() => {
    audioEngine.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    audioEngine.setAnalogFx({
      enabled: analogFxEnabled,
      warmthLevel,
      crackleLevel,
    });
  }, [analogFxEnabled, warmthLevel, crackleLevel]);

  useEffect(() => {
    foleyEngine.setEnabled(foleyEnabled);
  }, [foleyEnabled]);

  useEffect(() => {
    audioEngine.setNeedleOnSpinningWax(Boolean(powerOn && spinning && !cueLeverUp && loadedAlbum));
  }, [powerOn, spinning, cueLeverUp, loadedAlbum]);

  const patchTrackMetaInState = useCallback(
    (trackId: string, meta: { isTrial: boolean; quality: Track['quality'] }) => {
      const updateAlbum = (alb: RecordAlbum): RecordAlbum => ({
        ...alb,
        tracks: alb.tracks.map((t) =>
          t.id === trackId ? { ...t, isTrial: meta.isTrial, quality: meta.quality } : t,
        ),
      });
      setAlbums((prev) => prev.map(updateAlbum));
      setPinnedAlbum((prev) => (prev ? updateAlbum(prev) : prev));
    },
    [],
  );

  const startTrackAt = useCallback(
    async (track: Track | null, seekSeconds = 0, shouldPlay = true) => {
      if (!track) return;
      foleyEngine.stopRunoutLoop();
      try {
        // Resolve & warm the signed NetEase CDN URL first so stream proxy hits cache
        // and any copyright / VIP error surfaces cleanly instead of raw "no supported sources".
        if (track.source === 'netease') {
          const meta = await api.getNeteaseTrackMeta(track.id);
          patchTrackMetaInState(track.id, {
            isTrial: meta.isTrial,
            quality: meta.quality,
          });
          if (meta.isTrial) {
            showToast(`「${track.title}」为 30 秒 VIP 试听片段`);
          }
        }

        await audioEngine.loadTrack(track.id, api.getTrackStreamUrl(track), seekSeconds);
        setCurrentTimeSec(seekSeconds);
        if (shouldPlay && powerOn) {
          setCueLeverUp(false);
          setSpinning(true);
          foleyEngine.playStylusTouchdown();
          await audioEngine.play();
        }
      } catch (err) {
        setSpinning(false);
        setCueLeverUp(true);
        showToast(err instanceof Error ? err.message : '音频播放失败');
      }
    },
    [patchTrackMetaInState, powerOn, showToast],
  );

  // Attach HTMLAudioElement listeners for HUD time updates & run-out groove behavior
  useEffect(() => {
    const audio = audioEngine.getElement();

    const onTimeUpdate = () => {
      setCurrentTimeSec(audio.currentTime || 0);
    };

    const onEnded = () => {
      const nextIdx = currentTrackIndex + 1;
      const nextTrack = sideTracks[nextIdx];
      if (nextTrack) {
        setCurrentTrackIndex(nextIdx);
        void startTrackAt(nextTrack, 0, true);
      } else if (autoReturn) {
        foleyEngine.playCueLever(true);
        setSpinning(false);
        setCueLeverUp(true);
        setCurrentTrackIndex(0);
        setCurrentTimeSec(0);
        showToast(`Side ${activeSide} 播放完毕，唱臂已自动归位`);
      } else {
        // Authentic vinyl run-out groove loop until user lifts tonearm
        setCueLeverUp(false);
        foleyEngine.startRunoutLoop(rpm);
        showToast(`Side ${activeSide} 已进入尾槽（Run-out），抬起唱臂以停止`);
      }
    };

    const onError = () => {
      showToast('音频流播放失败（本地 ALAC 请确认已安装 ffmpeg；网易云曲目请确认会员状态）');
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, [activeSide, autoReturn, currentTrackIndex, rpm, sideTracks, showToast, startTrackAt]);

  const handleMountAlbum = useCallback(
    (album: RecordAlbum) => {
      foleyEngine.stopRunoutLoop();
      foleyEngine.playPlatterDrop();
      if (!dustCoverOpen) {
        setDustCoverOpen(true);
      }
      setLoadedAlbumId(album.id);
      setPinnedAlbum(album);
      setActiveSide('A');
      setCurrentTrackIndex(0);
      setCurrentTimeSec(0);
      const firstSideA = album.tracks.find((t) => t.side === 'A') ?? album.tracks[0] ?? null;
      if (firstSideA && powerOn) {
        void startTrackAt(firstSideA, 0, true);
      } else {
        audioEngine.stop();
        setSpinning(false);
        setCueLeverUp(true);
      }
    },
    [dustCoverOpen, powerOn, startTrackAt],
  );

  const handleTogglePower = () => {
    setPowerOn((prev) => {
      const next = !prev;
      foleyEngine.playPowerClunk(next);
      if (!next) {
        foleyEngine.stopRunoutLoop();
        audioEngine.pause();
        setSpinning(false);
        setCueLeverUp(true);
      }
      return next;
    });
  };

  const handleToggleStartStop = useCallback(() => {
    if (!powerOn || !loadedAlbum || !activeTrack) return;
    foleyEngine.playSwitchClick(0.92);
    if (spinning) {
      foleyEngine.stopRunoutLoop();
      audioEngine.pause();
      setSpinning(false);
    } else {
      setSpinning(true);
      setCueLeverUp(false);
      void startTrackAt(activeTrack, currentTimeSec, true);
    }
  }, [activeTrack, currentTimeSec, loadedAlbum, powerOn, spinning, startTrackAt]);

  const handleSetRpm = (nextRpm: TurntableRPM) => {
    foleyEngine.playSwitchClick(nextRpm === 45 ? 1.18 : 0.96);
    setRpm(nextRpm);
  };

  const handleToggleCueLever = useCallback(() => {
    if (!powerOn || !loadedAlbum || !activeTrack) return;
    setCueLeverUp((prev) => {
      const nextUp = !prev;
      foleyEngine.playCueLever(nextUp);
      if (nextUp) {
        foleyEngine.stopRunoutLoop();
        audioEngine.fadeForCue(true, 80);
        window.setTimeout(() => audioEngine.pause(), 85);
      } else {
        audioEngine.fadeForCue(false, 120);
        if (spinning) {
          void startTrackAt(activeTrack, currentTimeSec, true);
        }
      }
      return nextUp;
    });
  }, [activeTrack, currentTimeSec, loadedAlbum, powerOn, spinning, startTrackAt]);

  const handleToggleDustCover = () => {
    setDustCoverOpen((prev) => {
      const next = !prev;
      foleyEngine.playDustCoverThud(next);
      return next;
    });
  };

  const handleSelectSide = useCallback(
    (side: 'A' | 'B') => {
      if (!loadedAlbum) return;
      if (side === 'B' && !loadedAlbum.hasSideB) return;
      if (side !== activeSide) {
        setFlipTrigger((n) => n + 1);
        foleyEngine.playPlatterDrop();
      }
      setActiveSide(side);
      setCurrentTrackIndex(0);
      setCurrentTimeSec(0);
      const nextSideTracks = loadedAlbum.tracks.filter((t) => t.side === side);
      const first = nextSideTracks[0] ?? null;
      if (first && powerOn && spinning) {
        void startTrackAt(first, 0, true);
      } else {
        audioEngine.stop();
      }
    },
    [activeSide, loadedAlbum, powerOn, spinning, startTrackAt],
  );

  const handleFlipSide = useCallback(() => {
    if (!loadedAlbum?.hasSideB) return;
    handleSelectSide(activeSide === 'A' ? 'B' : 'A');
  }, [activeSide, handleSelectSide, loadedAlbum]);

  const handleSelectTrack = useCallback(
    (index: number) => {
      const track = sideTracks[index] ?? null;
      if (!track) return;
      setCurrentTrackIndex(index);
      void startTrackAt(track, 0, true);
    },
    [sideTracks, startTrackAt],
  );

  const handleNeedleDrop = useCallback(
    (trackIndex: number, seekSeconds: number) => {
      const track = sideTracks[trackIndex] ?? null;
      if (!track) return;
      setCurrentTrackIndex(trackIndex);
      void startTrackAt(track, seekSeconds, true);
    },
    [sideTracks, startTrackAt],
  );

  const handleChangeVinylColor = useCallback(
    async (hex: string) => {
      if (!loadedAlbum) return;
      try {
        const updated = await api.updatePressing(loadedAlbum.id, { vinylColor: hex });
        setAlbums((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        setPinnedAlbum((prev) => (prev?.id === updated.id ? updated : prev));
      } catch (err) {
        showToast(err instanceof Error ? err.message : '更新唱片压片颜色失败');
      }
    },
    [loadedAlbum, showToast],
  );

  const handleQuickScan = async () => {
    if (roots.length === 0) {
      setLibraryModalOpen(true);
      return;
    }
    setScanning(true);
    try {
      const res: ScanResult = await api.scanLibrary(false);
      await refreshLibrary();
      showToast(`本地扫描完成：+${res.added} 新增 / ~${res.updated} 更新 / ${res.skipped} 跳过`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '扫描失败');
    } finally {
      setScanning(false);
    }
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleToggleStartStop();
      } else if (e.key === 'l' || e.key === 'L') {
        handleToggleCueLever();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleCueLever, handleToggleStartStop]);

  const handleDragStart = (event: DragStartEvent) => {
    const album = event.active.data.current?.album as RecordAlbum | undefined;
    setDraggingAlbum(album ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const album = event.active.data.current?.album as RecordAlbum | undefined;
    setDraggingAlbum(null);
    if (event.over?.id === 'turntable-platter' && album) {
      handleMountAlbum(album);
    }
  };

  const ncmProfile = neteaseStatus?.profile ?? null;

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="app-shell">
        <header className="top-nav">
          <div className="nav-brand">
            <Disc3 size={20} className="nav-logo-icon" />
            <div>
              <h1>Singularity Turntable</h1>
              <span className="nav-subtitle">SL-1200 Audiophile 3D Vinyl System</span>
            </div>
          </div>

          <div className="nav-actions">
            <button
              type="button"
              className={`netease-nav-btn ${neteaseStatus?.loggedIn ? 'is-connected' : ''}`}
              onClick={() => setNeteaseModalOpen(true)}
            >
              {ncmProfile ? (
                <>
                  <Crown size={14} className="vip-crown-icon" />
                  <span>{ncmProfile.nickname}</span>
                  <span className="nav-vip-tag">{ncmProfile.vipLabel}</span>
                </>
              ) : (
                <>
                  <Cloud size={14} />
                  <span>登录网易云 VIP</span>
                </>
              )}
            </button>

            <button
              type="button"
              className="ghost-btn"
              onClick={() => void handleQuickScan()}
              disabled={scanning}
            >
              <RefreshCw size={14} className={scanning ? 'spin-icon' : ''} />
              <span>{scanning ? '扫描中...' : '刷新本地'}</span>
            </button>

            <button
              type="button"
              className="secondary-btn"
              onClick={() => setLibraryModalOpen(true)}
            >
              <FolderPlus size={14} />
              <span>本地曲库 ({roots.length})</span>
            </button>
          </div>
        </header>

        <main className="studio-main">
          <div className="turntable-workspace">
            <TurntableDeck
              album={loadedAlbum}
              activeSide={activeSide}
              sideTracks={sideTracks}
              currentTrackIndex={currentTrackIndex}
              powerOn={powerOn}
              spinning={spinning}
              rpm={rpm}
              pitchPercent={pitchPercent}
              cueLeverUp={cueLeverUp}
              autoReturn={autoReturn}
              dustCoverOpen={dustCoverOpen}
              volume={volume}
              muted={muted}
              plinthFinish={plinthFinish}
              analogFxEnabled={analogFxEnabled}
              warmthLevel={warmthLevel}
              crackleLevel={crackleLevel}
              foleyEnabled={foleyEnabled}
              flipTrigger={flipTrigger}
              onTogglePower={handleTogglePower}
              onToggleStartStop={handleToggleStartStop}
              onSetRpm={handleSetRpm}
              onSetPitchPercent={setPitchPercent}
              onToggleCueLever={handleToggleCueLever}
              onToggleAutoReturn={() => {
                foleyEngine.playSwitchClick(1.06);
                setAutoReturn((v) => !v);
              }}
              onToggleDustCover={handleToggleDustCover}
              onFlipSide={handleFlipSide}
              onSetVolume={(v) => {
                setMuted(false);
                setVolume(v);
              }}
              onToggleMute={() => {
                foleyEngine.playSwitchClick(0.85);
                setMuted((m) => !m);
              }}
              onTogglePlinthFinish={() => {
                foleyEngine.playSwitchClick(1.1);
                setPlinthFinish((f) => (f === 'silver' ? 'walnut' : 'silver'));
              }}
              onToggleAnalogFx={() => {
                foleyEngine.playSwitchClick(1.05);
                setAnalogFxEnabled((v) => !v);
              }}
              onSetWarmthLevel={setWarmthLevel}
              onSetCrackleLevel={setCrackleLevel}
              onToggleFoley={() => setFoleyEnabled((v) => !v)}
              onNeedleDrop={handleNeedleDrop}
            />

            <QualityPanel
              album={loadedAlbum}
              activeSide={activeSide}
              activeTrack={activeTrack}
              currentTrackIndex={currentTrackIndex}
              currentTimeSec={currentTimeSec}
              isPlaying={spinning && powerOn && !cueLeverUp}
              analogFxEnabled={analogFxEnabled}
              onSelectSide={handleSelectSide}
              onSelectTrack={handleSelectTrack}
              onChangeVinylColor={(hex) => void handleChangeVinylColor(hex)}
            />
          </div>

          <RecordShelf
            albums={albums}
            loadedAlbumId={loadedAlbumId}
            sourceFilter={sourceFilter}
            searchQuery={searchQuery}
            onSourceFilterChange={setSourceFilter}
            onSearchChange={setSearchQuery}
            onMountAlbum={handleMountAlbum}
            onOpenLibraryModal={() => setLibraryModalOpen(true)}
            onOpenNeteaseModal={() => setNeteaseModalOpen(true)}
          />
        </main>

        <LibraryModal
          open={libraryModalOpen}
          onClose={() => setLibraryModalOpen(false)}
          health={health}
          roots={roots}
          onRootsChanged={refreshRoots}
          onScanCompleted={async () => {
            await refreshLibrary();
          }}
        />

        <NeteaseModal
          open={neteaseModalOpen}
          onClose={() => setNeteaseModalOpen(false)}
          status={neteaseStatus}
          onStatusChanged={setNeteaseStatus}
          onSynced={async () => {
            await refreshLibrary();
          }}
        />

        {toast && (
          <div className="toast-pill" role="status" aria-live="polite">
            {toast}
          </div>
        )}
      </div>

      <DragOverlay dropAnimation={null}>
        {draggingAlbum ? (
          <div className="drag-vinyl-ghost">
            <div className="drag-ghost-disc">
              {draggingAlbum.coverUrl ? (
                <img src={draggingAlbum.coverUrl} alt="" />
              ) : (
                <Disc3 size={28} />
              )}
            </div>
            <span>{draggingAlbum.title}</span>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
