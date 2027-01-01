# Realism, Industrial Design & Physics Specification

To make the application feel like a real high-end hi-fi turntable sitting on your desk, every sensory channel—**sight, weight/inertia, tactile control, and mechanical sound**—must work in harmony.

## 1. Visual & Industrial Design Details (The "Real Hardware" Checklist)
1. **The Plinth (Chassis)**:
   - Support two curated hardware finishes: **Brushed Anodized Silver Aluminum** (Technics SL-1200G / Braun Atelier aesthetic) and **Satin American Walnut + Matte Black** (Thorens / Linn Sondek aesthetic).
   - Subtle ambient glow on the desk surface tinted by the active album's dominant color (`fast-average-color`).
2. **The Machined Platter & Strobe Illuminator**:
   - Heavy die-cast aluminum platter with beveled rim and **4 rows of machined strobe dots**.
   - A warm orange-red LED strobe lamp illuminates the dots on the left rim. At `0.0%` pitch, the main dot ring is visually locked (phase-synchronized to 50/60Hz strobe math); nudging the pitch fader causes the dots to visibly drift forward or backward.
3. **Anisotropic Vinyl Micro-Grooves**:
   - Classic 180g jet-black vinyl (plus optional user-selectable translucent colored pressings in album "Pressing" settings).
   - `MeshPhysicalMaterial` with radial anisotropy map + fine concentric normal map creates the signature dual-wedge **bow-tie specular reflection** as light sweeps across the grooves.
   - Real track-band visualization: each song occupies an exact radial band proportional to its duration, separated by slightly brighter/smoother lead-gap rings so you can visually spot track breaks and drop the needle directly onto Track 3.
4. **Weighted S-Shaped Tonearm & Cueing Assembly**:
   - Gimbal bearing housing, knurled counterweight, anti-skate dial, hydraulic cueing lever, S-curved chrome tube, angled headshell with finger lift, and a subtle warm-white **stylus target light** that illuminates the groove where the needle meets wax.
5. **Hinged Translucent Acrylic Dust Cover**:
   - Physically hinged lid (`transmission` + subtle edge specular) that opens smoothly when swapping records and can be closed during playback for a dust-free studio look.
6. **Physical Sleeve Ritual**:
   - Clicking an album on the wooden/aluminum record shelf pulls the jacket forward; inspecting it lets you slide the vinyl out of its paper inner sleeve before dropping it onto the center spindle. Flipping from Side A to Side B performs a crisp 3D disc flip animation revealing the Side B center label.

## 2. Mechanical Foley Sound Map (`howler.js` SFX Bus)
Real hi-fi gear has unmistakable mechanical acoustics. Preload clean, subtle, studio-recorded Foley clips (kept at tastefully low levels, toggleable in settings):

| Interaction Event | Mechanical Sound | Acoustic Behavior |
| :--- | :--- | :--- |
| Power Switch ON/OFF | Crisp metallic toggle clunk | Instant playback on press |
| 33⅓ / 45 RPM Selector | Tactile micro-switch click | Instant playback |
| Dust Cover Open / Close | Soft acrylic hinge dampened thud | Triggered at end of hinge travel |
| Record Sleeve Slide | Dry kraft/paper inner-sleeve rustle | Synced to sleeve-pull gesture |
| Record Placed on Platter | Soft felt-mat / rubber-mat thump | Triggered on platter drop |
| Cueing Lever Down | Subtle hydraulic arm release | Plays just before stylus touches wax |
| Stylus Touchdown | Authentic warm low-end *thump-tick* | Plays right before music fades in |
| Lead-In / Run-Out Groove | Gentle organic wax surface whisper | Seamless loop in run-out groove (`shhh-pop` once per revolution at 1.8s) until tonearm lifts |

## 3. Physics & Mathematical Models

### A. Platter Angular Velocity & Inertia
Let $\omega_{\text{target}} = \frac{2\pi \cdot \text{RPM}}{60} \cdot (1 + \frac{\text{pitch}}{100})$.
- When motor engages (`powerOn && spinning`):
  $$\omega(t + \Delta t) = \omega(t) + (\omega_{\text{target}} - \omega(t)) \cdot (1 - e^{-\Delta t / \tau_{\text{start}}}), \quad \tau_{\text{start}} \approx 0.14\text{s}$$
- When motor disengages or brake applies:
  $$\omega(t + \Delta t) = \omega(t) \cdot e^{-\Delta t / \tau_{\text{stop}}}, \quad \tau_{\text{stop}} \approx 0.22\text{s}$$
- Audio pitch coupling (optional / when pitch fader ≠ 0%): sync `audio.playbackRate = (rpm / baseRpm) * (1 + pitch / 100)` with `audio.preservesPitch = false` so pitch and tempo behave exactly like analog vinyl!

### B. Tonearm Angle ↔ Side Timeline Mapping
Let the active side have tracks $t_1, \dots, t_n$ with durations $d_1, \dots, d_n$, total duration $T = \sum d_i$, and visual lead-gap angle $\delta \approx 0.35^\circ$ between tracks.
- Total active sweep: $\Delta\theta = \theta_{\text{inner}} - \theta_{\text{outer}}$ (e.g., $44^\circ - 22^\circ = 22^\circ$).
- Playable audio angle budget: $\Delta\theta_{\text{audio}} = \Delta\theta - (n - 1)\delta$.
- Track $k$ occupies $[\theta_k^{\text{start}}, \theta_k^{\text{end}}]$ proportional to $d_k / T$.
- During playback, update tonearm yaw directly in `useFrame` (zero React state). During manual pointer drag on the headshell, compute $\theta = \text{clamp}(\text{atan2}(\Delta y, \Delta x), \theta_{\text{outer}}, \theta_{\text{inner}})$, show live track/time HUD, and resolve `(trackIndex, seekSeconds)` on pointer release.

### C. Authentic Analog VU Meter Ballistics (IEC 60268-17)
Instead of linear smoothing (which looks laggy or jittery), implement the closed-form 2nd-order critically-damped step response with $T_{99} = 0.35\text{s}$ and $\omega_0 = 6.638 / T_{99}$ (inspired by `Jun-Murakami/TinyVU`):
$$x(t + \Delta t) = u + \big((x_0 - u) + (v_0 + \omega_0(x_0 - u))\Delta t\big) e^{-\omega_0 \Delta t}$$
where $u$ is the current dBFS-to-VU target (calibrated so `-14 dBFS` or user-selected reference = `0 VU`), $x_0$ is the needle position, and $v_0$ is the needle velocity. Update needle SVG/Canvas transform directly in `requestAnimationFrame`.

### D. Pure Direct vs. Analog Groove Simulation Mode
- **Mode 1 — Pure Hi-Res Direct (Default)**: Audio flows straight through `MediaElementAudioSourceNode` → `GainNode` → `destination` with zero coloration; `AnalyserNode` taps in parallel for VU meters.
- **Mode 2 — Tactile Analog Warmth (Opt-In)**: Mixes in real sampled vinyl surface noise (`crackleGain`, -42 to -32 dB) + gentle analog preamp curve.
- **Reference Inspiration — Physical Groove Engine**: Study `rauchg/vinyl` for future optional physical modeling (seeded dust/scratch ticks synced to platter revolution angle, subtle inner-groove high-frequency roll-off).
