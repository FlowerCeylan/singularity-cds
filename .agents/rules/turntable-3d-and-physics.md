---
trigger: glob
globs:
  - "apps/web/**"
description: Photorealistic 3D turntable rendering, anisotropic vinyl shaders, tactile physics, tonearm scrubbing, and IEC 60268-17 analog VU meter rules.
---

# Frontend Rules: 3D Turntable, Physics & Tactile Realism

## 1. Visual & 3D Rendering Stack
- Use **Three.js + `@react-three/fiber` + `@react-three/drei`** for the hero turntable assembly so lighting, reflections, depth, and materials behave like real hardware.
- **Vinyl Record Surface**:
  - Use `MeshPhysicalMaterial` with `anisotropy`, `anisotropyRotation`, `clearcoat`, and procedural/normal-mapped concentric micro-grooves so overhead light produces the signature **bow-tie specular reflection** across spinning black (or colored translucent) vinyl.
  - Render distinct radial bands matching the actual track durations on the active Side (Lead-in groove, track bands separated by wider matte lead-gaps, and inner run-out groove spiral).
  - Map the album's cover artwork onto a slightly matte paper center label (with subtle spindle hole and catalog typography) that rotates locked to the record mesh.
- **Hardware Chassis & Custom Models**:
  - Plinth: Brushed anodized aluminum or walnut veneer PBR material.
  - Platter: Machined aluminum edge with **strobe dots** illuminated by a warm red/amber pitch strobe lamp (dots appear visually stationary at locked 33⅓ or 45 RPM and drift subtly when pitch fader deviates from 0%).
  - Dust Cover: Hinged translucent acrylic lid (`MeshPhysicalMaterial` with `transmission` / `ior: 1.49`) that smoothly opens/closes with spring damping.
  - Optional Blender Pipeline: Support loading custom `.glb` hardware meshes from `apps/web/public/models/` (plinth, S-shaped tonearm, cartridge headshell) via `useGLTF`, falling back cleanly to procedural Three.js geometry.

## 2. Motion & Gesture Division of Labor
- **`@dnd-kit/core`**: Exclusively for dragging an album from the record shelf onto the turntable platter drop zone.
- **`framer-motion`**: Exclusively for discrete UI/state transitions (gatefold jacket inspection, sliding vinyl out of inner paper sleeve, dust cover hinge toggle, drawer/shelf overlays).
- **Continuous Platter Inertia**:
  - Never use Framer Motion declarative `animate={{ rotate: 360 }}` for platter spinning.
  - Drive platter angular velocity $\omega(t)$ continuously in `useFrame` (3D) or via WAAPI `animation.playbackRate` ramping (2D fallback):
    - Standard speeds: `33⅓ RPM` ($\approx 3.4907\text{ rad/s}$) and `45 RPM` ($\approx 4.7124\text{ rad/s}$), scaled by pitch fader ($1 \pm 0.08$).
    - Startup torque ramp: ~450ms ease-out.
    - Stop/brake coast-down: ~600ms natural inertial deceleration (never snap to 0°).
- **Tactile Controls (`react-knob-headless` + `@use-gesture/react`)**:
  - Use `react-knob-headless` for volume potentiometer, pitch control, preamp warmth / crackle mix, and anti-skate dials with smooth vertical-drag and scroll-wheel ergonomics.
  - Use `@use-gesture/react` for manual tonearm lifting/cueing and direct needle-drop scrubbing across the record radius.

## 3. Tonearm ↔ Timeline Synchronization
- Define active groove angular bounds $[\theta_{\text{outer}}, \theta_{\text{inner}}]$ (e.g., `22°` to `44°` from rest `0°`).
- **Playback → Tonearm**: Compute cumulative side progress $p \in [0, 1]$ inside `useFrame` / `requestAnimationFrame` and write rotation directly to the tonearm mesh/ref—never trigger React re-renders per frame.
- **Manual Needle Drop → Seek**:
  - On pointer down over headshell/cueing lever: lift tonearm along Z/Y axis, fade `musicGain` to `0` over `80ms`.
  - On drag: compute polar angle from tonearm pivot, clamp to $[\theta_{\text{outer}}, \theta_{\text{inner}}]$, display live track title + timestamp tooltip.
  - On release: lower tonearm with hydraulic cueing damping, resolve `(trackIndex, targetSeconds)`, seek audio, trigger subtle stylus-drop Foley sample, and fade `musicGain` back in over `120ms`.

## 4. Analog VU Meter Ballistics (IEC 60268-17)
- Implement authentic stereo L/R analog VU needles using a **2nd-order critically-damped analytical step response** ($T_{99} \approx 350\text{ms}$, $\omega = 6.638 / T_{99}$) driven by RMS readings from `AnalyserNode` (referencing `Jun-Murakami/TinyVU`).
- Update needle transforms directly via DOM/Canvas refs inside `requestAnimationFrame`—zero `setState`.
- Include warm backlit dial illumination and click-to-reset red peak LEDs.
