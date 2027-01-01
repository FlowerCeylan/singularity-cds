# Curated GitHub Third-Party Plugins & Open-Source References

Every repository below is verified on GitHub and selected specifically to elevate realism, tactile feel, audiophile fidelity, and cross-platform maintainability.

## 1. Photorealistic 3D Turntable & Shaders

| Project / Package | GitHub Repository | Role in This App | Why It Elevates Realism |
| :--- | :--- | :--- | :--- |
| **React Three Fiber** (`@react-three/fiber`) | https://github.com/pmndrs/react-three-fiber | React renderer for Three.js | Enables declarative 3D turntable assembly with 60/120fps `useFrame` physics loops and zero React state overhead. |
| **Drei** (`@react-three/drei`) | https://github.com/pmndrs/drei | Three.js helpers (`Environment`, `ContactShadows`, `useGLTF`, `MeshTransmissionMaterial`) | Gives studio HDRI reflections on brushed aluminum, soft plinth contact shadows, realistic acrylic dust cover refraction, and clean `.glb` model loading (works seamlessly with Blender exports). |
| **rauchg/vinyl** *(Architecture Reference)* | https://github.com/rauchg/vinyl | Groove-up physical vinyl simulation reference | The gold-standard open-source WebGL2 + Web Audio reference for spiral groove geometry, revolution-locked dust/scratch ticks, stylus tracking physics, and inner-groove acoustics. |
| **last-train-records** *(Visual Reference)* | https://github.com/hxmzaehsan/last-train-records | Late-1970s Japanese turntable in R3F + Drei | Helpful open-source visual reference for Japanese direct-drive turntable proportions and lighting in React Three Fiber. |

## 2. Tactile Hardware Controls, Gestures & Drag-and-Drop

| Project / Package | GitHub Repository | Role in This App | Why It Elevates Realism |
| :--- | :--- | :--- | :--- |
| **react-knob-headless** | https://github.com/satelllte/react-knob-headless | Headless audio rotary knob primitive | Built specifically for audio apps on top of `@use-gesture`; gives weighted vertical-drag + scroll-wheel ergonomics for volume, pitch, anti-skate, and warmth knobs with full ARIA support. |
| **@use-gesture/react** | https://github.com/pmndrs/use-gesture | Unified mouse/trackpad/touch gesture engine | Powers smooth manual tonearm lifting, needle-drop polar scrubbing, sleeve sliding, and platter nudging across MacBook trackpad and Windows mouse. |
| **@dnd-kit/core** | https://github.com/clauderic/dnd-kit | Accessible drag-and-drop | Handles precise "pick record off shelf → hover platter spindle → drop onto mat" interactions cleanly. |

## 3. Analog Metering, Foley Audio & Visualizers

| Project / Package | GitHub Repository | Role in This App | Why It Elevates Realism |
| :--- | :--- | :--- | :--- |
| **TinyVU** *(DSP & Ballistics Reference)* | https://github.com/Jun-Murakami/TinyVU | IEC 60268-17 analog VU meter reference (MIT dial & ballistics from `vu-meter-react`) | Provides the exact 2nd-order critically-damped analytical needle physics ($T_{99} \approx 350\text{ms}$, zero overshoot) and direct-DOM rAF rendering pattern for authentic hi-fi VU needles. |
| **Howler.js** (`howler`) | https://github.com/goldfire/howler.js | Dedicated mechanical Foley SFX engine | Ultra-low-latency audio sprite playback for physical clicks, switches, cueing lever thuds, stylus touchdown, and paper sleeve rustles, cleanly isolated from the main lossless music bus. |
| **audioMotion-analyzer** | https://github.com/hvianna/audioMotion-analyzer | Optional hi-res spectrum analyzer | If you want a toggleable vintage fluorescent/LED spectrum bar alongside the analog VU meters, this is the cleanest high-precision Web Audio analyzer available. |

## 4. Local Library, Vinyl Pressing Enrichment & Dynamic Lighting

| Project / Package | GitHub Repository | Role in This App | Why It Elevates Realism |
| :--- | :--- | :--- | :--- |
| **music-metadata** | https://github.com/Borewit/music-metadata | Lossless audio header & tag parser | Extracts true sample rate, bit depth, bitrate, codec (including ALAC detection), and embedded album art from FLAC/WAV/M4A/MP3. |
| **musicbrainz-api** | https://github.com/Borewit/musicbrainz-api | Vinyl pressing metadata enrichment | Built by the same author as `music-metadata`; fetches authentic record labels, catalog numbers, release years, and physical Side A/B layouts for your local albums. |
| **fast-average-color-node** / **fast-average-color** | https://github.com/fast-average-color/fast-average-color-node | Album art dominant color extraction | Drives subtle desk/plinth ambient lighting and optional custom-tinted center labels or colored translucent vinyl pressings. |
| **chokidar** | https://github.com/paulmillr/chokidar | Cross-platform filesystem watcher | Incrementally detects new FLAC/WAV exports dropped into your music folders on Windows and macOS without full rescans. |

## 5. Cloud Source & Future Bit-Perfect Native Playback

| Project / Package | GitHub Repository | Role in This App | Why It Elevates Realism |
| :--- | :--- | :--- | :--- |
| **@mf-creations/neteasecloudmusicapi** | https://github.com/MFC-Creations/NeteaseCloudMusicApi | Active NetEase Cloud Music Node.js adapter | Verified active successor after `NeteaseCloudMusicApiEnhanced/api-enhanced` was archived on Dec 18, 2026; isolated strictly inside `NeteaseAdapter`. |
| **awesome-mpv / mpv JSON IPC** *(Phase 5 Pro)* | https://github.com/stax76/awesome-mpv | Headless native Hi-Res playback engine | Enables true WASAPI Exclusive (Windows) / CoreAudio Hog Mode (macOS) Bit-Perfect 96kHz/192kHz output later without touching the frontend UI. |
