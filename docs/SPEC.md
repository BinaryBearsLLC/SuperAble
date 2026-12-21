# SuperAble Technical Specification (`v0.1`)

This document defines the reactive configuration schema and public TypeScript API of the `superable` SDK. Every module in `sdk/` implements a slice of this specification.

---

## 1. Configuration Schema (`A11yConfig`)

All user preferences live in a single reactive `A11yConfig` store and are automatically persisted to `localStorage` under the key:

```text
superable_config_v1
```

### TypeScript Definition

```ts
export type PresetId = "oneHand" | "lowVision" | "photosensitivity" | "noAudio";

export type MenuPosition = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export type ColorblindMode = "none" | "protanopia" | "deuteranopia" | "tritanopia";

export interface A11yConfig {
  /** Active quick-access presets (applying a preset updates the underlying settings below). */
  presets: {
    oneHand: boolean;
    lowVision: boolean;
    photosensitivity: boolean;
    noAudio: boolean;
  };

  /** Overlay UI appearance and layout. */
  ui: {
    /** Scale multiplier for SDK UI elements (1.0 to 2.0). */
    uiScale: number;
    /** Switch SDK UI typography to a high-legibility font stack with extra spacing. */
    readableFont: boolean;
    /** Corner anchor for the floating accessibility trigger button. */
    menuPosition: MenuPosition;
  };

  /** Game speed, global pause, audio channels, visual radar, and captions. */
  paceAudio: {
    /** Simulation time scale (0.25 to 1.0). */
    gameSpeed: number;
    /** Global pause state (never restored from storage: a reload always starts unpaused). */
    paused: boolean;
    /** Master gain multiplier (0.0 to 1.0). */
    masterVolume: number;
    /** Sound effects gain multiplier (0.0 to 1.0). */
    sfxVolume: number;
    /** Background music gain multiplier (0.0 to 1.0). */
    musicVolume: number;
    /** Enable directional visual indicators for off-screen audio cues. */
    soundRadarEnabled: boolean;
    /** Enable on-screen closed captions for emitted audio cues. */
    captionsEnabled: boolean;
  };

  /** Remapping, motor assists, gamepad filtering, one-switch, eye-gaze, and optional webcam tracking. */
  input: {
    /** Action name -> list of KeyboardEvent.code or Gamepad binding identifiers. */
    keyBindings: Record<string, string[]>;
    /** Actions converted from hold-to-activate into press-to-toggle. */
    holdToToggle: Record<string, boolean>;
    /** Actions where rapid mashing is converted into a single press or sustained hold. */
    antiMashing: Record<string, boolean>;
    /** Analog stick radial deadzone (0.0 to 0.6) to filter tremor/drift. */
    deadzone: number;
    /** Pointer / analog sensitivity multiplier (0.2 to 2.5). */
    sensitivity: number;
    /** Enable One-Switch automatic action scanning bar. */
    oneSwitchEnabled: boolean;
    /** Scanning highlight interval in milliseconds (e.g., 500 to 3000). */
    oneSwitchIntervalMs: number;
    /** Enable Eye-Gaze / No-Pointer-Lock mode with edge look and dwell clicking. */
    eyeGazeMode: boolean;
    /** Dwell-to-click confirmation duration in milliseconds (300 to 800). */
    dwellTimeMs: number;
    /** Enable lazy-loaded webcam head-tracking via @mediapipe/tasks-vision (default: false). */
    webcamHeadTrackingEnabled: boolean;
  };

  /** Colorblind shaders, luminance/flash protection, motion reduction, and outlines. */
  visual: {
    /** Post-processing color vision deficiency filter. */
    colorblindMode: ColorblindMode;
    /** Brightness adjustment multiplier (0.5 to 1.5, default 1.0). */
    brightness: number;
    /** Contrast adjustment multiplier (0.5 to 1.5, default 1.0). */
    contrast: number;
    /** Render high-contrast outlines around tagged scene objects. */
    highContrastOutline: boolean;
    /** Clamp rapid full-screen luminance spikes (<3Hz photosensitivity safety). */
    antiFlashEnabled: boolean;
    /** Reduce or disable camera shake and high-motion visual effects (honors OS prefers-reduced-motion). */
    reduceMotion: boolean;
  };
}
```

### Default Presets Mapping

| Preset             | Key Settings Applied                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `oneHand`          | Enables `holdToToggle` for sprint/crouch-style actions, enables `antiMashing`, offers one-handed key binding defaults |
| `lowVision`        | Sets `uiScale: 1.5`, `readableFont: true`, `highContrastOutline: true`, increases `contrast`                          |
| `photosensitivity` | Enables `antiFlashEnabled: true`, `reduceMotion: true`, moderates `brightness`                                        |
| `noAudio`          | Enables `soundRadarEnabled: true`, `captionsEnabled: true`                                                            |

**Availability in the menu:** a preset appears as a normal switch only once the SDK delivers what its description promises. Until then it is greyed out (disabled, tagged "Coming soon") so players do not rely on it: `oneHand` until Milestone 3A, `photosensitivity` until Milestone 4. `lowVision` is available, and its description only promises what works today (bigger menu and captions, readable font); its `contrast` and `highContrastOutline` values take effect with Milestone 4. The API is not restricted: `togglePreset()` / `updateConfig({ presets })` still set every flag and value (a game may honour them itself), and a preset that is on can always be turned off from the menu.

Disabling a preset restores the values it replaced, except settings the user changed while it was on (their newer choice wins). The values to restore are persisted with the config (in a `_presetBackups` field of the same `localStorage` entry), so this also works after a reload.

### Update Semantics

- `updateConfig(patch)` deep-merges `patch` into the current settings; out-of-range values are clamped and invalid values ignored.
- Map fields (`keyBindings`, `holdToToggle`, `antiMashing`) merge key by key; setting a key to `undefined` removes it.
- Preset flags in `patch.presets` apply the full preset (same as `togglePreset`), then the other fields of the same patch are applied on top.
- Config snapshots (`getConfig()`, `subscribe` listeners) are deep-frozen and typed `DeepReadonly<A11yConfig>`; the same object is returned until the next change, so reading it every frame costs nothing.

---

## 2. Public SDK API (`SuperAble`)

### Package Entry & Public Exports

```ts
import { SuperAble } from "superable"; // ESM only; `three` (>=0.150) is a peer dependency
```

The package exposes exactly one runtime export, `SuperAble`, plus these types:

`SuperAbleOptions`, `A11yConfig`, `A11yPresetsConfig`, `A11yUiConfig`, `A11yPaceAudioConfig`, `A11yInputConfig`, `A11yVisualConfig`, `PresetId`, `MenuPosition`, `ColorblindMode`, `ConfigListener`, `DeepPartial`, `DeepReadonly`, `PaceModule`, `AudioModule`, `AudioChannel`, `AudioCueCategory`, `AudioCueOptions`, `CueStyle`, `CueCategoryStyle`.

Everything else in the package is internal and may change without notice. Adding or removing an export is an API change: update this section and the guard test `sdk/test/unit/public-api.test.ts` together.

```ts
/** Patch accepted by updateConfig(): nested objects merge; map fields merge key by key. */
export type DeepPartial<T> = {
  [K in keyof T]?:
    | (T[K] extends ReadonlyArray<infer E>
        ? ReadonlyArray<E>
        : T[K] extends object
          ? DeepPartial<T[K]>
          : T[K])
    | undefined;
};

/** Deeply read-only view; config snapshots are also frozen at runtime. */
export type DeepReadonly<T> =
  T extends ReadonlyArray<infer E>
    ? ReadonlyArray<DeepReadonly<E>>
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

export type ConfigListener = (config: DeepReadonly<A11yConfig>) => void;
```

`A11yConfig` is exported with one named type per section (`A11yPresetsConfig`, `A11yUiConfig`, `A11yPaceAudioConfig`, `A11yInputConfig`, `A11yVisualConfig`), matching the inline shapes in section 1.

### Entry Point & Lifecycle

```ts
import type { Camera, Object3D, Scene, WebGLRenderer } from "three";

export interface SuperAbleOptions {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: Camera;
  /** Optional DOM container for mounting the Shadow DOM overlay (defaults to document.body). */
  container?: HTMLElement | undefined;
  /**
   * Shortcut that opens/closes the menu from anywhere, even during Pointer Lock:
   * optional modifiers (Alt, Ctrl, Shift, Meta) + a KeyboardEvent.code, joined by "+".
   * Default "Alt+KeyA"; `false` disables it. Ignored while the user types in a host text field.
   */
  menuShortcut?: string | false | undefined;
  /** Log SDK lifecycle messages to the console (default false: the SDK is silent). */
  debug?: boolean | undefined;
}

export class SuperAble {
  /** SDK version (from the package's package.json). */
  readonly version: string;
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly camera: Camera;
  readonly container: HTMLElement | undefined;
  /** Slow motion and global pause (Milestone 2). */
  readonly pace: PaceModule;
  /** Volume channels, captions and sound radar (Milestone 2). */
  readonly audio: AudioModule;

  constructor(options: SuperAbleOptions);

  // Settings (Milestone 1)
  getConfig(): DeepReadonly<A11yConfig>;
  updateConfig(patch: DeepPartial<A11yConfig>): void;
  togglePreset(presetId: PresetId, force?: boolean): void;
  resetConfig(): void;
  /** Returns an unsubscribe function. A throwing listener never breaks the SDK or other listeners. */
  subscribe(listener: (config: DeepReadonly<A11yConfig>) => void): () => void;

  // Accessibility menu (Milestone 1)
  openMenu(): void;
  closeMenu(): void;
  toggleMenu(): void;
  isMenuOpen(): boolean;

  /** Removes the overlay (menu, captions, radar) and every listener the SDK added (from Milestone 4: also GPU resources). */
  dispose(): void;

  // Planned, not implemented yet:
  // readonly input: InputModule;   // Milestones 3A–3C
  // readonly visual: VisualModule; // Milestone 4
  // render(): void;                // Milestone 4: renders through the visual pipeline (standalone mode)
}
```

**Single instance:** only one `SuperAble` may be active per page. Creating a second one disposes the previous instance and logs a warning (keeps hot-reload safe; never two menus).

**Keyboard while the menu is open:** the game receives no key presses (the SDK stops them on `window` in the capture phase). The release of any key the game saw pressed before the menu opened is always delivered, so no key stays stuck. On close, focus returns to where it was before opening.

---

### Pace & Audio Modules (Milestone 2)

#### Pace Module (`a11y.pace`)

Integration: run the game simulation on `a11y.pace.getDelta(rawDelta)` instead of the raw frame delta. The player picks the speed (25–100%) and can pause from the menu.

```ts
export interface PaceModule {
  /** Scales raw frame delta by gameSpeed (0.25–1.0), returning 0 when paused. */
  getDelta(rawDelta: number): number;

  /** Returns true when global pause is active. */
  isPaused(): boolean;

  /** Toggles global pause state. */
  togglePause(): boolean;
}
```

#### Audio Module (`a11y.audio`)

Integration: call `emitCue()` whenever the game plays a meaningful sound, and multiply the game's own gains by `getGain(channel)`. Cues are drawn only when the player turned on captions or the sound radar (the `noAudio` preset turns on both): a caption at the bottom centre with the sound's direction (`left`, `right`, `ahead`, `behind`, relative to the camera), and a marker on a ring around the screen centre pointing at the source. At most 3 captions are on screen; the same label, speaker and category again replaces the previous one. Both live in the SDK's Shadow DOM, follow the menu size and readable-font settings, and are `aria-hidden` (visual equivalents of sounds).

**The game decides, the SDK draws.** SuperAble does not guess anything a game knows better; it gives the game a place to say it:

- Per sound (`emitCue`): `speaker` (shown as "Mara: …", e.g. only when the speaker changes) and `durationMs` (e.g. from the length of the line or of the audio clip: `durationMs: 1500 + line.length * 60`). Without `durationMs`, captions last 4 s and markers 3 s. Cue time stops while the game is paused (`pace.isPaused()`), so a paused player never misses a caption.
- Once, or whenever the game's own settings change (`setCueStyle`): caption text size and background (any CSS colour; its alpha is the opacity), and a colour and an icon per category. Calls merge; a field set to `undefined` goes back to its default. Invalid values are ignored with a console warning.
- Defaults: 19 px captions on `rgba(12, 13, 16, 0.88)`, colours danger `#ff6b6b`, interaction `#ffd23f`, environment `#7cc4ff`, dialogue `#e9eaee` (no guideline mandates specific colours), and **no icons**. Without an icon a category is told apart by colour alone, which the Xbox Accessibility Guidelines (XAG 103) and the Game Accessibility Guidelines advise against: with `debug: true` the SDK logs a hint, once per category, until the game sets one.

```ts
a11y.audio.setCueStyle({
  captionTextSize: 22,
  captionBackground: "rgba(0, 0, 0, 0.6)",
  categories: { danger: { icon: "⚠" }, dialogue: { icon: "💬", color: "#ffffff" } },
});
a11y.audio.emitCue({
  label: "Get down!",
  speaker: "Mara",
  category: "dialogue",
  position: mara.getWorldPosition(tmp),
  durationMs: 2500,
});
```

```ts
export type AudioChannel = "master" | "sfx" | "music";
export type AudioCueCategory = "danger" | "interaction" | "environment" | "dialogue";

export interface AudioCueOptions {
  /** Short caption text describing the sound (e.g., "Alarm beep") or a line of dialogue. */
  label: string;
  /** World-space position of the sound source for directional radar calculation. */
  position: { readonly x: number; readonly y: number; readonly z: number };
  /** Semantic category: sets the colour and icon of the caption and radar marker. */
  category: AudioCueCategory;
  /** Who is speaking, shown before the label. Leave out for sounds that are not speech. */
  speaker?: string | undefined;
  /** Time on screen in ms (default 4000 caption / 3000 marker); does not run while paused. */
  durationMs?: number | undefined;
}

export interface CueCategoryStyle {
  /** Any CSS colour, for the icon, the caption arrow and the radar ring. */
  color?: string | undefined;
  /** Short symbol or emoji shown on every cue of the category. No icon by default. */
  icon?: string | undefined;
}

export interface CueStyle {
  /** Caption text size in CSS px at 100% menu size (default 19); the menu size scales it. */
  captionTextSize?: number | undefined;
  /** Caption background, any CSS colour; its alpha is the opacity. */
  captionBackground?: string | undefined;
  categories?: { [Category in AudioCueCategory]?: CueCategoryStyle | undefined } | undefined;
}

export interface AudioModule {
  /** Emit a spatial audio cue to drive the Visual Sound Radar and closed captions overlay. */
  emitCue(cue: AudioCueOptions): void;

  /** Returns the effective gain (0.0–1.0) for a given channel (combining master * channel). */
  getGain(channel: AudioChannel): number;

  /** Changes how cues look; each call merges, `undefined` restores a default. */
  setCueStyle(style: CueStyle): void;
}
```

---

### Module APIs (Planned: Milestones 3–4, not implemented yet)

#### Input Module (`a11y.input`)

```ts
export interface ActionDefinition {
  /** Human-readable label shown in the remapping UI and One-Switch bar. */
  label: string;
  /** Default keyboard/gamepad codes (e.g., ["KeyW", "ArrowUp"]). */
  defaultKeys: string[];
  /** Whether this action supports hold-to-toggle conversion. */
  supportsToggle?: boolean;
  /** Whether this action supports anti-mashing conversion. */
  supportsAntiMash?: boolean;
  /** Optional axis group metadata for movement/look actions. */
  axis?: { name: string; value: -1 | 1 };
}

export interface InputModule {
  /** Register the game's logical actions so SuperAble can remap, toggle, scan, or drive them. */
  defineActions(actions: Record<string, ActionDefinition>): void;

  /** Returns true while the logical action is active (handles remapping, toggle, gamepad, one-switch, webcam). */
  isActive(action: string): boolean;

  /** Returns true on the single frame an action triggers (edge-triggered, supports anti-mashing). */
  isTriggered(action: string): boolean;

  /** Returns a filtered analog value in [-1, 1] with deadzone and sensitivity applied. */
  getAxis(action: string): number;

  /** Returns false when Eye-Gaze / No-Pointer-Lock mode or the accessibility menu is active. */
  isPointerLockAllowed(): boolean;
}
```

#### Visual Module (`a11y.visual`)

```ts
export type VisualTagRole = "enemy" | "interactive" | "goal";

export interface VisualModule {
  /** Tag a Three.js Object3D so High-Contrast Outlines can highlight it by semantic role. */
  tag(object3D: Object3D, role: VisualTagRole): void;

  /** Remove an accessibility tag from an Object3D. */
  untag(object3D: Object3D): void;

  /**
   * Returns modular post-processing passes for host games that manage their own EffectComposer.
   * Allows zero-conflict integration without replacing the host rendering pipeline.
   */
  getPasses(): unknown[];

  /** Returns true when reduceMotion is active (via user config or OS prefers-reduced-motion). */
  shouldReduceMotion(): boolean;
}
```

---

## 3. Architectural Constraints

- **Shadow DOM Isolation:** All SDK UI overlays mount inside an open Shadow Root attached to `options.container ?? document.body`. The host element's own layout rules are `!important` inside the shadow tree, so host page CSS (even `!important`) cannot hide or displace the overlay.
- **Zero-Byte Lazy Loading:** `@mediapipe/tasks-vision` is imported exclusively inside an async loader triggered only when `config.input.webcamHeadTrackingEnabled` becomes `true`.
- **No Demo Leakage:** None of the APIs above may be implemented or polyfilled inside `demo/`. The demo consumes `superable` purely as an external library.
