# SuperAble Roadmap

Progress tracker for **SuperAble v0.1** — executed strictly one milestone at a time.

---

## Milestone 0 — Monorepo Skeleton & Hostile Test Demo

- [x] npm workspaces monorepo (`sdk/` built with `tsup` ESM + `.d.ts`, `demo/` with Vite + Three.js), MIT license, `three` as `peerDependency`.
- [x] Permanent project brain created (`AGENTS.md`, `docs/SPEC.md`, `ROADMAP.md`, `README.md`).
- [x] `sdk/` exports skeleton `SuperAble` class accepting `{ renderer, scene, camera, container? }`, exposing `version = "0.1.0-alpha"`, and logging `[SuperAble] SDK initialized` (only with `debug: true`).
- [x] `demo/` hostile 3D test scene (basic Three.js primitives only, no external assets): WASD movement, Hold-Shift sprint, Space jump, Pointer Lock on click, red enemy cube moving on green floor, white screen flash + camera shake every 5s, Web Audio beep panning left/right every 4s.
- [x] Typecheck and build pass cleanly for both `sdk/` and `demo/`.

---

## Milestone 1 — Core Store, Accessible Menu & Presets (`sdk/src/core`, `sdk/src/ui`)

- [x] Reactive `A11yConfig` store persisted automatically to `localStorage` (`superable_config_v1`).
- [x] Isolated Shadow DOM floating trigger button + settings panel navigable 100% by keyboard (`Tab`, `Enter`, `Esc`) and pointer/gaze. _Replaced in Milestone 1.5 Phase 4: the game builds its own settings screen from the API._
- [x] UI scaling (`100%`–`200%`), readable font option, configurable menu corner position. _Since Phase 4: text size and readable font are player preferences the game applies; the corner position went with the menu._
- [x] 4 quick presets: _One-Hand_, _Low Vision_, _Photosensitivity_, _No Audio_.
- _Targets:_ dyslexia, low vision, ADHD/cognitive load, screen-reader/keyboard-only users.

---

## Milestone 1.5 — Hardening & Developer Workflow

No new accessibility features: make what exists reliable and easy to integrate.

- [x] Bug fixes: no stuck/leaking keys while the menu is open, `Alt+A` menu shortcut, focus restore, overlay immune to host page CSS, presets restore replaced values, cheap frozen config snapshots, silent by default (`debug`), single active instance.
- [x] Phase 1 — Foundations: clean-clone `typecheck`/`dev` work without manual steps; SDK rebuilt live in `npm run dev`; Vitest unit tests + Playwright browser tests; ESLint (enforcing the golden rules) + Prettier; GitHub Actions CI running `npm run check`.
- [x] Phase 2 — API contract: public surface reduced to `SuperAble` + types (guarded by a test), `docs/SPEC.md` aligned with the real API, package metadata (author BinaryBears LLC, repository, keywords, `sideEffects: false`, LICENSE in the package, version read from `package.json`), package validated by `publint` + `arethetypeswrong` in `npm run check`.
  - README rewrite deferred until the project is publicly announced (also the npm package README).
- [x] Phase 3 — Demo & menu UI: redesigned SuperAble menu (compact settings panel, whole-row switches, native radio groups, big targets); demo turned into a developer playground: the game stays visible beside a panel listing each built-in problem with who it hurts, its fix, the live fix state, how to try it and the code the game added; live player-settings readout (display only, no accessibility logic), integration snippet, automatic events that can be turned off, `F`/`B` hotkeys.
- [x] Phase 4 — Headless SDK: SuperAble draws nothing and adds nothing to the page (no menu, button, shortcut, captions, radar or styles), so it fits any game's look and any place in it (onboarding, Options menu). New API for the game's own UI: `getPresets()` (name, description, `available`) and `audio.getCues()` (label, speaker, category, direction, timing, what the player wants shown). Removed: `openMenu`/`closeMenu`/`toggleMenu`/`isMenuOpen`, `menuShortcut`, `container`, `ui.menuPosition`, `audio.setCueStyle`. The SDK itself keeps unavailable presets off. The demo builds its own settings screen (Accessibility tab, `Alt+A`), captions and radar with the public API only.

---

## Milestone 2 — Pace & Audio Module (`sdk/src/pace-audio`)

- [x] `a11y.pace.getDelta(rawDelta)` slow-motion (`0.25x`–`1.0x`) and global pause (`isPaused()`, `togglePause()`).
- [x] Separate Web Audio volume controls (`master`, `sfx`, `music`, and `voice` since the audit follow-up) exposed via `getGain(channel)`.
- [x] **Visual Sound Radar** (directional indicators for off-screen cues) + closed captions: the game reports sounds with `a11y.audio.emitCue()` and draws `a11y.audio.getCues()` (direction, timing) its own way (headless since Milestone 1.5 Phase 4).
- [x] Audit follow-up: the game decides how cues read and look — per cue `speaker` and `durationMs` (cue time stops while paused), its own colour and icon per category (the demo gives each category an icon, so none is told by colour alone); presets the SDK cannot deliver yet stay off and are reported by `getPresets()` as unavailable ("Coming soon").
- [x] Audit follow-up 2: `voice` volume channel (`paceAudio.voiceVolume`, separate from effects and music). Demo, as the example games copy: no text under 20 CSS px (XAG 101: 18 px tall on PC, checked by a test), reset asks for confirmation (Escape or "Keep my settings" cancels), `Alt+A` follows the keyboard layout (AZERTY), Three.js 0.188 with `THREE.Timer` (Clock is deprecated since r183) and `PCFShadowMap` (PCFSoftShadowMap was removed in r182), with a test that fails on Three.js deprecation warnings.
- _Targets:_ deaf & hard-of-hearing players, auditory processing overload, slower motor/cognitive processing, fatigue.

---

## Milestone 3A — InputAdapter: Remapping, Hold-to-Toggle & Anti-Mashing (`sdk/src/input`)

- [x] Action-based input abstraction (`defineActions`, `isActive`, `isTriggered`, `getAxis`, `setEnabled`); the keyboard is listened to only once actions are defined.
- [x] Key remapping through the API (`getActions`, `captureKey`, `rebind`, `resetBindings`, `getKeyLabel`), so the game's own settings screen can offer it (the demo's Controls section shows how).
- [x] Hold-to-Toggle conversion (e.g., hold Shift -> toggle sprint).
- [x] Anti-Mashing: holding a key produces the presses the game asks for (`supportsAntiMash`, `mashRate`).
- [x] _One hand_ preset available: turns on both for every action that supports them; the player can turn one off again.
- [x] Demo: actions instead of keys, a "press fast" push mechanic as the hostile case, on-screen "Sprint on" state, controls hint that follows the player's keys.
- _Targets:_ hemiparesis, one-handed play, arthritis, muscular dystrophy, SMA, chronic fatigue.

---

## Milestone 3B — InputAdapter: Assistive Hardware, One-Switch & Eye-Gaze Mode (`sdk/src/input`)

- [x] Standard `Web Gamepad API` input as binding codes (`GamepadButton0`, `GamepadAxis0+`) next to the keys, read only when the game asks for input; the player's radial dead zone and sensitivity; every connected gamepad counts (co-pilot); remapping by pressing the new button (supports Xbox Adaptive Controller + Logitech Adaptive Gaming Kit, QuadStick, 8BitDo Lite SE, PlayStation Access Controller: not yet tested on the physical devices).
- [x] Action contexts (`context`, `setContext`): the same key or button can serve the menu and the game, so a game can be started and left from any device.
- [x] **One-Switch Scanning**: `getOnScreenActions()` gives the actions and the one that is lit (the game draws its own bar), `oneSwitchIntervalMs` sets the pace, the switch (Space, Enter, gamepad bottom button or a click on the canvas) does the lit action through `activate()`.
- [x] **Eye-Gaze / No-Pointer-Lock Mode**: `isPointerLockAllowed()`, edge-of-screen camera rotation (`getEdgeLook()`), Dwell-to-Click `300–3000ms` done by the SDK with `getDwell()` for the game to draw (for Tobii Dynavox PCEye/TD Control & GlassOuse head-mouse: not yet tested on the physical devices).
- [x] Demo: gamepad defaults, look with arrow keys or right stick, its own on-screen action bar and dwell marker, bigger targets in eye-gaze mode, Start plays and pauses.
- _Targets:_ quadriplegia (C4–C6), ALS/MND, cerebral palsy, Parkinson's, essential tremor, ataxia.

---

## Milestone 3C — InputAdapter: Optional Webcam Head-Tracking (`sdk/src/input/webcam`)

- [x] Strictly lazy-loaded (`import()`) `@mediapipe/tasks-vision` Face Landmarker (0 bytes downloaded when toggled OFF): the camera is asked for first, and the library, its WebAssembly files and the face model are downloaded only once it is granted. The dependency is pinned (1.5.0); `headTracking: { wasmUrl, modelUrl }` lets a game serve the files itself.
- [x] Maps head tilt/yaw to movement or look axes with one-click neutral pose calibration: head movements are binding codes (`HeadYaw±`, `HeadPitch±`, `HeadRoll±`) next to keys and gamepad inputs, with the player's dead zone and sensitivity, remappable; `calibrateHead()` sets the neutral pose.
- [x] `getHeadTracking()` for the game's settings screen: status (`off`, `starting`, `on`, `denied`, `no-camera`, `error`), face in view, head angles and the camera picture for a preview. The video never leaves the player's device.
- [x] Demo: switch, status messages, mirrored camera preview, "Set this as looking straight ahead", head movements on the look actions.
- _Tested:_ unit tests with a simulated camera and tracker; the whole chain with the real MediaPipe library and face model on a recorded face in Chromium; the demo's tests with a fake camera also in Firefox. Not yet tested by players on physical webcams.
- _Targets:_ motor-impaired players without dedicated adaptive hardware.

---

## Milestone 4 — VisualPass for Three.js (`sdk/src/visual`)

- [x] Works standalone via `a11y.render()`, after any frame the game drew in its own way via `a11y.visual.applyToCanvas()`, and modularly via `a11y.visual.getPasses()` for existing `EffectComposer` pipelines: one pass shaped like a Three.js `Pass`, on the finished picture. While every visual setting is off it is disabled, and `a11y.render()` is the game's own `renderer.render()` call.
- [x] Colorblind post-processing (`protanopia`, `deuteranopia`, `tritanopia`): moves the colour differences the player cannot see to where they can see them (daltonization); greys stay as they are.
- [x] Brightness & contrast (0.5 to 1.5).
- [x] Anti-Flash: a flash limiter per screen region (16 × 9), for brightness and for saturated red. A rise after a fall costs budget, so the average of a region cannot flash more than three times a second (WCAG 2.3.1); rises have a speed limit, so a single flash is milder; steady pixels, moving objects and getting darker are left alone.
- [x] `reduceMotion` (follows the system's `prefers-reduced-motion`, also while the game runs, until the player chooses; the demo skips its camera shake).
- [x] High-Contrast Outlines on objects tagged via `a11y.visual.tag(object3D, 'enemy' | 'interactive' | 'goal' | 'player')`: a line in the role's colour with a contrasting edge, hidden behind solid objects. Colours (colour-blind-safe defaults) and width (2 to 8 px) are the game's choice (`setOutlineStyle`).
- [x] The game can switch scene and camera (`a11y.scene`, `a11y.camera`): drawing, outlines and sound directions follow.
- [x] The _Photosensitivity_ preset is available, and the _Low vision_ description includes contrast and outlines.
- [x] Demo: draws through `a11y.render()`, its flash is part of the 3D picture, the enemy and the exit gate are tagged, the camera shake follows `shouldReduceMotion()`, and its settings have a "Picture" group with a legend of the outline colours.
- _Tested:_ unit tests for the maths (colour filter, flash limiter against strobes of 4 to 30 Hz, edge contrast); pixel tests on a real WebGL canvas in Chromium (software rendering) with Three.js r188 and r150, standalone and with an `EffectComposer`, including tone mapping, very bright light, partial flashes, moving objects, nested tags and lost graphics memory; tried by hand with the `postprocessing` library (6.39); the demo's flash, shake, filter and outlines measured on its own pixels; the same pixel tests in Firefox (r188). Not yet tested on physical graphics cards of different makers, with a flash analysis tool (PEAT, Harding), or by players with colour blindness or photosensitivity.
- _Targets:_ colorblindness, low vision, photosensitive epilepsy, vestibular migraine / motion sickness.

---

## Milestone 5 — AI-Agent Integration (`SKILL.md`, `llms.txt`), Retrofit Playbook & v0.1.0 Release

- [x] Guides for AI agents and developers that ship inside the package: `llms.txt` and the skill `skills/superable` (`SKILL.md`: steps, settings table, final checks). Every code example is type-checked against the real API by `sdk/test/unit/agent-docs.test.ts`, which also compares function names, setting ranges, presets and links with the code.
- [x] Retrofit playbook for existing Three.js games (`retrofit.md`): read-only audit with a template for `AUDIT_A11Y.md`, one bridge file (`a11yBridge.ts`), three tiers that ship one by one, and a guide for React Three Fiber.
- [x] `npm pack --dry-run` checked: ten files (built code, types, guides, licence), no sources or tests.
- [x] Static deployment prepared: `npm run build:site` puts the demo, the guides and the package in `site/`; GitHub Pages workflow started by hand (`.github/workflows/pages.yml`), Cloudflare Pages settings in `docs/RELEASING.md`.
- [x] Trial integrations: three games written without SuperAble (a first-person shooter in TypeScript, a React Three Fiber runner, a top-down arcade game without a bundler), each integrated by an agent that had only the npm package, one of them then play-tested by another agent. What they ran into was fixed:
  - `new SuperAble()` before there is a renderer, `attach()`, `getRanges()`, warnings for unknown keys and settings.
  - Menus with a gamepad or one switch (`setMenu`, `getMenuScan`), the player's own switch keys, longer scan and dwell times.
  - Mouse buttons as bindings, actions in several contexts, `cancelCapture()`, `release()`, held keys that survive a pause, every press of a mashed action, sensitivity that never slows walking down (`look: true` for the camera).
  - Sounds without a place, `source` to tell equal sounds apart, `listener` for games seen from outside, `clearCues()`, `setPaused()`, `getSpeed()`.
  - A `player` outline role, `insets` for minimaps, contrast that keeps dark detail, red flashes without a dark blink.
- [x] The same trial repeated with the package that came out of it, all three games play-tested, and each change reviewed by an independent agent and checked by another. What came up was fixed:
  - Lists that scroll under an eye-gaze pointer, keys that work while a slider or switch has the focus, Tab never held back outside the game, one press per held Enter in menus.
  - `onScreen` as a function (a shorter one-switch round), `getAction()`, `clearCues(source)`, `storageKey`, a look sensitivity that also speeds up and also counts for keys.
  - Outlines of fences and leaves, sound directions in 2D games and in worlds where z is up, a caption for each direction a sound comes from.
  - With one switch, sliders turn round at their end instead of starting over (a volume went from full to mute).
  - Guides: physics in slow motion, starting the sound, flashes with an `EffectComposer`, starting with a gamepad.
- [x] A fourth kind of game, a 2.5D platformer: written, integrated with only the package, and played to its end with one switch, with a pointer that only rests, and with every setting off (same steps as the original). What came up was fixed:
  - A way out of the "press a key" prompt for a player with one switch; what was switched on is on again after a pause.
  - Guides: helpers for games that need speed or two actions at once, "back" on a gamepad, drawn rows that become real controls, what differs only by colour.
- [ ] Publish the demo and the package on npm (by the owner: see `docs/RELEASING.md`).

---

## Out of Scope for v0.1 (v0.2+ Backlog)

- Full blind 3D audio pathfinding / navigation beacons.
- Complex Web Speech voice command grammars.
- Cloud AI scene description / vision narration.
