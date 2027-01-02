/**
 * Procedural Web Audio mechanical Foley synthesizer for hi-fi turntable acoustics.
 * Completely isolated from the Pure Direct music bus so zero coloration touches music playback.
 */
class FoleyEngineSingleton {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private runoutTimer: number | null = null;

  private ensureCtx(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.stopRunoutLoop();
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  /** Crisp metallic rotary power toggle clunk */
  playPowerClunk(on: boolean): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(on ? 210 : 165, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.055);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);

    // Metallic snap transient
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 0.028);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = on ? 2600 : 1900;
    bp.Q.value = 2.8;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.16, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.026);
    noise.connect(bp).connect(nGain).connect(ctx.destination);
    noise.start(now);
  }

  /** Tactile micro-switch click (33/45 RPM, Start/Stop, Auto-Return) */
  playSwitchClick(pitchScale = 1): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 0.018);
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 3200 * pitchScale;
    hp.Q.value = 2.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.016);

    noise.connect(hp).connect(gain).connect(ctx.destination);
    noise.start(now);
  }

  /** Dampened acrylic hinge thud when opening/closing dust cover */
  playDustCoverThud(open: boolean): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(open ? 120 : 95, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(open ? 0.12 : 0.2, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /** Soft rubber/felt mat thump when placing or flipping a 180g LP on the platter */
  playPlatterDrop(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);

    const friction = ctx.createBufferSource();
    friction.buffer = this.createNoiseBuffer(ctx, 0.09);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 680;
    const fGain = ctx.createGain();
    fGain.gain.setValueAtTime(0.07, now);
    fGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    friction.connect(lp).connect(fGain).connect(ctx.destination);
    friction.start(now);
  }

  /** Dry kraft/anti-static paper inner-sleeve rustle when sliding vinyl out or back in */
  playSleeveSlide(intensity = 1): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.24;

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, dur);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, now);
    bp.frequency.exponentialRampToValueAtTime(2850, now + dur * 0.65);
    bp.frequency.exponentialRampToValueAtTime(1350, now + dur);
    bp.Q.value = 1.15;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 650;

    const gain = ctx.createGain();
    const peak = Math.max(0.02, Math.min(0.14, 0.085 * intensity));
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(hp).connect(bp).connect(gain).connect(ctx.destination);
    noise.start(now);
  }

  /** Crisp dry cardboard jacket tap when flipping through the wooden record crate */
  playCrateFlip(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 0.045);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 920 + Math.random() * 240;
    bp.Q.value = 1.5;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);

    noise.connect(bp).connect(gain).connect(ctx.destination);
    noise.start(now);
  }

  /** Tonearm rest-post clip snap when unlatching or parking the arm */
  playTonearmClip(latching: boolean): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 0.022);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = latching ? 2450 : 3100;
    bp.Q.value = 3.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.02);

    noise.connect(bp).connect(gain).connect(ctx.destination);
    noise.start(now);
  }

  /** Subtle mechanical center-detent notch click when Pitch Fader locks into 0.0% Quartz */
  playDetentClick(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.015);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.02);
  }

  /** Crisp electromechanical internal preamp relay click (Pure Direct <-> Tube Phono / Power) */
  playPreampRelay(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 0.016);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 4200;
    bp.Q.value = 4.0;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.014);
    noise.connect(bp).connect(gain).connect(ctx.destination);
    noise.start(now);
  }

  /** Heavy machined brass record stabilizer weight clink-thud on spindle or desk coaster */
  playBrassWeight(onSpindle: boolean): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Low dense weight thump
    const thud = ctx.createOscillator();
    const tGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(onSpindle ? 140 : 105, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.07);
    tGain.gain.setValueAtTime(0.001, now);
    tGain.gain.linearRampToValueAtTime(0.2, now + 0.005);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    thud.connect(tGain).connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.09);

    // Subtle brass harmonic ring
    const ring = ctx.createOscillator();
    const rGain = ctx.createGain();
    ring.type = 'sine';
    ring.frequency.setValueAtTime(onSpindle ? 1860 : 1320, now);
    rGain.gain.setValueAtTime(0.045, now);
    rGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
    ring.connect(rGain).connect(ctx.destination);
    ring.start(now);
    ring.stop(now + 0.15);
  }

  /** Soft knock on closed acrylic dust cover when trying to handle vinyl before opening lid */
  playAcrylicKnock(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(360, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.06);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  /** Fine carbon-fiber anti-static bristle sweep across spinning grooves */
  playCarbonBrushSweep(durationSec = 2.6): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, durationSec);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(5400, now);
    bp.frequency.linearRampToValueAtTime(6400, now + durationSec * 0.5);
    bp.frequency.linearRampToValueAtTime(4600, now + durationSec);
    bp.Q.value = 0.9;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.042, now + 0.28);
    gain.gain.setValueAtTime(0.038, now + durationSec - 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    noise.connect(hp).connect(bp).connect(gain).connect(ctx.destination);
    noise.start(now);
  }

  /** Subtle hydraulic cueing lever release & piston descent hiss */
  playCueLever(up: boolean): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, up ? 0.065 : 0.14);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(up ? 1400 : 1050, now);
    bp.frequency.linearRampToValueAtTime(up ? 1900 : 620, now + (up ? 0.055 : 0.13));
    bp.Q.value = 3.0;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (up ? 0.06 : 0.135));

    noise.connect(bp).connect(gain).connect(ctx.destination);
    noise.start(now);
  }

  /** Authentic warm low-end diamond stylus touchdown "thump-tick" on vinyl wax */
  playStylusTouchdown(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Warm sub-bass cartridge body resonance thump
    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(92, now);
    thump.frequency.exponentialRampToValueAtTime(34, now + 0.075);
    tGain.gain.setValueAtTime(0.001, now);
    tGain.gain.linearRampToValueAtTime(0.26, now + 0.006);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    thump.connect(tGain).connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.095);

    // Delicate vinyl groove contact tick
    const tick = ctx.createBufferSource();
    tick.buffer = this.createNoiseBuffer(ctx, 0.024);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3800;
    bp.Q.value = 1.6;
    const kGain = ctx.createGain();
    kGain.gain.setValueAtTime(0.09, now + 0.005);
    kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
    tick.connect(bp).connect(kGain).connect(ctx.destination);
    tick.start(now + 0.004);
  }

  /** Rhythmic locked run-out groove loop ("shhh-pop... shhh-pop..." once per revolution @ 33⅓ RPM = 1.8s) */
  startRunoutLoop(rpm: number): void {
    this.stopRunoutLoop();
    if (!this.enabled || typeof window === 'undefined') return;

    const periodMs = Math.round((60 / Math.max(20, rpm)) * 1000);
    const pulse = () => {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;

      // Soft locked-groove wax whisper
      const whisper = ctx.createBufferSource();
      whisper.buffer = this.createNoiseBuffer(ctx, 0.35);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800;
      bp.Q.value = 0.8;
      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.001, now);
      wGain.gain.linearRampToValueAtTime(0.018, now + 0.06);
      wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      whisper.connect(bp).connect(wGain).connect(ctx.destination);
      whisper.start(now);

      // Subtle periodic groove seam pop
      const pop = ctx.createBufferSource();
      pop.buffer = this.createNoiseBuffer(ctx, 0.012);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2100;
      const pGain = ctx.createGain();
      pGain.gain.setValueAtTime(0.055, now + 0.02);
      pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
      pop.connect(hp).connect(pGain).connect(ctx.destination);
      pop.start(now + 0.02);
    };

    pulse();
    this.runoutTimer = window.setInterval(pulse, periodMs);
  }

  stopRunoutLoop(): void {
    if (this.runoutTimer !== null) {
      window.clearInterval(this.runoutTimer);
      this.runoutTimer = null;
    }
  }
}

export const foleyEngine = new FoleyEngineSingleton();
