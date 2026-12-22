# SuperAble

**SuperAble** is an open-source, framework-agnostic accessibility SDK for Three.js / WebGL games (MIT license), built so both human developers and AI coding agents can add deep game accessibility in minutes.

- **100% Client-Side & Zero Cost:** Pure TypeScript running entirely in the browser — no servers, no cloud APIs, no tracking.
- **Framework-Agnostic:** Works with plain Three.js, Vite, React Three Fiber, Vue, Svelte, or custom engines (`three` is a `peerDependency`).
- **Zero Side Effects:** Headless (no UI of its own: your game draws menus, captions and radar in its own style), composable post-processing (`a11y.render()`, `a11y.visual.applyToCanvas()` or `a11y.visual.getPasses()`), and strictly lazy-loaded optional webcam tracking (0 bytes when off).

---

## Repository Structure

```text
SuperAble/
├── sdk/          # The standalone npm package ("superable") — ALL accessibility logic lives here
├── demo/         # Minimal "hostile" Vite + Three.js test game importing "superable" externally
├── docs/SPEC.md  # Reactive A11yConfig schema & full SDK API specification
├── docs/RELEASING.md  # How to publish the demo and the package
├── ROADMAP.md    # Milestone-by-milestone implementation checklist
└── AGENTS.md     # Architecture rules & contributor workflow
```

---

## Quickstart

```ts
import { SuperAble } from "superable";

const a11y = new SuperAble({ renderer, scene, camera });

// Game loop
const dt = a11y.pace.getDelta(rawDelta); // the player's game speed and pause
a11y.render(); // in place of renderer.render(scene, camera)
```

- [`sdk/skills/superable/SKILL.md`](./sdk/skills/superable/SKILL.md): how to add it to a game, step by step, for people and AI agents (it ships with the package).
- [`sdk/skills/superable/retrofit.md`](./sdk/skills/superable/retrofit.md): how to add it to a game that already exists.
- [`sdk/skills/superable/react-three-fiber.md`](./sdk/skills/superable/react-three-fiber.md): the same for a React Three Fiber game.
- [`docs/SPEC.md`](./docs/SPEC.md): the complete API, with exact rules, numbers and known limits.

Not on npm yet. To try it in your own game, build the package from this repository and install the file:

```bash
npm install && npm run build:sdk && npm pack --workspace=sdk
```

---

## Local Development

Requires Node.js 22 (see `.nvmrc`).

```bash
npm install
npm run dev        # Hostile demo at http://localhost:5173 — the SDK is rebuilt live on every change
npm run check      # Everything CI runs: format, lint, typecheck, unit + browser tests, build
```

Individual steps: `npm run format` / `format:check`, `npm run lint` / `lint:fix`, `npm run typecheck`, `npm test` (Vitest unit tests), `npm run test:e2e` (Playwright browser tests; run `npx playwright install chromium` once), `npm run build`.

---

## Hardware Compatibility Matrix

SuperAble relies on open W3C Web standards (`Web Gamepad API`, Pointer/Mouse events, Keyboard events, WebRTC camera) so assistive hardware works natively in modern desktop browsers (Chrome, Edge, Firefox) without proprietary drivers inside the SDK.

We are transparent about what is designed around standard Web APIs versus what has been verified on physical hardware — **hardware testers and community reports are warmly welcome!**

| Assistive Device                                            | Browser Integration Path                                                                                 | Status                                                                      |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Xbox Adaptive Controller + Logitech Adaptive Gaming Kit** | Standard `Web Gamepad API` (custom deadzone, sensitivity, remapping, One-Switch)                         | Architecturally compatible (Web API) — _Physically tested: testers welcome_ |
| **Tobii Dynavox PCEye / TD Control**                        | OS pointer emulation + Eye-Gaze Mode (no Pointer Lock, edge camera look, Dwell-to-Click 300–3000ms)      | Architecturally compatible (Web API) — _Physically tested: testers welcome_ |
| **QuadStick FPS**                                           | Standard `Web Gamepad API` / HID joystick & buttons (deadzone, sensitivity, remapping)                   | Architecturally compatible (Web API) — _Physically tested: testers welcome_ |
| **8BitDo Lite SE**                                          | Standard `Web Gamepad API` (low-force buttons, deadzone & sensitivity curves)                            | Architecturally compatible (Web API) — _Physically tested: testers welcome_ |
| **PlayStation Access Controller**                           | Standard `Web Gamepad API` (remappable buttons, deadzone, One-Switch)                                    | Architecturally compatible (Web API) — _Physically tested: testers welcome_ |
| **GlassOuse (Head-Mouse & Bite/Puff Switches)**             | OS pointer + click / single-switch input (Eye-Gaze Mode, Dwell-to-Click, One-Switch)                     | Architecturally compatible (Web API) — _Physically tested: testers welcome_ |
| **Standard Webcam (Head-Tracking)**                         | WebRTC `getUserMedia` + lazy-loaded `@mediapipe/tasks-vision` Face Landmarker (head movements as inputs) | Architecturally compatible (Web API) — _Physically tested: testers welcome_ |

---

## License

MIT — see [LICENSE](./LICENSE).
