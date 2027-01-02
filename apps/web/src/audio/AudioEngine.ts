/**
 * Module-level AudioEngine singleton outside React component lifecycles.
 * Guarantees createMediaElementSource is called strictly once per <audio> element.
 *
 * Signal Graph:
 * - Pure Direct (Default, analogFxEnabled = false):
 *     <audio crossOrigin="anonymous"> -> sourceNode -> musicGain -> destination
 *     (bit-transparent, zero forced EQ/distortion; parallel L/R AnalyserNode taps for VU meters)
 * - Opt-In Analog Mode (analogFxEnabled = true):
 *     Adds subtle selectable preamp warmth shelf + organic loopable vinyl surface crackle
 *     (fades in only while needle is resting on spinning wax).
 */

export interface StereoRmsReading {
  leftDb: number;
  rightDb: number;
}

class AudioEngineSingleton {
  private audio: HTMLAudioElement;
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private warmthLowShelf: BiquadFilterNode | null = null;
  private warmthHighShelf: BiquadFilterNode | null = null;
  private musicGain: GainNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private bufferL: Float32Array<ArrayBuffer> | null = null;
  private bufferR: Float32Array<ArrayBuffer> | null = null;

  // Opt-in vinyl surface crackle generator (strictly 0 gain by default)
  private crackleSource: AudioBufferSourceNode | null = null;
  private crackleGain: GainNode | null = null;

  private currentTrackId: string | null = null;
  private targetVolume = 0.85;
  private muted = false;
  private analogFxEnabled = false;
  private warmthLevel = 0.35;
  private crackleLevel = 0.28;
  private dustFactor = 1.0; // 1.0 = normal surface dust, lowered to ~0.22 after carbon-fiber brush sweep
  private needleOnSpinningWax = false;
  private nominalRate = 1.0;
  private nudgeRateFactor = 1.0;

  constructor() {
    this.audio = new Audio();
    // Mandatory so Web Audio AnalyserNode never outputs silent zeros on CORS streams
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'metadata';

    if (typeof window !== 'undefined') {
      const unlock = () => {
        void this.ensureGraphReady();
      };
      window.addEventListener('pointerdown', unlock, { once: true, passive: true });
      window.addEventListener('keydown', unlock, { once: true, passive: true });
    }
  }

  private createVinylCrackleBuffer(ctx: AudioContext): AudioBuffer {
    const durationSec = 4.0;
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, len, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let pink = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        pink = 0.96 * pink + 0.04 * white;
        let sample = pink * 0.14;
        // Sparse organic vinyl dust ticks
        const r = Math.random();
        if (r > 0.9994) {
          sample += (Math.random() * 2 - 1) * 0.72;
        } else if (r > 0.9975) {
          sample += (Math.random() * 2 - 1) * 0.24;
        }
        data[i] = sample;
      }
    }
    return buffer;
  }

  private async ensureGraphReady(): Promise<void> {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.sourceNode = this.ctx.createMediaElementSource(this.audio);

      // Transparent 0 dB shelves in Pure Direct mode; engaged only when analogFxEnabled = true
      this.warmthLowShelf = this.ctx.createBiquadFilter();
      this.warmthLowShelf.type = 'lowshelf';
      this.warmthLowShelf.frequency.value = 180;
      this.warmthLowShelf.gain.value = 0;

      this.warmthHighShelf = this.ctx.createBiquadFilter();
      this.warmthHighShelf.type = 'highshelf';
      this.warmthHighShelf.frequency.value = 9500;
      this.warmthHighShelf.gain.value = 0;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.muted ? 0 : this.targetVolume;

      this.sourceNode
        .connect(this.warmthLowShelf)
        .connect(this.warmthHighShelf)
        .connect(this.musicGain);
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

      // Parallel opt-in vinyl surface crackle loop (default gain = 0)
      const crackleBuf = this.createVinylCrackleBuffer(this.ctx);
      this.crackleSource = this.ctx.createBufferSource();
      this.crackleSource.buffer = crackleBuf;
      this.crackleSource.loop = true;

      const crackleFilter = this.ctx.createBiquadFilter();
      crackleFilter.type = 'bandpass';
      crackleFilter.frequency.value = 3200;
      crackleFilter.Q.value = 0.65;

      this.crackleGain = this.ctx.createGain();
      this.crackleGain.gain.value = 0;

      this.crackleSource.connect(crackleFilter).connect(this.crackleGain).connect(this.ctx.destination);
      this.crackleSource.start();

      this.syncAnalogFxNodes();
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  private syncAnalogFxNodes(): void {
    if (!this.ctx || !this.warmthLowShelf || !this.warmthHighShelf || !this.crackleGain) return;
    const now = this.ctx.currentTime;

    if (this.analogFxEnabled) {
      // Gentle phono preamp tube warmth (+0 to +2.8 dB low-mid warmth, -0 to -2.2 dB silky top roll-off)
      this.warmthLowShelf.gain.setTargetAtTime(this.warmthLevel * 2.8, now, 0.04);
      this.warmthHighShelf.gain.setTargetAtTime(-this.warmthLevel * 2.2, now, 0.04);
    } else {
      // Strictly flat 0 dB Pure Direct bypass
      this.warmthLowShelf.gain.setTargetAtTime(0, now, 0.03);
      this.warmthHighShelf.gain.setTargetAtTime(0, now, 0.03);
    }

    // Crackle fades in ONLY when Analog FX is enabled AND stylus rests on spinning wax
    const activeCrackleGain =
      this.analogFxEnabled && this.needleOnSpinningWax && !this.muted
        ? this.crackleLevel * this.dustFactor * 0.08 * this.targetVolume
        : 0;
    this.crackleGain.gain.setTargetAtTime(activeCrackleGain, now, 0.08);
  }

  setAnalogFx(params: {
    enabled: boolean;
    warmthLevel: number;
    crackleLevel: number;
  }): void {
    this.analogFxEnabled = params.enabled;
    this.warmthLevel = Math.max(0, Math.min(1, params.warmthLevel));
    this.crackleLevel = Math.max(0, Math.min(1, params.crackleLevel));
    this.syncAnalogFxNodes();
  }

  setDustFactor(factor: number): void {
    this.dustFactor = Math.max(0.15, Math.min(1, factor));
    this.syncAnalogFxNodes();
  }

  setNeedleOnSpinningWax(active: boolean): void {
    this.needleOnSpinningWax = active;
    this.syncAnalogFxNodes();
  }

  getElement(): HTMLAudioElement {
    return this.audio;
  }

  getCurrentTrackId(): string | null {
    return this.currentTrackId;
  }

  async loadTrack(trackId: string, streamUrl: string, seekSeconds = 0): Promise<void> {
    await this.ensureGraphReady();
    if (this.currentTrackId !== trackId || this.audio.src !== new URL(streamUrl, window.location.origin).href) {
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
    this.syncAnalogFxNodes();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(muted ? 0 : this.targetVolume, this.ctx.currentTime, 0.015);
    }
    this.syncAnalogFxNodes();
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

  private applyEffectivePlaybackRate(): void {
    const safeRate = Math.max(0.5, Math.min(2.0, this.nominalRate * this.nudgeRateFactor));
    const el = this.audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    const isNominal = Math.abs(safeRate - 1) < 0.0005;
    if ('preservesPitch' in el) el.preservesPitch = isNominal;
    if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = isNominal;
    this.audio.playbackRate = safeRate;
  }

  /**
   * Analog turntable speed/pitch coupling: disables digital time-stretching
   * so ±8% pitch and 33⅓/45 speed changes shift pitch & tempo together like vinyl.
   */
  setPlaybackRate(rate: number): void {
    this.nominalRate = Math.max(0.5, Math.min(2.0, rate));
    this.applyEffectivePlaybackRate();
  }

  /** Temporary platter-rim finger brake/nudge multiplier (1.0 = untouched, <1.0 = finger drag) */
  setPlatterNudge(factor: number): void {
    this.nudgeRateFactor = Math.max(0.65, Math.min(1.18, factor));
    this.applyEffectivePlaybackRate();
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
