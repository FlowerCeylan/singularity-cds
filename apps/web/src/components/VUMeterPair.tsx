import { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { dbfsToNormalizedVU, stepCriticallyDampedVU } from '../utils/turntableMath';

interface VUMeterPairProps {
  powerOn: boolean;
}

/**
 * Stereo Analog VU Meters driven directly via requestAnimationFrame & SVG DOM refs
 * (zero React re-renders per frame) using IEC 60268-17 critically-damped ballistics,
 * live needle cast shadows on the cream paper dial, and authentic power-on kick.
 */
export function VUMeterPair({ powerOn }: VUMeterPairProps) {
  const needleLRef = useRef<SVGLineElement | null>(null);
  const needleRRef = useRef<SVGLineElement | null>(null);
  const shadowLRef = useRef<SVGLineElement | null>(null);
  const shadowRRef = useRef<SVGLineElement | null>(null);
  const peakLRef = useRef<HTMLButtonElement | null>(null);
  const peakRRef = useRef<HTMLButtonElement | null>(null);

  const physicsRef = useRef({
    xL: 0,
    vL: 0,
    xR: 0,
    vR: 0,
    peakL: false,
    peakR: false,
    wasPowered: powerOn,
  });

  // Authentic analog preamp power-on needle kick when switching POWER from OFF -> ON
  useEffect(() => {
    const state = physicsRef.current;
    if (powerOn && !state.wasPowered) {
      state.vL = 2.4;
      state.vR = 2.15;
    }
    state.wasPowered = powerOn;
  }, [powerOn]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      const state = physicsRef.current;
      const reading = powerOn
        ? audioEngine.getStereoRmsDb()
        : { leftDb: -60, rightDb: -60 };

      const targetL = powerOn ? dbfsToNormalizedVU(reading.leftDb) : 0;
      const targetR = powerOn ? dbfsToNormalizedVU(reading.rightDb) : 0;

      const nextL = stepCriticallyDampedVU(state.xL, state.vL, targetL, dt);
      const nextR = stepCriticallyDampedVU(state.xR, state.vR, targetR, dt);

      state.xL = nextL.x;
      state.vL = nextL.v;
      state.xR = nextR.x;
      state.vR = nextR.v;

      // Map [0, 1] deflection to [-42deg, +42deg]
      const angleL = -42 + state.xL * 84;
      const angleR = -42 + state.xR * 84;
      const rotL = `rotate(${angleL.toFixed(2)}deg)`;
      const rotR = `rotate(${angleR.toFixed(2)}deg)`;

      if (needleLRef.current) needleLRef.current.style.transform = rotL;
      if (shadowLRef.current) shadowLRef.current.style.transform = rotL;
      if (needleRRef.current) needleRRef.current.style.transform = rotR;
      if (shadowRRef.current) shadowRRef.current.style.transform = rotR;

      if (powerOn && reading.leftDb > -3 && !state.peakL) {
        state.peakL = true;
        peakLRef.current?.setAttribute('data-peaked', 'true');
      }
      if (powerOn && reading.rightDb > -3 && !state.peakR) {
        state.peakR = true;
        peakRRef.current?.setAttribute('data-peaked', 'true');
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [powerOn]);

  const resetPeak = (channel: 'L' | 'R') => {
    if (channel === 'L') {
      physicsRef.current.peakL = false;
      peakLRef.current?.setAttribute('data-peaked', 'false');
    } else {
      physicsRef.current.peakR = false;
      peakRRef.current?.setAttribute('data-peaked', 'false');
    }
  };

  return (
    <div
      className="vu-bank"
      data-powered={powerOn ? 'true' : 'false'}
      aria-label="Stereo analog VU meters"
    >
      {(['L', 'R'] as const).map((channel) => {
        const needleRef = channel === 'L' ? needleLRef : needleRRef;
        const shadowRef = channel === 'L' ? shadowLRef : shadowRRef;
        const peakRef = channel === 'L' ? peakLRef : peakRRef;

        return (
          <div key={channel} className="vu-housing">
            <div className="vu-glass">
              <div className="vu-glass-glare" aria-hidden="true" />
              <svg viewBox="0 0 160 90" className="vu-svg" aria-hidden="true">
                {/* Minor radial graduation ticks */}
                <g stroke="currentColor" strokeWidth="0.9" opacity="0.45">
                  {[-38, -30, -22, -14, -6, 2, 10, 18, 26, 34].map((deg) => (
                    <line
                      key={deg}
                      x1="80"
                      y1="22"
                      x2="80"
                      y2="27"
                      transform={`rotate(${deg} 80 92)`}
                    />
                  ))}
                </g>

                {/* Main scale arc */}
                <path
                  d="M 22 72 A 64 64 0 0 1 114 26"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  opacity="0.78"
                />
                {/* Red +0 to +3 VU overload zone */}
                <path
                  d="M 114 26 A 64 64 0 0 1 138 72"
                  fill="none"
                  stroke="#b92a22"
                  strokeWidth="2.8"
                />

                {/* Ticks */}
                <g className="vu-ticks" fontSize="6.8" fontFamily="var(--font-mono)" fill="currentColor">
                  <text x="16" y="64">-20</text>
                  <text x="33" y="42">-10</text>
                  <text x="61" y="27">-5</text>
                  <text x="87" y="23">-2</text>
                  <text x="108" y="24" fill="#b92a22" fontWeight="700">0</text>
                  <text x="131" y="46" fill="#b92a22" fontWeight="700">+3</text>
                </g>

                <text
                  x="80"
                  y="54"
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="700"
                  letterSpacing="0.2em"
                  fill="currentColor"
                  opacity="0.78"
                >
                  VU
                </text>
                <text
                  x="80"
                  y="65"
                  textAnchor="middle"
                  fontSize="6.2"
                  letterSpacing="0.14em"
                  fill="currentColor"
                  opacity="0.56"
                >
                  CH {channel} · IEC
                </text>

                {/* Soft cast needle shadow on cream paper dial */}
                <line
                  ref={shadowRef}
                  x1="82.2"
                  y1="94.5"
                  x2="82.2"
                  y2="18.5"
                  stroke="rgba(26, 18, 10, 0.28)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  style={{
                    transformOrigin: '82.2px 94.5px',
                    transform: 'rotate(-42deg)',
                  }}
                />

                {/* Primary black-enamel pointer needle */}
                <line
                  ref={needleRef}
                  x1="80"
                  y1="92"
                  x2="80"
                  y2="16"
                  stroke="#181411"
                  strokeWidth="1.55"
                  strokeLinecap="round"
                  style={{
                    transformOrigin: '80px 92px',
                    transform: 'rotate(-42deg)',
                  }}
                />
                {/* Machined pivot cap */}
                <circle cx="80" cy="87" r="9" fill="#1d1a17" />
                <circle cx="80" cy="87" r="4.5" fill="#44403c" />
                <circle cx="80" cy="87" r="1.8" fill="#8b8378" />
              </svg>
            </div>

            <button
              ref={peakRef}
              type="button"
              className="vu-peak-led"
              data-peaked="false"
              onClick={() => resetPeak(channel)}
              title={`Channel ${channel} Peak LED (点击复位)`}
              aria-label={`Reset channel ${channel} peak LED`}
            >
              PEAK
            </button>
          </div>
        );
      })}
    </div>
  );
}
