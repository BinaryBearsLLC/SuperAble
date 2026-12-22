# AGENTS.md — SuperAble Architecture & Contributor Rules

SuperAble is an open-source, framework-agnostic accessibility SDK for Three.js / WebGL games (MIT license), designed to be integrated in minutes by both human developers and AI coding agents.

---

## GOLDEN ARCHITECTURE RULES (NEVER BREAK THESE)

### 1. Strict 2-Folder Split

Keep the repository strictly divided into two top-level code folders:

- `sdk/` — The standalone, reusable TypeScript library published to npm (`superable`). **100% of accessibility logic MUST live here:** settings and presets, rules and ranges, timing, directions, audio, input, rendering passes, saving.
- `demo/` — A minimal Vite + Three.js "hostile" test game that imports `superable` from the outside, exactly like a third-party developer would. Like any game, it builds its own accessibility UI (settings screen, captions, radar) in its own style, using only the public API. **NEVER reimplement accessibility logic inside `demo/`:** if the demo needs a rule, a calculation or a value check, it belongs in `sdk/`.

**Strict Boundary Enforcement:**

- `sdk/` MUST never import from `demo/`.
- `demo/` MUST only import from `superable` via its public package entry point (`import { SuperAble } from "superable"`), never via relative paths into `sdk/src/`.
- The demo draws, the SDK decides: the demo may draw captions, markers and settings controls from SuperAble's data (`getPresets()`, `getConfig()`, `audio.getCues()`), but never works out what to show itself (no own presets, ranges, cue timing, sound directions, filters or input handling). The demo exists as an adversarial baseline and as the example integrators copy.

### 2. Framework-Agnostic & Zero Cost

- Pure TypeScript with zero runtime framework dependencies (no React, Vue, Svelte, etc.).
- 100% client-side in the browser — zero backend servers, zero paid or cloud APIs.
- Declare `three` as a `peerDependency` in `sdk/package.json` and keep it external in `tsup.config.ts`.

### 3. Zero Side Effects on Host Games

- **Headless, No UI:** The SDK renders no UI and adds nothing to the page (no elements, styles, fonts or shortcuts). Games are free in their look: everything visible is drawn by the game from the public API. Fixed rules only cover accessibility itself (what the guidelines require), never visual style.
- **Composable Visual Pipeline:** `VisualPass` MUST work both standalone via `a11y.render()` AND by exposing modular passes via `a11y.visual.getPasses()` so complex games that already own a Three.js `EffectComposer` do not break.
- **Strict Lazy Loading for Heavy Optional Dependencies:** `@mediapipe/tasks-vision` (webcam head-tracking) MUST be lazy-loaded via dynamic `import()` ONLY when the user explicitly toggles webcam head-tracking ON — **0 bytes downloaded when OFF**.

### 4. Target Platform for v0.1

- Modern desktop browsers: Chrome, Edge, and Firefox.

> Rules 1 and 3 are enforced automatically by ESLint (`eslint.config.js`): `sdk/` ↔ `demo/` import boundaries, no static `@mediapipe/tasks-vision` import, and no `console.log` in the SDK.

---

## Contributor & AI Agent Workflow

1. **One Milestone at a Time:** Follow `ROADMAP.md` strictly in order. Do not jump ahead or implement features belonging to future milestones.
2. **Follow the Spec:** Keep the public API and `A11yConfig` schema aligned with `docs/SPEC.md`. Update `docs/SPEC.md` if an intentional API change is approved. The public surface is exactly what `sdk/src/index.ts` exports (`SuperAble` + types); `sdk/test/unit/public-api.test.ts` fails if it changes.
3. **Verify Before Finishing:** Run `npm run check` from the repository root and fix every failure before wrapping up. It is the exact command CI runs on every push (`.github/workflows/ci.yml`):
   - `npm run format:check` — Prettier formatting (`npm run format` fixes it).
   - `npm run lint` — ESLint, including the golden rules above (`npm run lint:fix` fixes what it can).
   - `npm run typecheck` — `tsc --noEmit` on `sdk/` and `demo/` (builds the SDK types first).
   - `npm test` — SDK unit tests (Vitest, `sdk/test/unit`).
   - `npm run lint:package` — Validates the packed SDK as consumers receive it (`publint`, `arethetypeswrong`).
   - `npm run test:e2e` — Builds `sdk/` and `demo/`, then runs browser tests in Chromium (Playwright: `sdk/test/browser`, `demo/e2e`).
   - `npm run test:firefox` — The browser tests in Firefox (setup in `playwright.firefox.config.ts`). Not part of `check`: CI runs it in a job of its own.
   - `npm run build:site` — The demo, the guides and the package as one static site (`site/`, see `docs/RELEASING.md`). Not part of `check`.
   - `npm run dev` — Demo dev server; the SDK is rebuilt live on every change.
4. **Test Every Behavior Change:** Add or update tests with every change. Pure logic → `sdk/test/unit`. Anything that depends on a real browser (CSS cascade, keyboard, focus, WebGL) → `sdk/test/browser`. Integration as a third-party game → `demo/e2e`.
5. **Keep the Shipped Guides True:** `sdk/llms.txt` and `sdk/skills/superable/` are published with the package and read by other people's agents. Change them together with the API; `sdk/test/unit/agent-docs.test.ts` type-checks every example and compares names, ranges and links with the code.
6. **Keep `ROADMAP.md` Current:** Check off completed milestone items in `ROADMAP.md` only after `npm run check` passes.
7. **Commit-Ready State:** Leave the repository clean, formatted, free of debug leftovers, and ready to commit at the end of every milestone.
8. **Stop for Review:** After completing a milestone, summarize created/edited files per folder (`sdk/`, `demo/`, root/docs) and wait for explicit approval before starting the next milestone.
