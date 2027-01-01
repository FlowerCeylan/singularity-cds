/**
 * Module-level AudioEngine singleton outside React component lifecycles.
 * Guarantees createMediaElementSource is called strictly once per <audio> element
 * and keeps the main playback path bit-transparent (Pure Direct) by default.
 */

export interface StereoRmsReading {
  leftDb: number;
  rightDb: number;
}

class AudioEngineSingleton {
  private audio: HTMLAudioElement;
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private musicGain: GainNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private bufferL: Float32Array<ArrayBuffer> | null = null;
  private bufferR: Float32Array<ArrayBuffer> | null = null;
  private currentTrackId: string | null = null;
  private targetVolume = 0.85;
  private muted = false;

  constructor() {
    this.audio = new Audio();
    // Mandatory so Web Audio AnalyserNode never outputs silent zeros on CORS streams
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'metadata';

    // Resume AudioContext on first user interaction
    if (typeof window !== 'undefined') {
      const unlock = () => {
        void this.ensureGraphReady();
      };
      window.addEventListener('pointerdown', unlock, { once: true, passive: true });
      window.addEventListener('keydown', unlock, { once: true, passive: true });
    }
  }

  private async ensureGraphReady(): Promise<void> {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.sourceNode = this.ctx.createMediaElementSource(this.audio);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.muted ? 0 : this.targetVolume;

      // Pure Direct main path: source -> musicGain -> destination
      this.sourceNode.connect(this.musicGain);
      this.musicGain.connect(this.ctx.destination);

      // Parallel L/R tap for stereo IEC 60268-17 analog VU meters
      const splitter = this.ctx.createChannelSplitter(2);
      this.analyserL = this.ctx.createAnalyser();
      this.analyserR = this.ctx.createAnalyser();
      this.analyserL.fftSize = 1024;
      this.analyserR.fftSize = 1024;
      this.bufferL = new Float32Array(new ArrayBuffer(this.analyserL.fftSize * 4));
      this.bufferR = new Float32Array(new ArrayBuffer(this.analyserR.fftSize * 4));

      this.musicGain.connect(splitter);
      splitter.connect(this.analyserL, 0);
      splitter.connect(this.analyserR, 1);
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  getElement(): HTMLAudioElement {
    return this.audio;
  }

  getCurrentTrackId(): string | null {
    return this.currentTrackId;
  }

  async loadTrack(trackId: string, streamUrl: string, seekSeconds = 0): Promise<void> {
    await this.ensureGraphReady();
    if (this.currentTrackId !== trackId) {
      this.currentTrackId = trackId;
      this.audio.src = streamUrl;
      this.audio.load();
    }
    if (seekSeconds > 0) {
      await this.seek(seekSeconds);
    }
  }

  async play(): Promise<void> {
    await this.ensureGraphReady();
    await this.audio.play();
  }

  pause(): void {
    this.audio.pause();
  }

  stop(): void {
    this.audio.pause();
    if (this.audio.readyState >= 1) {
      this.audio.currentTime = 0;
    }
  }

  async seek(seconds: number): Promise<void> {
    const safeSec = Math.max(0, seconds);
    if (this.audio.readyState >= 1) {
      const clamped = Number.isFinite(this.audio.duration)
        ? Math.min(safeSec, Math.max(0, this.audio.duration - 0.05))
        : safeSec;
      this.audio.currentTime = clamped;
      return;
    }

    await new Promise<void>((resolve) => {
      const onMeta = () => {
        this.audio.removeEventListener('loadedmetadata', onMeta);
        const clamped = Number.isFinite(this.audio.duration)
          ? Math.min(safeSec, Math.max(0, this.audio.duration - 0.05))
          : safeSec;
        this.audio.currentTime = clamped;
        resolve();
      };
      this.audio.addEventListener('loadedmetadata', onMeta, { once: true });
    });
  }

  setVolume(volume: number): void {
    this.targetVolume = Math.max(0, Math.min(1, volume));
    if (this.musicGain && this.ctx && !this.muted) {
      this.musicGain.gain.setTargetAtTime(this.targetVolume, this.ctx.currentTime, 0.015);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(muted ? 0 : this.targetVolume, this.ctx.currentTime, 0.015);
    }
  }

  /**
   * Smooth gain ramp used during manual tonearm lift (80ms to 0) and stylus landing (120ms back in).
   */
  fadeForCue(silent: boolean, durationMs: number): void {
    if (!this.musicGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    const target = silent || this.muted ? 0 : this.targetVolume;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, now);
    this.musicGain.gain.linearRampToValueAtTime(target, now + durationMs / 1000);
  }

  /**
   * Analog turntable speed/pitch coupling: disables digital time-stretching
   * so ±8% pitch and 33⅓/45 speed changes shift pitch & tempo together like vinyl.
   */
  setPlaybackRate(rate: number): void {
    const safeRate = Math.max(0.5, Math.min(2.0, rate));
    const el = this.audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    const isNominal = Math.abs(safeRate - 1) < 0.0005;
    if ('preservesPitch' in el) el.preservesPitch = isNominal;
    if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = isNominal;
    this.audio.playbackRate = safeRate;
  }

  getCurrentTime(): number {
    return Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
  }

  isPlaying(): boolean {
    return !this.audio.paused && !this.audio.ended;
  }

  getStereoRmsDb(): StereoRmsReading {
    if (!this.analyserL || !this.analyserR || !this.bufferL || !this.bufferR || this.audio.paused) {
      return { leftDb: -60, rightDb: -60 };
    }

    this.analyserL.getFloatTimeDomainData(this.bufferL);
    this.analyserR.getFloatTimeDomainData(this.bufferR);

    let sumL = 0;
    let sumR = 0;
    const len = this.bufferL.length;
    for (let i = 0; i < len; i++) {
      const l = this.bufferL[i] ?? 0;
      const r = this.bufferR[i] ?? 0;
      sumL += l * l;
      sumR += r * r;
    }

    const rmsL = Math.sqrt(sumL / len);
    const rmsR = Math.sqrt(sumR / len);
    const leftDb = rmsL > 1e-6 ? 20 * Math.log10(rmsL) : -60;
    const rightDb = rmsR > 1e-6 ? 20 * Math.log10(rmsR) : -60;
    return { leftDb, rightDb };
  }
}

export const audioEngine = new AudioEngineSingleton();
