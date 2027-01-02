import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  BookOpen,
  Cloud,
  Crown,
  Disc3,
  FolderPlus,
  Layers,
  Menu,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Volume2,
  X,
} from 'lucide-react';
import { api } from './api/client';
import { audioEngine } from './audio/AudioEngine';
import { foleyEngine } from './audio/FoleyEngine';
import { LibraryModal } from './components/LibraryModal';
import { NeteaseModal } from './components/NeteaseModal';
import { QualityPanel } from './components/QualityPanel';
import { RecordShelf, type ShelfSourceFilter } from './components/RecordShelf';
import { SleeveRitualModal } from './components/SleeveRitualModal';
import { Turntable3DScene, type CameraPreset } from './components/turntable3d/Turntable3DScene';
import { formatDuration } from './utils/turntableMath';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

type ActiveDrawer = 'none' | 'crate' | 'sleeve' | 'menu';

const CAMERA_LABELS: Array<{ id: CameraPreset; keyHint: string; label: string }> = [
  { id: 'panorama', keyHint: '1', label: '全景' },
  { id: 'deck', keyHint: '2', label: '唱盘' },
  { id: 'macro', keyHint: '3', label: '微距' },
  { id: 'preamp', keyHint: '4', label: '胆前级' },
  { id: 'crate', keyHint: '5', label: '木箱' },
];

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

  // GTA-style Zero-HUD Immersion state: all floating chrome fades to 0 when idle!
  const [uiAwake, setUiAwake] = useState(true);
  const [hoverHint, setHoverHint] = useState<string | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>('none');
  const [inspectingAlbum, setInspectingAlbum] = useState<RecordAlbum | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  // Active platter & playback state
  const [loadedAlbumId, setLoadedAlbumId] = useState<string | null>(null);
  const [activeSide, setActiveSide] = useState<'A' | 'B'>('A');
  const [currentTrackIndex, setCurrentTrackIndex] = useState(0);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [flipTrigger, setFlipTrigger] = useState(0);

  // Authentic resting hardware state (approach your desk: standby + closed acrylic dust cover!)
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
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('panorama');

  // Physical desktop accessories state
  const [recordWeightMounted, setRecordWeightMounted] = useState(false);
  const [brushingActive, setBrushingActive] = useState(false);

  // Multi-step mechanical ritual guard
  const [ritualOverrideText, setRitualOverrideText] = useState<string | null>(null);
  const [isBusyRitual, setIsBusyRitual] = useState(false);
  const ritualTokenRef = useRef(0);

  // Opt-in 12AX7 Tube Phono FX (strictly bypassed by default -> Pure Direct!)
  const [analogFxEnabled, setAnalogFxEnabled] = useState(false);
  const [warmthLevel, setWarmthLevel] = useState(0.35);
  const [crackleLevel, setCrackleLevel] = useState(0.28);
  const [foleyEnabled, setFoleyEnabled] = useState(true);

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
  const hasOverlayOpen =
    activeDrawer !== 'none' || Boolean(inspectingAlbum) || libraryModalOpen || neteaseModalOpen;

  const wakeUi = useCallback(() => {
    setUiAwake(true);
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      setUiAwake(false);
    }, 3200);
  }, []);

  useEffect(() => {
    wakeUi();
    const onActivity = () => wakeUi();
    window.addEventListener('pointermove', onActivity, { passive: true });
    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onActivity);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    };
  }, [wakeUi]);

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
            ? `连接本地音频引擎失败：${err.message}`
            : '无法连接到本地音频服务',
        );
      }
    })();
    return () => {
      active = false;
    };
  }, [showToast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshLibrary({ source: sourceFilter, q: searchQuery }).catch(() => {});
    }, 150);
    return () => window.clearTimeout(timer);
  }, [searchQuery, sourceFilter, refreshLibrary]);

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

        if (!cueLeverUp && !options.fromManualDrag) {
          setRitualOverrideText('LIFTING HYDRAULIC CUE...');
          foleyEngine.playCueLever(true);
          audioEngine.fadeForCue(true, 80);
          setCueLeverUp(true);
          await sleep(240);
          audioEngine.pause();
          if (ritualTokenRef.current !== token) return;
        }

        if (!tonearmOverPlatter && !options.fromManualDrag) {
          foleyEngine.playTonearmClip(false);
        }
        setTonearmOverPlatter(true);
        setCurrentTrackIndex(trackIndex);
        setCurrentTimeSec(seekSeconds);

        if (!options.fromManualDrag) {
          setRitualOverrideText(
            `SWINGING ARM TO TRACK ${String(track.trackNo || trackIndex + 1).padStart(2, '0')}...`,
          );
          await sleep(420);
          if (ritualTokenRef.current !== token) return;
        }

        setRitualOverrideText('HYDRAULIC CUE LOWERING...');
        foleyEngine.playCueLever(false);
        setCueLeverUp(false);

        const [preloadOutcome] = await Promise.allSettled([preloadPromise, sleep(520)]);
        if (ritualTokenRef.current !== token) return;

        if (preloadOutcome.status === 'rejected') {
          throw preloadOutcome.reason;
        }

        foleyEngine.playStylusTouchdown();

        if (powerOn && spinning) {
          audioEngine.fadeForCue(false, 120);
          await audioEngine.play();
        } else if (!powerOn) {
          showToast('唱针已落入沟槽：请点击唱机左前方 POWER 旋钮通电，再按下 START');
        } else if (!spinning) {
          showToast('唱针已落入沟槽：请点击唱机左下方 START · STOP（或按 Space）启动转盘');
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

  useEffect(() => {
    const audio = audioEngine.getElement();

    const onTimeUpdate = () => setCurrentTimeSec(audio.currentTime || 0);

    const onEnded = () => {
      const nextIdx = currentTrackIndex + 1;
      const nextTrack = sideTracks[nextIdx];
      if (nextTrack) {
        setCurrentTrackIndex(nextIdx);
        void (async () => {
          try {
            await prepareTrackStream(nextTrack, 0);
            if (powerOn && spinning && !cueLeverUp) await audioEngine.play();
          } catch (err) {
            showToast(err instanceof Error ? err.message : '下一曲加载失败');
          }
        })();
      } else if (autoReturn) {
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
          showToast(`Side ${activeSide} 播放完毕，唱臂已自动归位并停盘`);
        })();
      } else {
        setCueLeverUp(false);
        foleyEngine.startRunoutLoop(rpm);
        showToast(`Side ${activeSide} 已进入尾槽（Run-out），拨动 CUE 杆抬臂停止`);
      }
    };

    const onError = () => {
      showToast('音频流播放失败（本地 ALAC 请确认已安装 ffmpeg；网易云请确认会员状态）');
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
      showToast(`防尘盖闭合中：请先点击透明亚克力防尘盖将其掀开，再${actionLabel}`);
    },
    [showToast],
  );

  const handlePlaceExtractedRecord = useCallback(
    (album: RecordAlbum) => {
      foleyEngine.stopRunoutLoop();
      foleyEngine.playPlatterDrop();
      audioEngine.stop();
      audioEngine.setDustFactor(1.0);
      setLoadedAlbumId(album.id);
      setPinnedAlbum(album);
      setActiveSide('A');
      setCurrentTrackIndex(0);
      setCurrentTimeSec(0);
      setTonearmOverPlatter(false);
      setCueLeverUp(true);
      setSpinning(false);
      setInspectingAlbum(null);
      setActiveDrawer('none');
      setCameraPreset('deck');
      showToast(
        powerOn
          ? `已将《${album.title}》轻放上盘：按下 START 启动转盘，再移臂落针`
          : `已将《${album.title}》轻放上盘：请先旋开 POWER 电源，按下 START 并移臂落针`,
      );
    },
    [powerOn, showToast],
  );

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
      showToast(`已将《${loadedAlbum.title}》装回纸袋放回实木唱片箱`);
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
    if (!powerOn || isBusyRitual) {
      if (!powerOn) showToast('请先点击唱机左前方 POWER 旋钮开启电源');
      return;
    }
    foleyEngine.playSwitchClick(0.92);

    if (spinning) {
      foleyEngine.stopRunoutLoop();
      audioEngine.fadeForCue(true, 110);
      window.setTimeout(() => audioEngine.pause(), 115);
      setSpinning(false);
    } else {
      setSpinning(true);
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
      foleyEngine.playCueLever(true);
      foleyEngine.stopRunoutLoop();
      audioEngine.fadeForCue(true, 80);
      window.setTimeout(() => audioEngine.pause(), 85);
      setCueLeverUp(true);
    } else {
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
      showToast('请先放上一张黑胶唱片，再压上黄铜稳盘镇');
      return;
    }
    if (!dustCoverOpen) {
      handleBlockedByDustCover('操作黄铜唱片镇');
      return;
    }
    setRecordWeightMounted((prev) => {
      const next = !prev;
      foleyEngine.playBrassWeight(next);
      showToast(next ? '已压上黄铜稳盘镇' : '已取下黄铜稳盘镇放回皮垫');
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
      showToast('请先开机并按下 START 让黑胶转动，再用碳纤维刷轻扫');
      return;
    }
    if (!cueLeverUp && tonearmOverPlatter) {
      showToast('请先拨起液压 CUE 杆抬起唱臂，再使用碳纤维刷');
      return;
    }

    setBrushingActive(true);
    foleyEngine.playCarbonBrushSweep(2.6);
    setRitualOverrideText('BRUSHING ANTI-STATIC CARBON FIBERS...');
    window.setTimeout(() => {
      setBrushingActive(false);
      audioEngine.setDustFactor(0.22);
      setRitualOverrideText(null);
      showToast('碳纤维防静电清扫完成：表面浮尘底噪已降低');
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
      setActiveDrawer('none');
      void executeMechanicalNeedleDrop(track, index, 0, { fromManualDrag: false });
    },
    [dustCoverOpen, executeMechanicalNeedleDrop, handleBlockedByDustCover, sideTracks],
  );

  const handleNeedleDrop = useCallback(
    (trackIndex: number, seekSeconds: number) => {
      const track = sideTracks[trackIndex] ?? null;
      if (!track) return;
      void executeMechanicalNeedleDrop(track, trackIndex, seekSeconds, { fromManualDrag: true });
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
      setActiveDrawer('none');
      setLibraryModalOpen(true);
      return;
    }
    setScanning(true);
    try {
      const res: ScanResult = await api.scanLibrary(false);
      await refreshLibrary();
      showToast(`本地扫描完成：+${res.added} 新增 / ~${res.updated} 更新`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '扫描失败');
    } finally {
      setScanning(false);
    }
  };

  // GTA-style immersive keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        setInspectingAlbum(null);
        setActiveDrawer('none');
        setLibraryModalOpen(false);
        setNeteaseModalOpen(false);
        setCameraPreset('panorama');
        setUiAwake(false);
        return;
      }

      if (inspectingAlbum || libraryModalOpen || neteaseModalOpen) return;

      if (e.key === 'Tab') {
        e.preventDefault();
        setActiveDrawer((d) => (d === 'menu' ? 'none' : 'menu'));
      } else if (e.code === 'Space') {
        e.preventDefault();
        handleToggleStartStop();
      } else if (e.key === 'l' || e.key === 'L') {
        handleToggleCueLever();
      } else if (e.key === 'c' || e.key === 'C') {
        setCameraPreset('crate');
        setActiveDrawer((d) => (d === 'crate' ? 'none' : 'crate'));
      } else if (e.key === 'n' || e.key === 'N') {
        setCameraPreset('sleeve');
        setActiveDrawer((d) => (d === 'sleeve' ? 'none' : 'sleeve'));
      } else if (e.key === '1') {
        setCameraPreset('panorama');
      } else if (e.key === '2') {
        setCameraPreset('deck');
      } else if (e.key === '3') {
        setCameraPreset('macro');
      } else if (e.key === '4') {
        setCameraPreset('preamp');
      } else if (e.key === '5') {
        setCameraPreset('crate');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleToggleCueLever,
    handleToggleStartStop,
    inspectingAlbum,
    libraryModalOpen,
    neteaseModalOpen,
  ]);

  const ritualStatusText = useMemo(() => {
    if (ritualOverrideText) return ritualOverrideText;
    if (!powerOn) return 'STANDBY · 点击 3D 电源旋钮开机';
    if (!dustCoverOpen && !loadedAlbum) return 'LID CLOSED · 点击透明防尘盖掀开';
    if (!loadedAlbum) return 'PLATTER EMPTY · 点击左侧 3D 木箱抽碟';
    if (!spinning && cueLeverUp) return 'LP SEATED · 点击 START 启动转盘';
    if (!spinning && !cueLeverUp) return 'STYLUS ON WAX · 按 START 启动电机';
    if (spinning && !tonearmOverPlatter) return `SPINNING ${rpm === 45 ? '45' : '33⅓'} RPM · 拖动唱头落针`;
    if (spinning && cueLeverUp) return 'ARM POISED · 拨下液压 CUE 杆落针';
    const q = activeTrack?.quality;
    const spec = q
      ? `${q.format}${q.bitDepth ? ` ${q.bitDepth}b` : ''}${q.sampleRate ? `/${Math.round(q.sampleRate / 1000)}k` : ''}`
      : '';
    return `${activeTrack?.title ?? ''} · ${spec} · ${analogFxEnabled ? 'TUBE PHONO' : 'PURE DIRECT'}`;
  }, [
    activeTrack,
    analogFxEnabled,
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
  const showFloatingDock = (uiAwake || Boolean(ritualOverrideText)) && !hasOverlayOpen;

  return (
    <div className="panoramic-app-root">
      {/* Screen-reader & desktop smoke-test heading (zero visual chrome when idle!) */}
      <h1 className="sr-only">Singularity Turntable</h1>

      {/* macOS invisible top drag strip */}
      <div className="macos-drag-strip" aria-hidden="true" />

      {/* 100vw x 100vh Full-Viewport Panoramic 3D Listening Room */}
      <Turntable3DScene
        album={loadedAlbum}
        albums={albums}
        activeSide={activeSide}
        sideTracks={sideTracks}
        currentTrackIndex={currentTrackIndex}
        powerOn={powerOn}
        spinning={spinning}
        rpm={rpm}
        pitchPercent={pitchPercent}
        cueLeverUp={cueLeverUp}
        tonearmOverPlatter={tonearmOverPlatter}
        dustCoverOpen={dustCoverOpen}
        plinthFinish={plinthFinish}
        cameraPreset={cameraPreset}
        flipTrigger={flipTrigger}
        recordWeightMounted={recordWeightMounted}
        brushingActive={brushingActive}
        analogFxEnabled={analogFxEnabled}
        volume={volume}
        muted={muted}
        warmthLevel={warmthLevel}
        crackleLevel={crackleLevel}
        onTogglePower={handleTogglePower}
        onToggleStartStop={handleToggleStartStop}
        onSetRpm={handleSetRpm}
        onSetPitchPercent={setPitchPercent}
        onToggleCueLever={handleToggleCueLever}
        onToggleDustCover={handleToggleDustCover}
        onToggleRecordWeight={handleToggleRecordWeight}
        onTriggerBrush={handleTriggerBrush}
        onToggleAnalogFx={() => {
          foleyEngine.playPreampRelay();
          setAnalogFxEnabled((v) => !v);
        }}
        onToggleMute={() => {
          foleyEngine.playSwitchClick(0.85);
          setMuted((m) => !m);
        }}
        onSetVolume={(v) => {
          setMuted(false);
          setVolume(v);
        }}
        onSetWarmthLevel={setWarmthLevel}
        onSetCrackleLevel={setCrackleLevel}
        onNeedleDrop={handleNeedleDrop}
        onBlockedByDustCover={handleBlockedByDustCover}
        onChangeCameraPreset={setCameraPreset}
        onOpenCrate={() => {
          foleyEngine.playCrateFlip();
          setCameraPreset('crate');
          setActiveDrawer('crate');
        }}
        onOpenLinerNotes={() => {
          foleyEngine.playCrateFlip();
          setCameraPreset('sleeve');
          setActiveDrawer('sleeve');
        }}
        onHoverHint={setHoverHint}
      />

      {/* Diegetic 3D Hover Micro-Prompt (appears ONLY when pointing at interactive 3D hardware) */}
      {hoverHint && !hasOverlayOpen && (
        <div className="diegetic-hover-pill" aria-live="polite">
          {hoverHint}
        </div>
      )}

      {/* GTA-Style Whisper Dock: completely dissolves to 0% opacity when user stops interacting! */}
      <div className={`cinematic-dock ${showFloatingDock ? 'is-visible' : ''}`}>
        <div className="dock-status-pill">
          <span className={`dock-led ${powerOn ? 'is-on' : ''}`} />
          <span className="dock-status-text">{ritualStatusText}</span>
          {activeTrack && (
            <span className="dock-time">
              {formatDuration(currentTimeSec)} / {formatDuration(activeTrack.duration)}
            </span>
          )}
        </div>

        <div className="dock-cam-group" role="group" aria-label="机位切换">
          {CAMERA_LABELS.map((cam) => (
            <button
              key={cam.id}
              type="button"
              className={`dock-chip ${cameraPreset === cam.id ? 'is-active' : ''}`}
              onClick={() => {
                foleyEngine.playSwitchClick(1.04);
                setCameraPreset(cam.id);
              }}
              title={`快捷键 ${cam.keyHint}`}
            >
              {cam.label}
            </button>
          ))}
        </div>

        <div className="dock-action-group">
          <button
            type="button"
            className="dock-chip"
            onClick={() => {
              foleyEngine.playCrateFlip();
              setCameraPreset('crate');
              setActiveDrawer('crate');
            }}
            title="翻找实木唱片箱 (C)"
          >
            <Disc3 size={13} />
            <span>唱片箱</span>
          </button>

          <button
            type="button"
            className="dock-chip"
            onClick={() => {
              foleyEngine.playCrateFlip();
              setCameraPreset('sleeve');
              setActiveDrawer('sleeve');
            }}
            title="查看印刷曲目内页 (N)"
          >
            <BookOpen size={13} />
            <span>曲目单</span>
          </button>

          {loadedAlbum?.hasSideB && (
            <button
              type="button"
              className="dock-chip"
              disabled={isBusyRitual}
              onClick={() => void handleSelectSide(activeSide === 'A' ? 'B' : 'A')}
              title="按真实流程停盘翻面"
            >
              <RotateCw size={13} />
              <span>翻至 {activeSide === 'A' ? 'B' : 'A'}</span>
            </button>
          )}

          {loadedAlbum && (
            <button
              type="button"
              className="dock-chip"
              disabled={isBusyRitual}
              onClick={() => void handlePhysicalEjectToSleeve()}
              title="抬臂停盘并收起黑胶回袋"
            >
              <RotateCcw size={13} />
              <span>收碟</span>
            </button>
          )}

          <button
            type="button"
            className="dock-chip is-menu-trigger"
            onClick={() => {
              foleyEngine.playSwitchClick(1.0);
              setActiveDrawer('menu');
            }}
            title="呼出系统与曲库菜单 (Tab)"
          >
            <Menu size={13} />
            <span>菜单</span>
          </button>
        </div>
      </div>

      {/* On-Demand Crate Digging Drawer ([C] or click 3D walnut crate) */}
      <RecordShelf
        open={activeDrawer === 'crate'}
        albums={albums}
        loadedAlbumId={loadedAlbumId}
        sourceFilter={sourceFilter}
        searchQuery={searchQuery}
        onClose={() => {
          setActiveDrawer('none');
          setCameraPreset('panorama');
        }}
        onSourceFilterChange={setSourceFilter}
        onSearchChange={setSearchQuery}
        onInspectAlbum={(alb) => {
          setActiveDrawer('none');
          setInspectingAlbum(alb);
        }}
        onOpenLibraryModal={() => {
          setActiveDrawer('none');
          setLibraryModalOpen(true);
        }}
        onOpenNeteaseModal={() => {
          setActiveDrawer('none');
          setNeteaseModalOpen(true);
        }}
      />

      {/* On-Demand Printed Liner Notes Folio ([N] or click 3D jacket stand) */}
      <QualityPanel
        open={activeDrawer === 'sleeve'}
        album={loadedAlbum}
        activeSide={activeSide}
        activeTrack={activeTrack}
        currentTrackIndex={currentTrackIndex}
        currentTimeSec={currentTimeSec}
        isPlaying={spinning && powerOn && !cueLeverUp && tonearmOverPlatter}
        analogFxEnabled={analogFxEnabled}
        onClose={() => {
          setActiveDrawer('none');
          setCameraPreset('panorama');
        }}
        onSelectSide={(side) => {
          setActiveDrawer('none');
          void handleSelectSide(side);
        }}
        onSelectTrack={handleSelectTrack}
        onChangeVinylColor={(hex) => void handleChangeVinylColor(hex)}
      />

      {/* GTA-Style On-Demand System Pause Menu ([Tab] or click Menu) */}
      {activeDrawer === 'menu' && (
        <div
          className="immersive-drawer-backdrop is-center"
          role="dialog"
          aria-modal="true"
          aria-label="系统与曲库菜单"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveDrawer('none');
          }}
        >
          <div className="system-pause-panel">
            <header className="drawer-header">
              <div>
                <span className="drawer-eyebrow">SINGULARITY TURNTABLE · SL-1200G / PHONO-01</span>
                <h2>听音室控制台</h2>
              </div>
              <button
                type="button"
                className="drawer-close-btn"
                onClick={() => setActiveDrawer('none')}
                aria-label="关闭菜单"
              >
                <X size={16} />
              </button>
            </header>

            <div className="pause-section">
              <span className="pause-label">曲库与云端藏碟</span>
              <div className="pause-grid">
                <button
                  type="button"
                  className="pause-tile"
                  onClick={() => {
                    setActiveDrawer('none');
                    setLibraryModalOpen(true);
                  }}
                >
                  <FolderPlus size={16} />
                  <div>
                    <strong>本地无损曲库 ({roots.length})</strong>
                    <span>导入 FLAC / WAV / ALAC 目录</span>
                  </div>
                </button>

                <button
                  type="button"
                  className="pause-tile"
                  onClick={() => {
                    setActiveDrawer('none');
                    setNeteaseModalOpen(true);
                  }}
                >
                  {ncmProfile ? <Crown size={16} className="vip-crown-icon" /> : <Cloud size={16} />}
                  <div>
                    <strong>{ncmProfile ? `${ncmProfile.nickname} · ${ncmProfile.vipLabel}` : '网易云音乐 VIP'}</strong>
                    <span>{ncmProfile ? '管理同步歌单与音质' : '扫码登录同步黑胶藏碟'}</span>
                  </div>
                </button>

                <button
                  type="button"
                  className="pause-tile"
                  disabled={scanning}
                  onClick={() => void handleQuickScan()}
                >
                  <RefreshCw size={16} className={scanning ? 'spin-icon' : ''} />
                  <div>
                    <strong>{scanning ? '正在增量扫描...' : '刷新本地目录'}</strong>
                    <span>检测新增无损母带专辑</span>
                  </div>
                </button>

                <button
                  type="button"
                  className="pause-tile"
                  onClick={() => {
                    setActiveDrawer('crate');
                    setCameraPreset('crate');
                  }}
                >
                  <Disc3 size={16} />
                  <div>
                    <strong>打开实木唱片箱</strong>
                    <span>共 {albums.length} 张可抽碟黑胶</span>
                  </div>
                </button>
              </div>
            </div>

            <div className="pause-section">
              <span className="pause-label">硬件材质与声学设定</span>
              <div className="pause-toggles">
                <button
                  type="button"
                  className="pause-toggle-btn"
                  onClick={() => {
                    foleyEngine.playSwitchClick(1.08);
                    setPlinthFinish((f) => (f === 'silver' ? 'walnut' : 'silver'));
                  }}
                >
                  <Layers size={14} />
                  <span>底座材质：{plinthFinish === 'walnut' ? '缎面胡桃木' : '拉丝银铝'}</span>
                </button>

                <button
                  type="button"
                  className={`pause-toggle-btn ${dustCoverOpen ? 'is-on' : ''}`}
                  onClick={handleToggleDustCover}
                >
                  <Layers size={14} />
                  <span>亚克力防尘盖：{dustCoverOpen ? '已掀开' : '已闭合'}</span>
                </button>

                <button
                  type="button"
                  className={`pause-toggle-btn ${analogFxEnabled ? 'is-on' : ''}`}
                  onClick={() => {
                    foleyEngine.playPreampRelay();
                    setAnalogFxEnabled((v) => !v);
                  }}
                >
                  <SlidersHorizontal size={14} />
                  <span>前级模式：{analogFxEnabled ? '12AX7 胆机暖声' : 'Pure Direct 零染色直通'}</span>
                </button>

                <button
                  type="button"
                  className={`pause-toggle-btn ${autoReturn ? 'is-on' : ''}`}
                  onClick={() => {
                    foleyEngine.playSwitchClick(1.04);
                    setAutoReturn((v) => !v);
                  }}
                >
                  <RotateCcw size={14} />
                  <span>尾槽自动归位：{autoReturn ? '开启' : '关闭（尾槽循环）'}</span>
                </button>

                <button
                  type="button"
                  className={`pause-toggle-btn ${foleyEnabled ? 'is-on' : ''}`}
                  onClick={() => setFoleyEnabled((v) => !v)}
                >
                  <Volume2 size={14} />
                  <span>机械与抽碟拟音：{foleyEnabled ? '开启' : '静音'}</span>
                </button>
              </div>
            </div>

            <footer className="pause-shortcuts">
              <span><code>Space</code> 启停转盘</span>
              <span><code>L</code> 液压抬放唱臂</span>
              <span><code>1-5</code> 切换机位</span>
              <span><code>C</code> 唱片箱</span>
              <span><code>N</code> 曲目单</span>
              <span><code>Tab</code> 菜单</span>
              <span><code>Esc</code> 隐去全部界面</span>
            </footer>
          </div>
        </div>
      )}

      {/* Physical 12" Sleeve Inspection & Vinyl Extraction Bench */}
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
  );
}
