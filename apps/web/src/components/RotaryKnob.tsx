import { useRef } from 'react';

interface RotaryKnobProps {
  label: string;
  value: number; // normalized [min..max]
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: number;
  disabled?: boolean;
  displayValue: string;
  onChange: (value: number) => void;
}

/**
 * Skeuomorphic machined knurled-aluminum hi-fi rotary potentiometer.
 * Supports weighted vertical pointer drag, mouse wheel / trackpad scroll,
 * double-click reset, and keyboard arrow control with ARIA slider semantics.
 */
export function RotaryKnob({
  label,
  value,
  min = 0,
  max = 1,
  step = 0.02,
  defaultValue = 0.5,
  disabled = false,
  displayValue,
  onChange,
}: RotaryKnobProps) {
  const dragRef = useRef<{ active: boolean; startY: number; startVal: number }>({
    active: false,
    startY: 0,
    startVal: value,
  });

  const clamp = (v: number) => {
    const clamped = Math.max(min, Math.min(max, v));
    return Math.round(clamped / step) * step;
  };

  const norm = max > min ? (value - min) / (max - min) : 0;
  // Classic hi-fi potentiometer sweep: -135deg (7 o'clock) to +135deg (5 o'clock)
  const rotationDeg = -135 + norm * 270;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { active: true, startY: e.clientY, startVal: value };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || disabled) return;
    const dy = dragRef.current.startY - e.clientY;
    const sensitivity = (max - min) / 140;
    onChange(clamp(dragRef.current.startVal + dy * sensitivity));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? step * 2 : -step * 2;
    onChange(clamp(value + delta));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(clamp(value + step * 2));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(clamp(value - step * 2));
    }
  };

  return (
    <div className={`rotary-knob-unit ${disabled ? 'is-disabled' : ''}`}>
      <span className="knob-title">{label}</span>
      <div
        className="knob-bezel"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(2))}
        aria-valuetext={displayValue}
        title="上下拖动或滚轮调节，双击复位"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        onDoubleClick={() => !disabled && onChange(clamp(defaultValue))}
      >
        {/* Outer brushed metal scale ring */}
        <div className="knob-scale-dots" aria-hidden="true" />
        {/* Machined knurled aluminum cap */}
        <div
          className="knob-cap"
          style={{ transform: `rotate(${rotationDeg.toFixed(1)}deg)` }}
        >
          <span className="knob-indicator-notch" />
        </div>
      </div>
      <span className="knob-readout">{displayValue}</span>
    </div>
  );
}
