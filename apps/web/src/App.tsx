import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { SleeveRitualModal } from './components/SleeveRitualModal';
import { TurntableDeck } from './components/TurntableDeck';
import type { CameraPreset } from './components/turntable3d/Turntable3DScene';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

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

  // Sleeve inspection & extraction bench modal
  const [inspectingAlbum, setInspectingAlbum] = useState<RecordAlbum | null>(null);
  const [linerNotesFlash, setLinerNotesFlash] = useState(false);

  // Active platter & playback state
  const [loadedAlbumId, setLoadedAlbumId] = useState<string | null>(null);
  const [activeSide, setActiveSide] = useState<'A' | 'B'>('A');
  const [currentTrackIndex, setCurrentTrackIndex] = useState(0);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [flipTrigger, setFlipTrigger] = useState(0);

  // Authentic real-life resting hardware state (approach the turntable on your desk: power off, lid closed!)
  const [powerOn, setPowerOn] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [rpm, setRpm] = useState<TurntableRPM>(33.333);
  const [pitchPercent, setPitchPercent] = useState(0);
  const [cueLeverUp, setCueLeverUp] = useState(true);
  const [tonearmOverPlatter, setTonearmOverPlatter] = useState(false);
  const [autoReturn, setAutoReturn] = useState(true);
  const [dustCoverOpen, setDustCoverOpen] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [plinthFinish, setPlinthFinish] = useState<PlinthFinish>('walnut');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('studio');

  // Desktop physical accessories state
  const [recordWeightMounted, setRecordWeightMounted] = useState(false);
  const [brushingActive, setBrushingActive] = useState(false);
  const [dustCleaned, setDustCleaned] = useState(false);

  // Multi-step physical ritual phase text & busy guard
  const [ritualOverrideText, setRitualOverrideText] = useState<string | null>(null);
  const [isBusyRitual, setIsBusyRitual] = useState(false);
  const ritualTokenRef = useRef(0);

  // Opt-in Analog FX (strictly bypassed by default -> Pure Direct!)
  const [analogFxEnabled, setAnalogFxEnabled] = useState(false);
  const [warmthLevel, setWarmthLevel] = useState(0.35);
  const [crackleLevel, setCrackleLevel] = useState(0.28);
  const [foleyEnabled, setFoleyEnabled] = useState(true);

  const [draggingAlbum, setDraggingAlbum] = useState<RecordAlbum | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 8 },
    }),
  );

  // Keep loadedAlbum visible even if user switches crate filter tabs
  const [pinnedAlbum, setPinnedAlbum] = useState<RecordAlbum | null>(null);
  const loadedAlbum = useMemo(
    () =>
      albums.find((a) => a.id === loadedAlbumId) ??
      (pinnedAlbum?.id === loadedAlbumId ? pinnedAlbum : null),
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
    const timer = window.setTimeout(() => setToast(null), 4000);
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

  // Debounced search & crate divider tab refresh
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
    audioEngine.setNeedleOnSpinningWax(
      Boolean(powerOn && spinning && !cueLeverUp && tonearmOverPlatter && loadedAlbum),
    );
  }, [powerOn, spinning, cueLeverUp, tonearmOverPlatter, loadedAlbum]);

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

  const prepareTrackStream = useCallback(
    async (track: Track, seekSeconds: number) => {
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
    },
    [patchTrackMetaInState, showToast],
  );

  /**
   * Authentic mechanical-first cueing & stylus touchdown sequence:
   * 1. Preload audio silently while arm moves
   * 2. If stylus is down, lift hydraulic cue lever & fade out first
   * 3. Swing tonearm smoothly to the groove radius
   * 4. Lower viscous hydraulic cue piston (~520ms) before stylus touches wax
   * 5. Play warm diamond stylus touchdown thump-tick and fade music in ONLY if platter is spinning
   */
  const executeMechanicalNeedleDrop = useCallback(
    async (
      track: Track | null,
      trackIndex: number,
      seekSeconds: number,
      options: { fromManualDrag?: boolean } = {},
    ) => {
      if (!track) return;
      const token = ++ritualTokenRef.current;
      foleyEngine.stopRunoutLoop();
      setIsBusyRitual(true);

      try {
        const preloadPromise = prepareTrackStream(track, seekSeconds);

        // If stylus is currently resting on a groove, lift it cleanly first
        if (!cueLeverUp && !options.fromManualDrag) {
          setRitualOverrideText('LIFTING HYDRAULIC CUE...');
          foleyEngine.playCueLever(true);
          audioEngine.fadeForCue(true, 80);
          setCueLeverUp(true);
          await sleep(240);
          audioEngine.pause();
          if (ritualTokenRef.current !== token) return;
        }

        // Unlatch from rest post & swing arm over the chosen groove band
        if (!tonearmOverPlatter && !options.fromManualDrag) {
          foleyEngine.playTonearmClip(false);
        }
        setTonearmOverPlatter(true);
        setCurrentTrackIndex(trackIndex);
        setCurrentTimeSec(seekSeconds);

        if (!options.fromManualDrag) {
          setRitualOverrideText(`SWINGING ARM TO TRACK ${String(track.trackNo || trackIndex + 1).padStart(2, '0')}...`);
          await sleep(420);
          if (ritualTokenRef.current !== token) return;
        }

        // Viscous hydraulic cue descent
        setRitualOverrideText('HYDRAULIC CUE LOWERING...');
        foleyEngine.playCueLever(false);
        setCueLeverUp(false);

        const [preloadOutcome] = await Promise.allSettled([preloadPromise, sleep(520)]);
        if (ritualTokenRef.current !== token) return;

        if (preloadOutcome.status === 'rejected') {
          throw preloadOutcome.reason;
        }

        // Stylus meets wax!
        foleyEngine.playStylusTouchdown();

        if (powerOn && spinning) {
          audioEngine.fadeForCue(false, 120);
          await audioEngine.play();
        } else if (!powerOn) {
          showToast('唱针已落入沟槽：请先打开左侧 POWER 电源并按下 START 启动转盘');
        } else if (!spinning) {
          showToast('唱针已落入沟槽：请按下 START · STOP 启动转盘电机');
        }
      } catch (err) {
        setCueLeverUp(true);
        showToast(err instanceof Error ? err.message : '音频流加载失败');
      } finally {
        if (ritualTokenRef.current === token) {
          setRitualOverrideText(null);
          setIsBusyRitual(false);
        }
      }
    },
    [cueLeverUp, powerOn, prepareTrackStream, showToast, spinning, tonearmOverPlatter],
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
        // Continuous physical groove lead-gap transition to next track on the same side
        setCurrentTrackIndex(nextIdx);
        void (async () => {
          try {
            await prepareTrackStream(nextTrack, 0);
            if (powerOn && spinning && !cueLeverUp) {
              await audioEngine.play();
            }
          } catch (err) {
            showToast(err instanceof Error ? err.message : '下一曲加载失败');
          }
        })();
      } else if (autoReturn) {
        // Real auto-return sequence: lift hydraulic arm -> return to rest clip -> brake platter
        void (async () => {
          const token = ++ritualTokenRef.current;
          setIsBusyRitual(true);
          setRitualOverrideText('AUTO-RETURN · LIFTING ARM...');
          foleyEngine.playCueLever(true);
          setCueLeverUp(true);
          await sleep(340);
          if (ritualTokenRef.current !== token) return;

          setRitualOverrideText('PARKING TONEARM TO REST...');
          setTonearmOverPlatter(false);
          foleyEngine.playTonearmClip(true);
          await sleep(460);
          if (ritualTokenRef.current !== token) return;

          setSpinning(false);
          setCurrentTrackIndex(0);
          setCurrentTimeSec(0);
          setRitualOverrideText(null);
          setIsBusyRitual(false);
          showToast(`Side ${activeSide} 播放完毕，唱臂已自动抬起归位并停盘`);
        })();
      } else {
        // Authentic locked vinyl run-out groove loop until user lifts cue lever!
        setCueLeverUp(false);
        foleyEngine.startRunoutLoop(rpm);
        showToast(`Side ${activeSide} 已滑入尾槽（Run-out），拨动 CUE 杆抬起唱臂以停止`);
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
  }, [
    activeSide,
    autoReturn,
    cueLeverUp,
    currentTrackIndex,
    powerOn,
    prepareTrackStream,
    rpm,
    showToast,
    sideTracks,
    spinning,
  ]);

  const handleBlockedByDustCover = useCallback(
    (actionLabel: string) => {
      foleyEngine.playAcrylicKnock();
      showToast(`亚克力防尘盖处于闭合状态：请先点击防尘盖将其掀开，再${actionLabel}`);
    },
    [showToast],
  );

  // Place freshly extracted 180g LP onto rubber mat (never auto-spins or auto-drops needle!)
  const handlePlaceExtractedRecord = useCallback(
    (album: RecordAlbum) => {
      foleyEngine.stopRunoutLoop();
      foleyEngine.playPlatterDrop();
      audioEngine.stop();
      audioEngine.setDustFactor(1.0);
      setDustCleaned(false);
      setLoadedAlbumId(album.id);
      setPinnedAlbum(album);
      setActiveSide('A');
      setCurrentTrackIndex(0);
      setCurrentTimeSec(0);
      setTonearmOverPlatter(false);
      setCueLeverUp(true);
      setSpinning(false);
      setInspectingAlbum(null);
      showToast(
        powerOn
          ? `已将《${album.title}》轻放上盘：按下 START 启动转盘，再移臂落针`
          : `已将《${album.title}》轻放上盘：先开启 POWER 电源，按下 START 并移臂落针`,
      );
    },
    [powerOn, showToast],
  );

  // Full un-abbreviated physical teardown before removing or packing a record back into its sleeve
  const handlePhysicalEjectToSleeve = useCallback(async () => {
    if (!loadedAlbum) return;
    if (!dustCoverOpen) {
      handleBlockedByDustCover('收起唱片回袋');
      return;
    }

    const token = ++ritualTokenRef.current;
    setIsBusyRitual(true);
    foleyEngine.stopRunoutLoop();

    try {
      if (!cueLeverUp) {
        setRitualOverrideText('LIFTING STYLUS FROM GROOVE...');
        foleyEngine.playCueLever(true);
        audioEngine.fadeForCue(true, 80);
        setCueLeverUp(true);
        await sleep(320);
        audioEngine.pause();
        if (ritualTokenRef.current !== token) return;
      }

      if (tonearmOverPlatter) {
        setRitualOverrideText('PARKING TONEARM ON REST CLIP...');
        setTonearmOverPlatter(false);
        foleyEngine.playTonearmClip(true);
        await sleep(460);
        if (ritualTokenRef.current !== token) return;
      }

      if (spinning) {
        setRitualOverrideText('BRAKING PLATTER TO FULL STOP...');
        setSpinning(false);
        await sleep(680);
        if (ritualTokenRef.current !== token) return;
      }

      if (recordWeightMounted) {
        setRitualOverrideText('REMOVING BRASS RECORD WEIGHT...');
        setRecordWeightMounted(false);
        foleyEngine.playBrassWeight(false);
        await sleep(360);
        if (ritualTokenRef.current !== token) return;
      }

      setRitualOverrideText('PACKING VINYL INTO PAPER SLEEVE...');
      foleyEngine.playSleeveSlide(0.95);
      await sleep(340);
      if (ritualTokenRef.current !== token) return;

      audioEngine.stop();
      setLoadedAlbumId(null);
      setPinnedAlbum(null);
      setCurrentTrackIndex(0);
      setCurrentTimeSec(0);
      setDustCleaned(false);
      showToast(`已将《${loadedAlbum.title}》装回防静电纸袋并放回木箱`);
    } finally {
      if (ritualTokenRef.current === token) {
        setRitualOverrideText(null);
        setIsBusyRitual(false);
      }
    }
  }, [
    cueLeverUp,
    dustCoverOpen,
    handleBlockedByDustCover,
    loadedAlbum,
    recordWeightMounted,
    showToast,
    spinning,
    tonearmOverPlatter,
  ]);

  // Full un-abbreviated physical Side A <-> Side B flip ritual
  const handleSelectSide = useCallback(
    async (side: 'A' | 'B') => {
      if (!loadedAlbum) return;
      if (side === 'B' && !loadedAlbum.hasSideB) return;
      if (side === activeSide) return;
      if (!dustCoverOpen) {
        handleBlockedByDustCover('翻转黑胶唱片');
        return;
      }

      const token = ++ritualTokenRef.current;
      setIsBusyRitual(true);
      foleyEngine.stopRunoutLoop();

      try {
        if (!cueLeverUp) {
          setRitualOverrideText('LIFTING STYLUS BEFORE FLIP...');
          foleyEngine.playCueLever(true);
          audioEngine.fadeForCue(true, 80);
          setCueLeverUp(true);
          await sleep(320);
          audioEngine.pause();
          if (ritualTokenRef.current !== token) return;
        }

        if (tonearmOverPlatter) {
          setRitualOverrideText('RETURNING TONEARM TO REST...');
          setTonearmOverPlatter(false);
          foleyEngine.playTonearmClip(true);
          await sleep(440);
          if (ritualTokenRef.current !== token) return;
        }

        if (spinning) {
          setRitualOverrideText('BRAKING PLATTER TO 0 RPM...');
          setSpinning(false);
          await sleep(660);
          if (ritualTokenRef.current !== token) return;
        }

        if (recordWeightMounted) {
          setRitualOverrideText('REMOVING BRASS STABILIZER...');
          setRecordWeightMounted(false);
          foleyEngine.playBrassWeight(false);
          await sleep(340);
          if (ritualTokenRef.current !== token) return;
        }

        setRitualOverrideText(`FLIPPING 180g LP TO SIDE ${side}...`);
        setFlipTrigger((n) => n + 1);
        setActiveSide(side);
        setCurrentTrackIndex(0);
        setCurrentTimeSec(0);
        audioEngine.stop();
        await sleep(480);
        if (ritualTokenRef.current !== token) return;

        foleyEngine.playPlatterDrop();
        await sleep(380);
        if (ritualTokenRef.current !== token) return;

        showToast(`已翻至 Side ${side}：按下 START 重新启动转盘并落针`);
      } finally {
        if (ritualTokenRef.current === token) {
          setRitualOverrideText(null);
          setIsBusyRitual(false);
        }
      }
    },
    [
      activeSide,
      cueLeverUp,
      dustCoverOpen,
      handleBlockedByDustCover,
      loadedAlbum,
      recordWeightMounted,
      showToast,
      spinning,
      tonearmOverPlatter,
    ],
  );

  const handleFlipSide = useCallback(() => {
    if (!loadedAlbum?.hasSideB) return;
    void handleSelectSide(activeSide === 'A' ? 'B' : 'A');
  }, [activeSide, handleSelectSide, loadedAlbum]);

  const handleTogglePower = () => {
    ritualTokenRef.current++;
    setIsBusyRitual(false);
    setRitualOverrideText(null);

    setPowerOn((prev) => {
      const next = !prev;
      foleyEngine.playPowerClunk(next);
      window.setTimeout(() => foleyEngine.playPreampRelay(), 95);
      if (!next) {
        foleyEngine.stopRunoutLoop();
        audioEngine.fadeForCue(true, 90);
        window.setTimeout(() => audioEngine.pause(), 95);
        setSpinning(false);
      }
      return next;
    });
  };

  const handleToggleStartStop = useCallback(() => {
    if (!powerOn || isBusyRitual) return;
    foleyEngine.playSwitchClick(0.92);

    if (spinning) {
      foleyEngine.stopRunoutLoop();
      audioEngine.fadeForCue(true, 110);
      window.setTimeout(() => audioEngine.pause(), 115);
      setSpinning(false);
    } else {
      setSpinning(true);
      // If needle is already resting on a groove, resume audio after motor torque ramps up
      if (loadedAlbum && activeTrack && tonearmOverPlatter && !cueLeverUp) {
        void (async () => {
          try {
            await prepareTrackStream(activeTrack, currentTimeSec);
            await sleep(360);
            audioEngine.fadeForCue(false, 120);
            await audioEngine.play();
          } catch (err) {
            showToast(err instanceof Error ? err.message : '音频播放失败');
          }
        })();
      }
    }
  }, [
    activeTrack,
    cueLeverUp,
    currentTimeSec,
    isBusyRitual,
    loadedAlbum,
    powerOn,
    prepareTrackStream,
    showToast,
    spinning,
    tonearmOverPlatter,
  ]);

  const handleSetRpm = (nextRpm: TurntableRPM) => {
    foleyEngine.playSwitchClick(nextRpm === 45 ? 1.18 : 0.96);
    setRpm(nextRpm);
  };

  const handleToggleCueLever = useCallback(() => {
    if (!powerOn || !loadedAlbum || !activeTrack || isBusyRitual) return;
    if (!dustCoverOpen) {
      handleBlockedByDustCover('操作液压抬臂杆');
      return;
    }

    if (!cueLeverUp) {
      // Lift stylus off spinning wax (platter keeps spinning underneath!)
      foleyEngine.playCueLever(true);
      foleyEngine.stopRunoutLoop();
      audioEngine.fadeForCue(true, 80);
      window.setTimeout(() => audioEngine.pause(), 85);
      setCueLeverUp(true);
    } else {
      // Lower stylus onto current track groove via real hydraulic descent
      void executeMechanicalNeedleDrop(activeTrack, currentTrackIndex, currentTimeSec, {
        fromManualDrag: false,
      });
    }
  }, [
    activeTrack,
    cueLeverUp,
    currentTimeSec,
    currentTrackIndex,
    dustCoverOpen,
    executeMechanicalNeedleDrop,
    handleBlockedByDustCover,
    isBusyRitual,
    loadedAlbum,
    powerOn,
  ]);

  const handleToggleDustCover = () => {
    setDustCoverOpen((prev) => {
      const next = !prev;
      foleyEngine.playDustCoverThud(next);
      return next;
    });
  };

  const handleToggleRecordWeight = useCallback(() => {
    if (!loadedAlbum) {
      showToast('请先在转盘上放置一张黑胶，再压上黄铜唱片镇');
      return;
    }
    if (!dustCoverOpen) {
      handleBlockedByDustCover('操作黄铜唱片镇');
      return;
    }
    setRecordWeightMounted((prev) => {
      const next = !prev;
      foleyEngine.playBrassWeight(next);
      showToast(next ? '已压上黄铜稳盘镇（抑制盘面谐振）' : '已取下黄铜稳盘镇放回皮垫');
      return next;
    });
  }, [dustCoverOpen, handleBlockedByDustCover, loadedAlbum, showToast]);

  const handleTriggerBrush = useCallback(() => {
    if (brushingActive || isBusyRitual) return;
    if (!loadedAlbum) {
      showToast('转盘上暂无唱片可清灰');
      return;
    }
    if (!dustCoverOpen) {
      handleBlockedByDustCover('使用碳纤维刷清灰');
      return;
    }
    if (!powerOn || !spinning) {
      showToast('请先开启电源并按下 START 让黑胶旋转，再用碳纤维刷轻扫沟槽');
      return;
    }
    if (!cueLeverUp && tonearmOverPlatter) {
      showToast('唱针正落在沟槽中：请先拨起 CUE 杆抬起唱臂，再使用碳纤维刷');
      return;
    }

    setBrushingActive(true);
    foleyEngine.playCarbonBrushSweep(2.6);
    setRitualOverrideText('BRUSHING ANTI-STATIC CARBON FIBERS...');
    window.setTimeout(() => {
      setBrushingActive(false);
      setDustCleaned(true);
      audioEngine.setDustFactor(0.22);
      setRitualOverrideText(null);
      showToast('防静电碳纤维清扫完成：表面浮尘与爆豆底噪已大幅降低');
    }, 2600);
  }, [
    brushingActive,
    cueLeverUp,
    dustCoverOpen,
    handleBlockedByDustCover,
    isBusyRitual,
    loadedAlbum,
    powerOn,
    showToast,
    spinning,
    tonearmOverPlatter,
  ]);

  const handleSelectTrack = useCallback(
    (index: number) => {
      const track = sideTracks[index] ?? null;
      if (!track) return;
      if (!dustCoverOpen) {
        handleBlockedByDustCover('移动唱臂切歌');
        return;
      }
      void executeMechanicalNeedleDrop(track, index, 0, { fromManualDrag: false });
    },
    [dustCoverOpen, executeMechanicalNeedleDrop, handleBlockedByDustCover, sideTracks],
  );

  const handleNeedleDrop = useCallback(
    (trackIndex: number, seekSeconds: number) => {
      const track = sideTracks[trackIndex] ?? null;
      if (!track) return;
      void executeMechanicalNeedleDrop(track, trackIndex, seekSeconds, {
        fromManualDrag: true,
      });
    },
    [executeMechanicalNeedleDrop, sideTracks],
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
      if (inspectingAlbum) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleToggleStartStop();
      } else if (e.key === 'l' || e.key === 'L') {
        handleToggleCueLever();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleCueLever, handleToggleStartStop, inspectingAlbum]);

  const handleDragStart = (event: DragStartEvent) => {
    const album = event.active.data.current?.album as RecordAlbum | undefined;
    setDraggingAlbum(album ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const album = event.active.data.current?.album as RecordAlbum | undefined;
    setDraggingAlbum(null);
    if (event.over?.id === 'turntable-platter' && album) {
      // Never skip the sleeve extraction & dust-cover check ritual!
      foleyEngine.playCrateFlip();
      setInspectingAlbum(album);
    }
  };

  const handleFocusLinerNotes = useCallback(() => {
    setLinerNotesFlash(true);
    window.setTimeout(() => setLinerNotesFlash(false), 950);
  }, []);

  // Derive authentic VFD mechanical status readout
  const ritualStatusText = useMemo(() => {
    if (ritualOverrideText) return ritualOverrideText;
    if (!powerOn) return 'STANDBY · TURN ROTARY POWER ON';
    if (!dustCoverOpen && !loadedAlbum) return 'LID CLOSED · LIFT ACRYLIC COVER';
    if (!loadedAlbum) return 'PLATTER EMPTY · PULL LP FROM CRATE';
    if (!spinning && cueLeverUp) return 'LP SEATED · PRESS START TO SPIN';
    if (!spinning && !cueLeverUp) return 'STYLUS ON STATIC WAX · PRESS START';
    if (spinning && !tonearmOverPlatter) return `SPINNING ${rpm === 45 ? '45' : '33⅓'} RPM · MOVE ARM OR CUE DN`;
    if (spinning && cueLeverUp) return 'ARM POISED OVER GROOVE · LOWER CUE';
    return `PLAYING SIDE ${activeSide} · ${activeTrack?.title ?? ''}`;
  }, [
    activeSide,
    activeTrack?.title,
    cueLeverUp,
    dustCoverOpen,
    loadedAlbum,
    powerOn,
    ritualOverrideText,
    rpm,
    spinning,
    tonearmOverPlatter,
  ]);

  const ncmProfile = neteaseStatus?.profile ?? null;

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="listening-desk-shell" data-powered={powerOn ? 'true' : 'false'}>
        {/* Engraved Brass Manufacturer Nameplate & Recessed Hardware Utility Bezel */}
        <header className="desk-brass-header">
          <div className="brass-nameplate">
            <span className="plate-rivet left" aria-hidden="true" />
            <Disc3 size={17} className="plate-emblem" />
            <div className="plate-engraving">
              <h1>Singularity Turntable</h1>
              <span className="plate-serial">SL-1200G · QUARTZ DIRECT DRIVE · HI-RES PHONO DESK</span>
            </div>
            <span className="plate-rivet right" aria-hidden="true" />
          </div>

          <div className="utility-drawer-bezel" role="toolbar" aria-label="曲库与云端藏碟工具栏">
            <button
              type="button"
              className={`bezel-tab-btn ${neteaseStatus?.loggedIn ? 'is-connected' : ''}`}
              onClick={() => {
                foleyEngine.playSwitchClick(1.06);
                setNeteaseModalOpen(true);
              }}
            >
              {ncmProfile ? (
                <>
                  <Crown size={13} className="vip-crown-icon" />
                  <span>{ncmProfile.nickname}</span>
                  <span className="nav-vip-tag">{ncmProfile.vipLabel}</span>
                </>
              ) : (
                <>
                  <Cloud size={13} />
                  <span>网易云 VIP</span>
                </>
              )}
            </button>

            <button
              type="button"
              className="bezel-tab-btn"
              onClick={() => {
                foleyEngine.playSwitchClick(0.98);
                void handleQuickScan();
              }}
              disabled={scanning}
            >
              <RefreshCw size={13} className={scanning ? 'spin-icon' : ''} />
              <span>{scanning ? '扫描中...' : '刷新本地'}</span>
            </button>

            <button
              type="button"
              className="bezel-tab-btn"
              onClick={() => {
                foleyEngine.playSwitchClick(1.02);
                setLibraryModalOpen(true);
              }}
            >
              <FolderPlus size={13} />
              <span>本地母带 ({roots.length})</span>
            </button>
          </div>
        </header>

        <main className="studio-main">
          <div className="turntable-workspace">
            <TurntableDeck
              album={loadedAlbum}
              activeSide={activeSide}
              sideTracks={sideTracks}
              activeTrack={activeTrack}
              currentTrackIndex={currentTrackIndex}
              currentTimeSec={currentTimeSec}
              powerOn={powerOn}
              spinning={spinning}
              rpm={rpm}
              pitchPercent={pitchPercent}
              cueLeverUp={cueLeverUp}
              tonearmOverPlatter={tonearmOverPlatter}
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
              cameraPreset={cameraPreset}
              recordWeightMounted={recordWeightMounted}
              brushingActive={brushingActive}
              dustCleaned={dustCleaned}
              ritualStatusText={ritualStatusText}
              isBusyRitual={isBusyRitual}
              onChangeCameraPreset={setCameraPreset}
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
              onToggleRecordWeight={handleToggleRecordWeight}
              onTriggerBrush={handleTriggerBrush}
              onFlipSide={handleFlipSide}
              onEjectToSleeve={() => void handlePhysicalEjectToSleeve()}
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
                foleyEngine.playPreampRelay();
                setAnalogFxEnabled((v) => !v);
              }}
              onSetWarmthLevel={setWarmthLevel}
              onSetCrackleLevel={setCrackleLevel}
              onToggleFoley={() => setFoleyEnabled((v) => !v)}
              onNeedleDrop={handleNeedleDrop}
              onBlockedByDustCover={handleBlockedByDustCover}
              onFocusLinerNotes={handleFocusLinerNotes}
            />

            <QualityPanel
              album={loadedAlbum}
              activeSide={activeSide}
              activeTrack={activeTrack}
              currentTrackIndex={currentTrackIndex}
              currentTimeSec={currentTimeSec}
              isPlaying={spinning && powerOn && !cueLeverUp && tonearmOverPlatter}
              analogFxEnabled={analogFxEnabled}
              highlighted={linerNotesFlash}
              onSelectSide={(side) => void handleSelectSide(side)}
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
            onInspectAlbum={(alb) => setInspectingAlbum(alb)}
            onOpenLibraryModal={() => setLibraryModalOpen(true)}
            onOpenNeteaseModal={() => setNeteaseModalOpen(true)}
          />
        </main>

        <SleeveRitualModal
          album={inspectingAlbum}
          currentLoadedAlbum={loadedAlbum}
          dustCoverOpen={dustCoverOpen}
          isBusyRitual={isBusyRitual}
          onClose={() => {
            foleyEngine.playSleeveSlide(0.55);
            setInspectingAlbum(null);
          }}
          onOpenDustCover={handleToggleDustCover}
          onEjectCurrentRecord={handlePhysicalEjectToSleeve}
          onPlaceExtractedRecord={handlePlaceExtractedRecord}
        />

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
            <span>放至转盘进行抽碟上盘 · {draggingAlbum.title}</span>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
