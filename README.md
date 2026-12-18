# SuperAble

**SuperAble** is an open-source, framework-agnostic accessibility SDK for Three.js / WebGL games (MIT license), built so both human developers and AI coding agents can add deep game accessibility in minutes.

- **100% Client-Side & Zero Cost:** Pure TypeScript running entirely in the browser — no servers, no cloud APIs, no tracking.
- **Framework-Agnostic:** Works with plain Three.js, Vite, React Three Fiber, Vue, Svelte, or custom engines (`three` is a `peerDependency`).
- **Zero Side Effects:** Isolated Shadow DOM overlay, composable post-processing passes (`a11y.render()` or `a11y.visual.getPasses()`), and strictly lazy-loaded optional webcam tracking (0 bytes when off).

---

## Repository Structure

```text
SuperAble/
├── sdk/          # The standalone npm package ("superable") — ALL accessibility logic lives here
├── demo/         # Minimal "hostile" Vite + Three.js test game importing "superable" externally
├── docs/SPEC.md  # Reactive A11yConfig schema & full SDK API specification
├── ROADMAP.md    # Milestone-by-milestone implementation checklist
└── AGENTS.md     # Architecture rules & contributor workflow
```

---

## Quickstart (Current `v0.1.0-alpha` Skeleton)

```ts
import * as THREE from "three";
import { SuperAble } from "superable";

const renderer = new THREE.WebGLRenderer({ antialias: true });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 150);

const a11y = new SuperAble({ renderer, scene, camera });
console.log(a11y.version); // "0.1.0-alpha"
```

See [`docs/SPEC.md`](./docs/SPEC.md) for the complete target API (`input`, `visual`, `pace`, `audio`, `render()`, `dispose()`) being built across Milestones 1–5.

---

## Local Development

```bash
npm install
npm run build      # Builds sdk/ (tsup ESM + .d.ts) then demo/ (Vite)
npm run typecheck  # Typechecks both sdk/ and demo/
npm run dev        # Launches the hostile 3D test demo in Vite
```

---

## Hardware Compatibility Matrix

SuperAble relies on open W3C Web standards (`Web Gamepad API`, Pointer/Mouse events, Keyboard events, WebRTC camera) so assistive hardware works natively in modern desktop browsers (Chrome, Edge, Firefox) without proprietary drivers inside the SDK.

We are transparent about what is designed around standard Web APIs versus what has been verified on physical hardware — **hardware testers and community reports are warmly welcome!**

| Assistive Device | Browser Integration Path | Status |
| --- | --- | --- |
| **Xbox Adaptive Controller + Logitech Adaptive Gaming Kit** | Standard `Web Gamepad API` (custom deadzone, sensitivity, remapping, One-Switch) | Architecturally compatible (Web API) — *Physically tested: testers welcome* |
| **Tobii Dynavox PCEye / TD Control** | OS pointer emulation + Eye-Gaze Mode (no Pointer Lock, edge camera look, Dwell-to-Click 300–800ms) | Architecturally compatible (Web API) — *Physically tested: testers welcome* |
| **QuadStick FPS** | Standard `Web Gamepad API` / HID joystick & buttons (deadzone, sensitivity, remapping) | Architecturally compatible (Web API) — *Physically tested: testers welcome* |
| **8BitDo Lite SE** | Standard `Web Gamepad API` (low-force buttons, deadzone & sensitivity curves) | Architecturally compatible (Web API) — *Physically tested: testers welcome* |
| **PlayStation Access Controller** | Standard `Web Gamepad API` (remappable buttons, deadzone, One-Switch) | Architecturally compatible (Web API) — *Physically tested: testers welcome* |
| **GlassOuse (Head-Mouse & Bite/Puff Switches)** | OS pointer + click / single-switch input (Eye-Gaze Mode, Dwell-to-Click, One-Switch) | Architecturally compatible (Web API) — *Physically tested: testers welcome* |
| **Standard Webcam (Head-Tracking)** | WebRTC `getUserMedia` + lazy-loaded `@mediapipe/tasks-vision` Face Landmarker (Milestone 3C) | Architecturally compatible (Web API) — *Physically tested: testers welcome* |

---

## License

MIT — see [LICENSE](./LICENSE).
