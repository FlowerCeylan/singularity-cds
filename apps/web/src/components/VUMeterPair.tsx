import { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { dbfsToNormalizedVU, stepCriticallyDampedVU } from '../utils/turntableMath';

interface VUMeterPairProps {
  powerOn: boolean;
}

/**
 * Stereo Analog VU Meters driven directly via requestAnimationFrame & SVG DOM refs
 * (zero React re-renders per frame) using IEC 60268-17 critically-damped ballistics.
 */
export function VUMeterPair({ powerOn }: VUMeterPairProps) {
  const needleLRef = useRef<SVGLineElement | null>(null);
  const needleRRef = useRef<SVGLineElement | null>(null);
  const peakLRef = useRef<HTMLButtonElement | null>(null);
  const peakRRef = useRef<HTMLButtonElement | null>(null);

  const physicsRef = useRef({
    xL: 0,
    vL: 0,
    xR: 0,
    vR: 0,
    peakL: false,
    peakR: false,
  });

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

      if (needleLRef.current) {
        needleLRef.current.style.transform = `rotate(${angleL.toFixed(2)}deg)`;
      }
      if (needleRRef.current) {
        needleRRef.current.style.transform = `rotate(${angleR.toFixed(2)}deg)`;
      }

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
    <div className="vu-bank" data-powered={powerOn ? 'true' : 'false'} aria-label="Stereo analog VU meters">
      {(['L', 'R'] as const).map((channel) => {
        const needleRef = channel === 'L' ? needleLRef : needleRRef;
        const peakRef = channel === 'L' ? peakLRef : peakRRef;

        return (
          <div key={channel} className="vu-housing">
            <div className="vu-glass">
              <svg viewBox="0 0 160 88" className="vu-svg" aria-hidden="true">
                {/* Scale arc */}
                <path
                  d="M 22 72 A 64 64 0 0 1 114 26"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  opacity="0.72"
                />
                {/* Red +0 to +3 VU overload zone */}
                <path
                  d="M 114 26 A 64 64 0 0 1 138 72"
                  fill="none"
                  stroke="#c8372d"
                  strokeWidth="2.4"
                />
                {/* Ticks */}
                <g className="vu-ticks" fontSize="7" fontFamily="var(--font-mono)" fill="currentColor">
                  <text x="16" y="64">-20</text>
                  <text x="33" y="42">-10</text>
                  <text x="61" y="27">-5</text>
                  <text x="87" y="23">-2</text>
                  <text x="108" y="24" fill="#c8372d" fontWeight="600">0</text>
                  <text x="131" y="46" fill="#c8372d" fontWeight="600">+3</text>
                </g>
                <text
                  x="80"
                  y="54"
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="700"
                  letterSpacing="0.18em"
                  fill="currentColor"
                  opacity="0.72"
                >
                  VU
                </text>
                <text
                  x="80"
                  y="65"
                  textAnchor="middle"
                  fontSize="6.5"
                  letterSpacing="0.12em"
                  fill="currentColor"
                  opacity="0.52"
                >
                  CH {channel}
                </text>

                {/* Animated needle */}
                <line
                  ref={needleRef}
                  x1="80"
                  y1="92"
                  x2="80"
                  y2="16"
                  stroke="#1c1917"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  style={{
                    transformOrigin: '80px 92px',
                    transform: 'rotate(-42deg)',
                  }}
                />
                <circle cx="80" cy="86" r="8" fill="#23201e" />
                <circle cx="80" cy="86" r="3" fill="#57534e" />
              </svg>
            </div>
            <button
              ref={peakRef}
              type="button"
              className="vu-peak-led"
              data-peaked="false"
              onClick={() => resetPeak(channel)}
              title={`Channel ${channel} Peak LED (click to reset)`}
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
