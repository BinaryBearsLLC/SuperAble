# AGENTS.md — SuperAble Architecture & Contributor Rules

SuperAble is an open-source, framework-agnostic accessibility SDK for Three.js / WebGL games (MIT license), designed to be integrated in minutes by both human developers and AI coding agents.

---

## GOLDEN ARCHITECTURE RULES (NEVER BREAK THESE)

### 1. Strict 2-Folder Split
Keep the repository strictly divided into two top-level code folders:

- `sdk/` — The standalone, reusable TypeScript library published to npm (`superable`). **100% of accessibility features, state, UI, audio, input, and rendering logic MUST live here.**
- `demo/` — A minimal Vite + Three.js "hostile" test game that imports `superable` from the outside, exactly like a third-party developer would. **NEVER write accessibility logic inside `demo/`.**

**Strict Boundary Enforcement:**
- `sdk/` MUST never import from `demo/`.
- `demo/` MUST only import from `superable` via its public package entry point (`import { SuperAble } from "superable"`), never via relative paths into `sdk/src/`.
- Never add accessibility workarounds, captions, filters, toggles, or assistive input handling directly inside `demo/`. The demo exists specifically as an adversarial baseline to verify that `sdk/` solves accessibility from the outside.

### 2. Framework-Agnostic & Zero Cost
- Pure TypeScript with zero runtime framework dependencies (no React, Vue, Svelte, etc.).
- 100% client-side in the browser — zero backend servers, zero paid or cloud APIs.
- Declare `three` as a `peerDependency` in `sdk/package.json` and keep it external in `tsup.config.ts`.

### 3. Zero Side Effects on Host Games
- **Style Isolation:** Mount the accessibility UI overlay inside an isolated Shadow DOM (or strictly `sa-`-prefixed CSS) so SDK styles never leak into or break the host game's DOM/CSS.
- **Composable Visual Pipeline:** `VisualPass` MUST work both standalone via `a11y.render()` AND by exposing modular passes via `a11y.visual.getPasses()` so complex games that already own a Three.js `EffectComposer` do not break.
- **Strict Lazy Loading for Heavy Optional Dependencies:** `@mediapipe/tasks-vision` (webcam head-tracking) MUST be lazy-loaded via dynamic `import()` ONLY when the user explicitly toggles webcam head-tracking ON — **0 bytes downloaded when OFF**.

### 4. Target Platform for v0.1
- Modern desktop browsers: Chrome, Edge, and Firefox.

---

## Contributor & AI Agent Workflow

1. **One Milestone at a Time:** Follow `ROADMAP.md` strictly in order. Do not jump ahead or implement features belonging to future milestones.
2. **Follow the Spec:** Keep the public API and `A11yConfig` schema aligned with `docs/SPEC.md`. Update `docs/SPEC.md` if an intentional API change is approved.
3. **Verify Before Finishing:** Always run both typecheck and build for `sdk/` and `demo/` from the repository root and fix every error before wrapping up:
   - `npm run build` — Builds `sdk/` (`tsup` ESM + `.d.ts`) first, then `demo/` (`vite build`).
   - `npm run typecheck` — Runs `tsc --noEmit` on both `sdk/` and `demo/`.
   - `npm run dev` — Starts the Vite dev server for `demo/`.
4. **Keep `ROADMAP.md` Current:** Check off completed milestone items in `ROADMAP.md` only after build and typecheck pass.
5. **Commit-Ready State:** Leave the repository clean, formatted, free of debug leftovers, and ready to commit at the end of every milestone.
6. **Stop for Review:** After completing a milestone, summarize created/edited files per folder (`sdk/`, `demo/`, root/docs) and wait for explicit approval before starting the next milestone.
