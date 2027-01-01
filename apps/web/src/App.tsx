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
  PlinthFinish,
  RecordAlbum,
  ScanResult,
  TurntableRPM,
} from '@vinyl/shared';
import { Disc3, FolderPlus, RefreshCw } from 'lucide-react';
import { api } from './api/client';
import { audioEngine } from './audio/AudioEngine';
import { LibraryModal } from './components/LibraryModal';
import { QualityPanel } from './components/QualityPanel';
import { RecordShelf } from './components/RecordShelf';
import { TurntableDeck } from './components/TurntableDeck';

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [roots, setRoots] = useState<LibraryRoot[]>([]);
  const [albums, setAlbums] = useState<RecordAlbum[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [libraryModalOpen, setLibraryModalOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Active platter & playback state
  const [loadedAlbumId, setLoadedAlbumId] = useState<string | null>(null);
  const [activeSide, setActiveSide] = useState<'A' | 'B'>('A');
  const [currentTrackIndex, setCurrentTrackIndex] = useState(0);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);

  // Hardware controls
  const [powerOn, setPowerOn] = useState(true);
  const [spinning, setSpinning] = useState(false);
  const [rpm, setRpm] = useState<TurntableRPM>(33.333);
  const [pitchPercent, setPitchPercent] = useState(0);
  const [cueLeverUp, setCueLeverUp] = useState(true);
  const [autoReturn, setAutoReturn] = useState(true);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [plinthFinish, setPlinthFinish] = useState<PlinthFinish>('silver');

  const [draggingAlbum, setDraggingAlbum] = useState<RecordAlbum | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );

  const loadedAlbum = useMemo(
    () => albums.find((a) => a.id === loadedAlbumId) ?? null,
    [albums, loadedAlbumId],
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
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshLibrary = useCallback(async (q = searchQuery) => {
    const list = await api.listAlbums({ q });
    setAlbums(list);
  }, [searchQuery]);

  const refreshRoots = useCallback(async () => {
    const list = await api.listRoots();
    setRoots(list);
  }, []);

  // Initial hydration
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [h, r, a] = await Promise.all([
          api.getHealth(),
          api.listRoots(),
          api.listAlbums(),
        ]);
        if (!active) return;
        setHealth(h);
        setRoots(r);
        setAlbums(a);
      } catch (err) {
        if (!active) return;
        showToast(
          err instanceof Error
            ? `连接本地服务失败：${err.message}`
            : '无法连接到本地服务器 (http://127.0.0.1:3001)',
        );
      }
    })();
    return () => {
      active = false;
    };
  }, [showToast]);

  // Debounced search refresh
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshLibrary(searchQuery).catch(() => {});
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchQuery, refreshLibrary]);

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

  const startTrackAt = useCallback(
    async (track: typeof activeTrack, seekSeconds = 0, shouldPlay = true) => {
      if (!track) return;
      try {
        await audioEngine.loadTrack(track.id, api.getLocalStreamUrl(track.id), seekSeconds);
        setCurrentTimeSec(seekSeconds);
        if (shouldPlay && powerOn) {
          setCueLeverUp(false);
          setSpinning(true);
          await audioEngine.play();
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '音频播放失败');
      }
    },
    [powerOn, showToast],
  );

  // Attach HTMLAudioElement listeners for low-frequency HUD time updates & track transitions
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
        setSpinning(false);
        setCueLeverUp(true);
        setCurrentTrackIndex(0);
        setCurrentTimeSec(0);
        showToast(`Side ${activeSide} 播放完毕，唱臂已自动归位`);
      } else {
        // Keep platter spinning in run-out groove until user lifts tonearm
        setCueLeverUp(false);
        showToast(`Side ${activeSide} 已进入尾槽（Run-out），抬起唱臂以停止`);
      }
    };

    const onError = () => {
      showToast('音频流解码失败（如为 ALAC 文件，请确认已安装 ffmpeg）');
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, [activeSide, autoReturn, currentTrackIndex, sideTracks, showToast, startTrackAt]);

  const handleMountAlbum = useCallback(
    (album: RecordAlbum) => {
      setLoadedAlbumId(album.id);
      setActiveSide('A');
      setCurrentTrackIndex(0);
      setCurrentTimeSec(0);
      const firstSideA = album.tracks.find((t) => t.side === 'A') ?? album.tracks[0];
      if (firstSideA && powerOn) {
        void startTrackAt(firstSideA, 0, true);
      } else {
        audioEngine.stop();
        setSpinning(false);
        setCueLeverUp(true);
      }
    },
    [powerOn, startTrackAt],
  );

  const handleTogglePower = () => {
    setPowerOn((prev) => {
      const next = !prev;
      if (!next) {
        audioEngine.pause();
        setSpinning(false);
        setCueLeverUp(true);
      }
      return next;
    });
  };

  const handleToggleStartStop = useCallback(() => {
    if (!powerOn || !loadedAlbum || !activeTrack) return;
    if (spinning) {
      audioEngine.pause();
      setSpinning(false);
    } else {
      setSpinning(true);
      if (!cueLeverUp) {
        void startTrackAt(activeTrack, currentTimeSec, true);
      } else {
        // Drop needle onto active track on start
        setCueLeverUp(false);
        void startTrackAt(activeTrack, currentTimeSec, true);
      }
    }
  }, [activeTrack, cueLeverUp, currentTimeSec, loadedAlbum, powerOn, spinning, startTrackAt]);

  const handleToggleCueLever = useCallback(() => {
    if (!powerOn || !loadedAlbum || !activeTrack) return;
    setCueLeverUp((prev) => {
      const nextUp = !prev;
      if (nextUp) {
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

  const handleSelectSide = useCallback(
    (side: 'A' | 'B') => {
      if (!loadedAlbum) return;
      if (side === 'B' && !loadedAlbum.hasSideB) return;
      setActiveSide(side);
      setCurrentTrackIndex(0);
      setCurrentTimeSec(0);
      const nextSideTracks = loadedAlbum.tracks.filter((t) => t.side === side);
      const first = nextSideTracks[0];
      if (first && powerOn && spinning) {
        void startTrackAt(first, 0, true);
      } else {
        audioEngine.stop();
      }
    },
    [loadedAlbum, powerOn, spinning, startTrackAt],
  );

  const handleFlipSide = useCallback(() => {
    if (!loadedAlbum?.hasSideB) return;
    handleSelectSide(activeSide === 'A' ? 'B' : 'A');
  }, [activeSide, handleSelectSide, loadedAlbum]);

  const handleSelectTrack = useCallback(
    (index: number) => {
      const track = sideTracks[index];
      if (!track) return;
      setCurrentTrackIndex(index);
      void startTrackAt(track, 0, true);
    },
    [sideTracks, startTrackAt],
  );

  const handleNeedleDrop = useCallback(
    (trackIndex: number, seekSeconds: number) => {
      const track = sideTracks[trackIndex];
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
      showToast(`扫描完成：+${res.added} 新增 / ~${res.updated} 更新 / ${res.skipped} 跳过`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '扫描失败');
    } finally {
      setScanning(false);
    }
  };

  // Global keyboard shortcuts (ignore when typing in inputs)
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

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="app-shell">
        <header className="top-nav">
          <div className="nav-brand">
            <Disc3 size={20} className="nav-logo-icon" />
            <div>
              <h1>Singularity Turntable</h1>
              <span className="nav-subtitle">Personal Lossless Vinyl Deck · MVP</span>
            </div>
          </div>

          <div className="nav-actions">
            <button
              type="button"
              className="ghost-btn"
              onClick={() => void handleQuickScan()}
              disabled={scanning}
            >
              <RefreshCw size={14} className={scanning ? 'spin-icon' : ''} />
              <span>{scanning ? '扫描中...' : '刷新曲库'}</span>
            </button>
            <button
              type="button"
              className="primary-btn"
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
              volume={volume}
              muted={muted}
              plinthFinish={plinthFinish}
              onTogglePower={handleTogglePower}
              onToggleStartStop={handleToggleStartStop}
              onSetRpm={setRpm}
              onSetPitchPercent={setPitchPercent}
              onToggleCueLever={handleToggleCueLever}
              onToggleAutoReturn={() => setAutoReturn((v) => !v)}
              onFlipSide={handleFlipSide}
              onSetVolume={(v) => {
                setMuted(false);
                setVolume(v);
              }}
              onToggleMute={() => setMuted((m) => !m)}
              onTogglePlinthFinish={() =>
                setPlinthFinish((f) => (f === 'silver' ? 'walnut' : 'silver'))
              }
              onNeedleDrop={handleNeedleDrop}
            />

            <QualityPanel
              album={loadedAlbum}
              activeSide={activeSide}
              activeTrack={activeTrack}
              currentTrackIndex={currentTrackIndex}
              currentTimeSec={currentTimeSec}
              isPlaying={spinning && powerOn && !cueLeverUp}
              onSelectSide={handleSelectSide}
              onSelectTrack={handleSelectTrack}
              onChangeVinylColor={(hex) => void handleChangeVinylColor(hex)}
            />
          </div>

          <RecordShelf
            albums={albums}
            loadedAlbumId={loadedAlbumId}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onMountAlbum={handleMountAlbum}
            onOpenLibraryModal={() => setLibraryModalOpen(true)}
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
