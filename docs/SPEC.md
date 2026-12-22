# SuperAble Technical Specification (`v0.1`)

This document defines the reactive configuration schema and public TypeScript API of the `superable` SDK. Every module in `sdk/` implements a slice of this specification.

**SuperAble is headless.** It draws nothing and adds nothing to the page: no menu, no button, no captions, no styles, no fonts. It holds the player's accessibility settings, the accessibility rules (ranges, presets, timing, directions, saving) and the data a game needs to show them. The game builds its own settings screen (in its onboarding, its Options menu, wherever it wants), and draws its own captions and markers, in its own style, from this API. The demo (`demo/src/settings.ts`, `demo/src/cue-view.ts`) shows one way to do it.

---

## 1. Configuration Schema (`A11yConfig`)

All user preferences live in a single reactive `A11yConfig` store and are automatically persisted to `localStorage` under the key:

```text
superable_config_v1
```

### TypeScript Definition

```ts
export type PresetId = "oneHand" | "lowVision" | "photosensitivity" | "noAudio";

export type ColorblindMode = "none" | "protanopia" | "deuteranopia" | "tritanopia";

export interface A11yConfig {
  /** Active quick-access presets (applying a preset updates the underlying settings below). */
  presets: {
    oneHand: boolean;
    lowVision: boolean;
    photosensitivity: boolean;
    noAudio: boolean;
  };

  /** Text preferences the game applies to its own UI (SuperAble draws nothing). */
  ui: {
    /** Text and interface size the player wants, as a multiplier (1.0 to 2.0). */
    uiScale: number;
    /** The player wants a high-legibility font with extra letter and word spacing. */
    readableFont: boolean;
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
    /** Voices and dialogue gain multiplier (0.0 to 1.0). */
    voiceVolume: number;
    /** The player wants to see where sounds come from (see `audio.getCues()`). */
    soundRadarEnabled: boolean;
    /** The player wants sounds shown as captions (see `audio.getCues()`). */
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

  /** The picture: colour filter, brightness, contrast, flash limiter, outlines, less motion (see Visual Module). */
  visual: {
    /** Colour filter for one kind of colour blindness ("none": off). */
    colorblindMode: ColorblindMode;
    /** Brightness of the whole picture (0.5 to 1.5, default 1.0). */
    brightness: number;
    /** Contrast of the whole picture (0.5 to 1.5, default 1.0). */
    contrast: number;
    /** Outlines around the objects the game tagged with `visual.tag()`. */
    highContrastOutline: boolean;
    /** Flash limiter: areas of the screen may brighten only so often and so fast. */
    antiFlashEnabled: boolean;
    /** Less motion: the game skips camera shake and the like (`visual.shouldReduceMotion()`). Starts on when the system asks for reduced motion. */
    reduceMotion: boolean;
  };
}
```

### Default Presets Mapping

| Preset             | Key Settings Applied                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| `oneHand`          | Changes no stored value: while on, hold-to-toggle and anti-mashing are on for every action that supports them  |
| `lowVision`        | Sets `uiScale` to at least 1.5, `readableFont: true`, `highContrastOutline: true`, `contrast` to at least 1.25 |
| `photosensitivity` | Sets `antiFlashEnabled: true`, `reduceMotion: true`, `brightness` to at most 0.9                               |
| `noAudio`          | Enables `soundRadarEnabled: true`, `captionsEnabled: true`                                                     |

**Availability:** every preset is available in this version: `getPresets()` reports `available: true` for all four. The field stays in the API for presets whose features are not built yet. Such a preset is kept off (`togglePreset()` and `updateConfig({ presets })` leave it off and log a console warning, and one saved as on by an older version is turned off when the settings load), and the game shows it as "Coming soon" (disabled), never as a working option.

**What a preset needs from the game:** `oneHand` works through the input module, so offer it only if the game uses `input.defineActions()` (the player's own choice for one action, in `input.holdToToggle` / `input.antiMashing`, always wins over the preset). The picture settings of `lowVision` and `photosensitivity` (contrast, outlines, brightness, flash limiter) reach the screen only if the game draws through `a11y.render()`, `visual.applyToCanvas()` or `visual.getPasses()`; outlines appear on the objects the game tagged; less motion is the game's part (`visual.shouldReduceMotion()`).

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

`SuperAbleOptions`, `A11yConfig`, `A11yPresetsConfig`, `A11yUiConfig`, `A11yPaceAudioConfig`, `A11yInputConfig`, `A11yVisualConfig`, `PresetId`, `PresetInfo`, `ColorblindMode`, `ConfigListener`, `DeepPartial`, `DeepReadonly`, `PaceModule`, `AudioModule`, `AudioChannel`, `AudioCueCategory`, `AudioCueOptions`, `ActiveCue`, `CueDirectionWord`, `InputModule`, `ActionDefinition`, `ActionInfo`, `OnScreenActions`, `DwellState`, `HeadTrackingState`, `HeadTrackingStatus`, `HeadTrackingOptions`, `VisualModule`, `VisualPass`, `VisualTagRole`, `OutlineStyle`.

The package also ships its guides: `llms.txt` and the agent skill `skills/superable` (`SKILL.md`, `retrofit.md` and `a11yBridge.ts`, a file to copy into an existing game).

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
  /** The camera the player looks through: sound directions and outlines are measured from it. */
  camera: Camera;
  /** Log SDK lifecycle messages to the console (default false: the SDK is silent). */
  debug?: boolean | undefined;
  /** Where webcam head-tracking downloads its files from (default: public CDNs, see Input Module). */
  headTracking?: HeadTrackingOptions | undefined;
}

/** A preset as a game's settings screen should offer it. */
export interface PresetInfo {
  readonly id: PresetId;
  /** Short name, e.g. "Low vision" (English: translate it if your game does). */
  readonly label: string;
  /** One sentence on what it does for the player. */
  readonly description: string;
  /** False while the SDK cannot deliver it yet: it stays off; show it as "Coming soon". */
  readonly available: boolean;
}

export class SuperAble {
  /** SDK version (from the package's package.json). */
  readonly version: string;
  readonly renderer: WebGLRenderer;
  /** The scene and camera in use: assign others when the game switches. */
  scene: Scene;
  camera: Camera;
  /** Slow motion and global pause (Milestone 2). */
  readonly pace: PaceModule;
  /** Volume channels and sound cues for captions and radar (Milestone 2). */
  readonly audio: AudioModule;
  /** Game actions on keyboard and gamepad: remapping, hold-to-toggle, anti-mashing, one-switch, eye gaze, webcam head-tracking (Milestones 3A–3C). */
  readonly input: InputModule;
  /** Colour filter, brightness, contrast, flash limiter, outlines, reduced motion (Milestone 4). */
  readonly visual: VisualModule;

  constructor(options: SuperAbleOptions);

  // Settings (Milestone 1): everything a game's own settings screen needs.
  getConfig(): DeepReadonly<A11yConfig>;
  updateConfig(patch: DeepPartial<A11yConfig>): void;
  togglePreset(presetId: PresetId, force?: boolean): void;
  /** The presets in display order, with name, description and availability (frozen). */
  getPresets(): ReadonlyArray<PresetInfo>;
  resetConfig(): void;
  /** Returns an unsubscribe function. A throwing listener never breaks the SDK or other listeners. */
  subscribe(listener: (config: DeepReadonly<A11yConfig>) => void): () => void;

  /**
   * Draws the scene with the player's visual settings: call it in place of
   * `renderer.render(scene, camera)`. With those settings off it is that same call.
   * Games that draw their frame in their own way call `visual.applyToCanvas()` after it.
   */
  render(): void;

  /** Stops the SDK: forgets active cues, tags and its listeners, frees its GPU resources. Settings stay saved. */
  dispose(): void;
}
```

**Single instance:** only one `SuperAble` may be active per page. Creating a second one disposes the previous instance and logs a warning (keeps hot-reload safe; never two settings stores).

**The game's settings screen:** build it from `getPresets()` (show `available: false` as disabled "Coming soon"), read values from `getConfig()`, write them with `updateConfig()` / `togglePreset()`, and keep the controls in sync with `subscribe()` (a preset changes several settings at once). The SDK checks every value (ranges, invalid values, unavailable presets) and saves it. Where the screen lives, how it opens (key, button, pause menu, onboarding) and how it looks are the game's choice; apply `ui.uiScale` and `ui.readableFont` to the game's own text.

---

### Pace & Audio Modules (Milestone 2)

#### Pace Module (`a11y.pace`)

Integration: run the game simulation on `a11y.pace.getDelta(rawDelta)` instead of the raw frame delta. The player picks the speed (25–100%) and can pause, from the game's settings screen.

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

Integration: call `emitCue()` whenever the game plays a meaningful sound, multiply the game's own gains by `getGain(channel)` (separate channels for effects, music and voices, as the guidelines ask, so dialogue can stay audible over the rest), and every frame draw `getCues()` in the game's own style. SuperAble decides which cues are active, for how long, and where each comes from compared with the camera; the game decides how they look and where on screen.

- A cue is kept only while the player has captions or the sound radar on (the `noAudio` preset turns on both); otherwise `emitCue()` ignores it and `getCues()` is empty. Each `ActiveCue` says what the player wants: `caption` (show it as text) and `radar` (show where it comes from).
- `direction.angle` is in radians around the view axis (0 ahead, +π/2 right, ±π behind, −π/2 left); `direction.word` is the same in one word: `ahead` within 30°, `behind` beyond 150°, otherwise `left` or `right`. It is `null` when the sound is on the camera. It is measured from the camera's last rendered view, so call `getCues()` after `renderer.render()`.
- Each cue lasts `durationMs` (default 4000 ms; set it e.g. from the length of the line: `1500 + line.length * 60`). `ageMs` only grows while the game is not paused (`pace.isPaused()`), so a paused player never misses a caption. Expired cues are dropped.
- The same `category` + `speaker` + `label` again restarts the cue (with a new `id`) instead of adding a copy. At most 32 cues are kept; the oldest goes first. Invalid cues (empty label, position not finite, unknown category) are ignored.
- Everything visible is the game's choice: how many captions at once, size (from `config.ui.uiScale`), font (`config.ui.readableFont`), background and opacity, colour and icon per category, when to show the speaker, fading. When drawing, follow the guidelines (Xbox Accessibility Guidelines 103 and 104, Game Accessibility Guidelines): never tell categories apart by colour alone (add an icon or a word), keep captions large on a solid background, and name the speaker of dialogue.

```ts
a11y.audio.emitCue({
  label: "Get down!",
  speaker: "Mara",
  category: "dialogue",
  position: mara.getWorldPosition(tmp), // copied: tmp can be reused
  durationMs: 2500,
});

// Every frame, after renderer.render():
for (const cue of a11y.audio.getCues()) {
  if (cue.caption) drawCaption(cue.speaker, cue.label, cue.direction?.word, cue.category);
  if (cue.radar && cue.direction) drawMarker(cue.direction.angle, cue.label, cue.category);
}
```

```ts
export type AudioChannel = "master" | "sfx" | "music" | "voice";
export type AudioCueCategory = "danger" | "interaction" | "environment" | "dialogue";
export type CueDirectionWord = "ahead" | "behind" | "left" | "right";

export interface AudioCueOptions {
  /** Short caption text describing the sound (e.g., "Alarm beep") or a line of dialogue. */
  label: string;
  /** World-space position of the sound source (any `{ x, y, z }`, e.g. a `Vector3`). */
  position: { readonly x: number; readonly y: number; readonly z: number };
  /** What kind of sound it is. The game decides how each category looks. */
  category: AudioCueCategory;
  /** Who is speaking. Leave out for sounds that are not speech. */
  speaker?: string | undefined;
  /** How long the cue stays active, in ms (default 4000); does not run while paused. */
  durationMs?: number | undefined;
}

/** A sound to show right now (frozen). Draw it any way that fits the game. */
export interface ActiveCue {
  /** Stable while the cue is active: use it as a key to reuse what you draw. */
  readonly id: number;
  readonly label: string;
  readonly speaker: string | undefined;
  readonly category: AudioCueCategory;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly direction: { readonly angle: number; readonly word: CueDirectionWord } | null;
  /** The player wants captions. */
  readonly caption: boolean;
  /** The player wants the sound radar. */
  readonly radar: boolean;
  /** Time active so far, not counting pauses (ms). */
  readonly ageMs: number;
  /** Total time active (ms). */
  readonly durationMs: number;
}

export interface AudioModule {
  /** Reports a sound the game just played (kept only while captions or radar are on). */
  emitCue(cue: AudioCueOptions): void;

  /** The cues to show right now, oldest first. Empty when captions and radar are both off. */
  getCues(): ReadonlyArray<ActiveCue>;

  /** Returns the effective gain (0.0–1.0) for a given channel (combining master * channel). */
  getGain(channel: AudioChannel): number;
}
```

---

### Input Module (Milestones 3A–3C)

#### Input Module (`a11y.input`)

Integration: tell SuperAble the game's actions once (`defineActions`), then ask for actions instead of keys in the game loop. SuperAble listens to the keyboard (only from `defineActions` on; `dispose()` removes the listeners), reads gamepads (only when the game asks for input, and only if an action uses one) and applies what the player chose: other keys, hold-to-toggle, anti-mashing, dead zone, sensitivity, one-switch scanning, eye-gaze mode. The game builds its own controls screen from `getActions()` and its own on-screen buttons from `getOnScreenActions()`.

```ts
a11y.input.defineActions({
  left: { label: "Move left", defaultKeys: ["KeyA"], axis: { name: "moveX", value: -1 } },
  right: { label: "Move right", defaultKeys: ["KeyD"], axis: { name: "moveX", value: 1 } },
  sprint: { label: "Sprint", defaultKeys: ["ShiftLeft"], supportsToggle: true },
  jump: { label: "Jump", defaultKeys: ["Space"] },
  struggle: { label: "Break free", defaultKeys: ["KeyE"], supportsAntiMash: true },
});

// Game loop
player.x += a11y.input.getAxis("moveX") * speed * dt;
if (a11y.input.isActive("sprint")) speed = SPRINT;
if (a11y.input.isTriggered("jump")) jump();

// Cutscene, text entry: no game input at all
a11y.input.setEnabled(false);
```

- **Keys** are `KeyboardEvent.code` values (a position on the keyboard, the same on every layout). An action's keys are the player's (`config.input.keyBindings[action]`) or else its `defaultKeys`.
- **Hold-to-toggle** (actions with `supportsToggle`): one press turns the action on, the next turns it off; `isActive()` reports the switch. Show the switched-on state on screen (the demo shows "Sprint on").
- **Anti-mashing** (actions with `supportsAntiMash`): while the key is held, `isTriggered()` keeps returning presses, `mashRate` per second (default 8), so holding replaces rapid pressing.
- Both are on when the player chose so for that action (`config.input.holdToToggle[action]` / `antiMashing[action]`), or else while the `oneHand` preset is on. `getActions()` gives the result (`toggle`, `antiMash`): read it there, not from the config.
- **`isTriggered()`** is true once per press, on the first call after it; read it once per frame. A press nobody read is dropped after 500 ms and three frames of the page, so a key pressed while the game was not reading input never fires late, and a slow frame does not lose one.
- **Keys that belong to the page:** a key typed in a text field (`input`, `textarea`, `select`, `contenteditable`), and Space or Enter on a button or link, never drive actions. Key releases always count, and everything is released when the window loses focus, so no key stays stuck.
- **Remapping:** `captureKey()` waits for the player's next key or gamepad input (it reaches neither the game nor the page; Escape resolves `null`), `rebind(action, keys)` stores it, device by device: a new keyboard key replaces the action's keyboard keys and leaves its gamepad inputs alone, and the other way round; an empty list removes every key. A key drives one action at a time: other actions that can be used in the same context lose it and their ids are returned, so the game can tell the player. `resetBindings()` puts defaults back. `getKeyLabel(code)` names a key or gamepad input for display, following the player's keyboard layout where the browser knows it (Chrome, Edge); `subscribe()` listeners are called again once it is known.
- **Contexts:** give actions a `context` (e.g. `"game"`, `"menu"`) and call `setContext()` when the game changes state: only the actions of the current context, and those without one, work, so the same key or button can do one thing in the menu and another in the game (Start: play / pause). Until `setContext()` is called, every action works. Changing context lets go of everything held or switched on.

**Gamepads (Milestone 3B).** Gamepad inputs are binding codes next to the keys: `GamepadButton<index>` for a button and `GamepadAxis<index>+` / `GamepadAxis<index>-` for one direction of a stick axis, with the indices of the W3C Gamepad API ("standard" layout: button 0 is the bottom face button, axis 0 the left stick's horizontal axis, and so on). Every connected gamepad counts, so a second controller can help the first (co-pilot).

```ts
a11y.input.defineActions({
  jump: { label: "Jump", defaultKeys: ["Space", "GamepadButton0"] },
  left: {
    label: "Move left",
    defaultKeys: ["KeyA", "GamepadAxis0-"],
    axis: { name: "moveX", value: -1 },
  },
  right: {
    label: "Move right",
    defaultKeys: ["KeyD", "GamepadAxis0+"],
    axis: { name: "moveX", value: 1 },
  },
});
```

- **Dead zone** (`config.input.deadzone`, 0 to 0.6): stick movement below it is ignored (tremor, drift). It is radial (measured on the stick as a whole), and the rest of the travel is stretched back to the full range. It also applies to analog triggers.
- **Sensitivity** (`config.input.sensitivity`, 0.2 to 2.5) multiplies what a stick gives to `getAxis()`, up to 1: above 1, a small push is enough for full speed (limited reach or strength); below 1, the same push does less. Keys and buttons stay all or nothing. Use the same value for the game's own mouse look (e.g. `PointerLockControls.pointerSpeed`).
- `getAxis()` is analog with a stick (pushed halfway: about 0.5). `isActive()` / `isTriggered()` treat a stick direction as pressed from half its travel, and as released only once it clearly returns, so a tremor near the limit does not press again and again.
- There is no per-frame update call: SuperAble reads the gamepads when the game asks (`isActive`, `isTriggered`, `getAxis`, `getOnScreenActions`), at most once per millisecond.

**On-screen actions and one-switch scanning (Milestone 3B).** Players who cannot press the keys need the actions on screen. `getOnScreenActions()` returns them (the actions usable now, minus those defined with `onScreen: false`) while one-switch scanning or eye-gaze mode is on, else `null`. The game draws them as its own buttons, shows what is on with `isActive()`, and calls `activate(action)` when one is clicked.

```ts
// Every frame
const screen = a11y.input.getOnScreenActions();
if (screen) {
  screen.actions.forEach((action, index) => {
    drawButton(action.label, {
      lit: index === screen.scanIndex, // one-switch: the switch would do this one now
      on: a11y.input.isActive(action.id),
      onClick: () => a11y.input.activate(action.id),
    });
  });
}
```

- **`activate(action)`** does with one click what the action's key does: a short press for press actions; on/off for actions that are held, mashed or part of an axis (`axis`, `supportsToggle`, `supportsAntiMash`), where switching one direction of an axis on lets go of the other. An action switched on this way keeps pressing if it needs mashing.
- **One-switch scanning** (`config.input.oneSwitchEnabled`): the actions light up one after the other, each for `oneSwitchIntervalMs` (500 to 3000); `scanIndex` is the lit one and `scanProgress` (0 to 1) how long it has been lit. When the player presses the switch, SuperAble activates the action that was lit on screen at that moment, even if the game stutters; it stays lit for one more turn (so it can be repeated). The switch is Space, Enter, the gamepad's bottom button (`GamepadButton0`) or a click on the game canvas, the things switch interfaces send; while scanning, those keys do not do their own action. The scan starts again from the first action when the context changes.
- For the whole game to be playable with one switch, give starting and leaving the game an action too (e.g. `play` in a `"menu"` context, `pause` in `"game"`).

**Eye-gaze mode (Milestone 3B).** Eye trackers and head mice move the system pointer, so a game that locks the pointer shuts them out. With `config.input.eyeGazeMode` on:

- `isPointerLockAllowed()` is false: do not call `requestPointerLock()` (or `PointerLockControls.lock()`).
- `getEdgeLook()` gives the camera turn from the pointer's position: zero in the middle of the game canvas, growing to 1 in the outer 20% of each side, times the player's `sensitivity`. It is zero while the pointer is over the game's own buttons (anything that is not the canvas itself: give decorative overlays `pointer-events: none`), outside the page, and when the mode is off.
- **Dwell click:** when the pointer rests on a control for `config.input.dwellTimeMs` (300 to 800), SuperAble clicks it once; the pointer has to leave it before it can be clicked again. Controls are real controls: `button`, `a[href]`, `summary`, `input` (not `range`), `select`, `textarea`, `label`, and elements with the roles button, switch, checkbox, radio, tab, menuitem, link or option; disabled ones are skipped. A control inside a `label` counts as its label; text fields and `select` get focus instead of a click. `getDwell()` gives the control and the progress (0 to 1) so the game can draw it. A real click cancels the pending dwell.
- Make the controls large and well apart in this mode (the demo uses 64 px and more), and put the game's actions on screen with `getOnScreenActions()`.
- SuperAble listens to the pointer only while the mode is on.

```ts
if (a11y.input.isPointerLockAllowed()) {
  canvas.requestPointerLock();
}

// Game loop
const look = a11y.input.getEdgeLook();
yaw -= look.x * TURN_SPEED * dt;
pitch += look.y * TURN_SPEED * dt;
```

**Webcam head-tracking (Milestone 3C).** For players without adaptive hardware: an ordinary webcam follows the player's head, and head movements become inputs that actions are bound to, next to keys and gamepad inputs.

| Code                        | Head movement                              |
| --------------------------- | ------------------------------------------ |
| `HeadYaw+` / `HeadYaw-`     | Turning right / left (as when saying "no") |
| `HeadPitch+` / `HeadPitch-` | Up / down (as when saying "yes")           |
| `HeadRoll+` / `HeadRoll-`   | Tilting towards the right / left shoulder  |

```ts
a11y.input.defineActions({
  lookRight: {
    label: "Look right",
    defaultKeys: ["ArrowRight", "GamepadAxis2+", "HeadYaw+"],
    axis: { name: "lookX", value: 1 },
  },
  // ...
});

// The player turns it on in the game's settings screen:
a11y.updateConfig({ input: { webcamHeadTrackingEnabled: true } });

// The settings screen shows how it is going, and offers one-click calibration:
const head = a11y.input.getHeadTracking();
statusText.textContent = MESSAGES[head.status];
preview.srcObject = head.stream; // a <video>; mirror it with CSS
centerButton.onclick = () => a11y.input.calibrateHead();
```

- **Like a stick:** `getAxis()` grows with how far the head has moved from its neutral pose (full at about 25° of turning, 18° up or down, 22° of tilt), with the player's `deadzone` and `sensitivity`; `isActive()` and `isTriggered()` count a movement as pressed past half-way. Head movements are remapped like any input: `captureKey()` resolves with one, `rebind()` replaces the action's head movements and leaves its keys and gamepad inputs alone, `getKeyLabel("HeadYaw+")` is "Turn head right".
- **Neutral pose:** the pose the player settles in when their face comes into view (a face that just appeared steers nothing for 0.4 s). `calibrateHead()` makes the current pose the neutral one: offer it as a button. While no face is in view the head counts as neutral, so nothing stays stuck.
- **Nothing is loaded until the player turns it on.** With `webcamHeadTrackingEnabled` off, no camera is asked for and not one byte of MediaPipe is downloaded. When the player turns it on, the browser asks for the camera first; only once it is granted are `@mediapipe/tasks-vision` (a dynamic `import()`, which bundlers put in a file of its own), its WebAssembly files and the face model downloaded. Turning it off stops the camera and frees the tracker. A player who leaves it on gets it started again on the next visit.
- **Privacy:** the video is processed in the browser, on the player's device. SuperAble never records it and never sends it anywhere. Say so next to the switch.
- **`getHeadTracking()`** is what the settings screen shows: `status`, `faceVisible`, `yaw` / `pitch` / `roll` from -1 to 1, and `stream` (the camera picture, for a preview). `subscribe()` listeners are called when the status changes and when the face goes out of view or comes back.

| `status`    | Meaning                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------- |
| `off`       | The setting is off                                                                             |
| `starting`  | Waiting for the camera permission, or downloading the tracker                                  |
| `on`        | Following the head (check `faceVisible`)                                                       |
| `denied`    | The player or the browser blocked the camera                                                   |
| `no-camera` | No camera, or the page may not use one (camera access needs HTTPS or localhost)                |
| `error`     | The tracker could not be downloaded or started (offline, blocked by a content security policy) |

After `denied`, `no-camera` or `error` the camera is closed; turning the setting off and on tries again.

- **Where the files come from:** `@mediapipe/tasks-vision` is a dependency of `superable`, pinned to the exact version it is tested with (1.5.0). By default its WebAssembly files come from jsDelivr (`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm`) and the face model from Google's public model storage (`https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`). To serve them yourself (offline games, a strict content security policy), copy `node_modules/@mediapipe/tasks-vision/wasm` and the model file to your server and pass their addresses:

```ts
const a11y = new SuperAble({
  renderer,
  scene,
  camera,
  headTracking: { wasmUrl: "/vendor/mediapipe/wasm", modelUrl: "/vendor/face_landmarker.task" },
});
```

- **How far it is tested:** unit tests with a simulated camera and tracker; the whole chain (camera, real MediaPipe library, real face model) on a recorded face in Chromium, where a 15° head tilt reads as 15°. Not yet tested by players on physical webcams, or in Firefox.

```ts
export interface ActionDefinition {
  /** Name for the game's controls screen (English: translate it if your game does). */
  label: string;
  /** Default keys as KeyboardEvent.code values, gamepad inputs and head movements (e.g., ["KeyW", "GamepadAxis1-", "HeadPitch+"]). */
  defaultKeys: ReadonlyArray<string>;
  /** The game wants this key held: the player may make it a toggle. */
  supportsToggle?: boolean | undefined;
  /** The game wants this key pressed again and again: the player may hold it instead. */
  supportsAntiMash?: boolean | undefined;
  /** Presses per second made while held with anti-mashing on (1 to 30, default 8). */
  mashRate?: number | undefined;
  /** Makes the action one direction of an axis, read with getAxis(name). */
  axis?: { readonly name: string; readonly value: -1 | 1 } | undefined;
  /** When the action can be used (e.g., "game", "menu"); without one it always works. */
  context?: string | undefined;
  /** `false` leaves the action out of getOnScreenActions() (default true). */
  onScreen?: boolean | undefined;
}

/** An action as a game's controls screen should show it (frozen). */
export interface ActionInfo {
  readonly id: string;
  readonly label: string;
  /** Keys that drive the action now. */
  readonly keys: ReadonlyArray<string>;
  readonly defaultKeys: ReadonlyArray<string>;
  readonly supportsToggle: boolean;
  /** Hold-to-toggle is on (the player's choice, or the One hand preset). */
  readonly toggle: boolean;
  readonly supportsAntiMash: boolean;
  /** Anti-mashing is on (the player's choice, or the One hand preset). */
  readonly antiMash: boolean;
  /** The context the action belongs to, or null when it always works. */
  readonly context: string | null;
  /** Offered on screen to one-switch and eye-gaze players. */
  readonly onScreen: boolean;
}

export interface OnScreenActions {
  /** The actions to show, in order. */
  readonly actions: ReadonlyArray<ActionInfo>;
  /** One-switch scanning: index of the action the switch does now; -1 when scanning is off. */
  readonly scanIndex: number;
  /** One-switch scanning: how long that action has been lit, 0 to 1. */
  readonly scanProgress: number;
}

export interface DwellState {
  /** The control the pointer rests on. */
  readonly target: Element;
  /** 0 to 1: at 1 SuperAble clicks the control. */
  readonly progress: number;
}

export type HeadTrackingStatus = "off" | "starting" | "on" | "denied" | "no-camera" | "error";

/** Webcam head-tracking as the game should show it (frozen). */
export interface HeadTrackingState {
  readonly status: HeadTrackingStatus;
  /** A face is in view right now. When false, the head counts as in its neutral pose. */
  readonly faceVisible: boolean;
  /** Turned right (positive) or left, from -1 to 1 of the full range, from the neutral pose. */
  readonly yaw: number;
  /** Up (positive) or down, from -1 to 1. */
  readonly pitch: number;
  /** Tilted towards the right shoulder (positive) or the left, from -1 to 1. */
  readonly roll: number;
  /** The camera picture, to show the player a preview (mirror it); null unless the camera is open. */
  readonly stream: MediaStream | null;
}

export interface HeadTrackingOptions {
  /** Folder serving the `wasm` files of `@mediapipe/tasks-vision`. Default: the jsDelivr CDN. */
  wasmUrl?: string | undefined;
  /** URL of MediaPipe's `face_landmarker.task` model. Default: Google's public model storage. */
  modelUrl?: string | undefined;
}

export interface InputModule {
  /** Registers the game's actions; SuperAble starts listening to the keyboard. Calling it again replaces them. */
  defineActions(actions: Readonly<Record<string, ActionDefinition>>): void;

  /** True while the action is on: its key is held, or it was toggled on. */
  isActive(action: string): boolean;

  /** True once per press (the first call after it); with anti-mashing, holding keeps producing presses. */
  isTriggered(action: string): boolean;

  /** Value of an axis in [-1, 1], from the actions that declare it. */
  getAxis(axis: string): number;

  /** `false` while the game takes no gameplay input (menus, pause): keys are released and ignored. */
  setEnabled(enabled: boolean): void;

  /** The actions in definition order, with current keys and options. */
  getActions(): ReadonlyArray<ActionInfo>;

  /** Says which part of the game the player is in; null (default) makes every action work. */
  setContext(context: string | null): void;

  /** Gives an action new keys, device by device; returns the ids of the actions that lost one of them. */
  rebind(action: string, keys: ReadonlyArray<string>): ReadonlyArray<string>;

  /** Puts the default keys back for one action, or for all. */
  resetBindings(action?: string): void;

  /** Resolves with the next key or gamepad input pressed, or null on Escape. */
  captureKey(): Promise<string | null>;

  /** A display name for a key or gamepad input, following the player's keyboard layout where known. */
  getKeyLabel(code: string): string;

  /** One click does the action: a short press, or on/off for held, mashed and axis actions. */
  activate(action: string): void;

  /** The actions to draw on screen (one-switch scanning, eye-gaze mode), or null. */
  getOnScreenActions(): OnScreenActions | null;

  /** False in eye-gaze mode: do not lock the pointer. */
  isPointerLockAllowed(): boolean;

  /** Eye-gaze mode: camera turn from the pointer's position, x and y from -1 to 1. */
  getEdgeLook(): { readonly x: number; readonly y: number };

  /** Eye-gaze mode: the control about to be clicked and its progress, or null. */
  getDwell(): DwellState | null;

  /** Webcam head-tracking: its state, for the game's settings screen. */
  getHeadTracking(): HeadTrackingState;

  /** Webcam head-tracking: the pose the player holds now becomes "looking straight ahead". */
  calibrateHead(): void;
}
```

---

### Visual Module (Milestone 4)

#### Visual Module (`a11y.visual`) and `a11y.render()`

The visual module changes the game's finished picture to the player's settings in `config.visual`: a colour filter for colour blindness, brightness, contrast, a flash limiter, and outlines around the objects the game tagged. It also tells the game when to skip camera shake. It is still headless: it adds nothing to the page, and the only thing it adds to the picture is the outlines the player asked for.

```ts
import type { Object3D, WebGLRenderer, WebGLRenderTarget } from "three";

/** What a tagged object is to the player; each role gets its own outline colour. */
export type VisualTagRole = "enemy" | "interactive" | "goal";

/** How the outlines around tagged objects look: the colours and the width are the game's choice. */
export interface OutlineStyle {
  /** Line colour for each role, as "#rrggbb". */
  readonly colors: Readonly<Record<VisualTagRole, string>>;
  /** Line width in CSS pixels (2 to 8). */
  readonly width: number;
}

/**
 * SuperAble's post-processing pass. It has the shape of a Three.js `Pass`
 * (`three/addons/postprocessing/Pass.js`), so an `EffectComposer` takes it as it is.
 */
export interface VisualPass {
  readonly isPass: boolean;
  /** True while a visual setting is on; SuperAble keeps it up to date. */
  enabled: boolean;
  needsSwap: boolean;
  clear: boolean;
  renderToScreen: boolean;
  setSize(width: number, height: number): void;
  render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
    deltaTime?: number,
    maskActive?: boolean
  ): void;
  dispose(): void;
}

export interface VisualModule {
  /**
   * Marks an object (and everything inside it) as an enemy, something to interact with, or a
   * goal: with `config.visual.highContrastOutline` on, it gets an outline in the role's colour.
   * Tagging it again changes its role.
   */
  tag(object: Object3D, role: VisualTagRole): void;

  /** Removes the mark. Call it when the object leaves the game for good. */
  untag(object: Object3D): void;

  /**
   * Applies the player's visual settings to what is on the canvas now. For games that draw
   * their frame in their own way (an effects library, several scenes or cameras): call it last,
   * in the same frame, in place of `SuperAble.render()`. Does nothing while the settings are off.
   */
  applyToCanvas(): void;

  /**
   * For games with their own Three.js `EffectComposer`: the passes to add to it, last, after
   * `OutputPass` (or after the gamma-correction pass of older set-ups). Always the same array.
   */
  getPasses(): ReadonlyArray<VisualPass>;

  /**
   * True when the player asked for less motion, in the game or in their system settings: skip
   * camera shake, screen bobbing and other large moving effects.
   */
  shouldReduceMotion(): boolean;

  /** The outline colours and width in use (frozen; the same object until they change). */
  getOutlineStyle(): OutlineStyle;

  /** Changes outline colours ("#rrggbb" or 0xrrggbb) and/or width; what is left out stays. */
  setOutlineStyle(style: {
    colors?: Partial<Record<VisualTagRole, string | number>> | undefined;
    width?: number | undefined;
  }): void;
}
```

**Three ways to use it.** The settings always apply to the finished picture. Pick the way that fits how the game draws:

1. _The game calls `renderer.render(scene, camera)` itself._ Call `a11y.render()` in its place. It makes that same call and then, only while a visual setting is on, takes the picture from the canvas and draws it back with the player's settings. With every visual setting off, `a11y.render()` is exactly `renderer.render(scene, camera)`.
2. _The game draws its frame in any other way_ (an `EffectComposer`, the `postprocessing` library, several scenes, split parts of the canvas). Keep that code, and call `a11y.visual.applyToCanvas()` after it, in the same frame:

   ```ts
   composer.render();
   a11y.visual.applyToCanvas();
   ```

3. _The game has a Three.js `EffectComposer` and wants no extra copy of the picture._ Add SuperAble's passes to it, last, and keep calling `composer.render()`:

   ```ts
   composer.addPass(new RenderPass(scene, camera));
   // ... the game's own passes (bloom and so on)
   composer.addPass(new OutputPass());
   for (const pass of a11y.visual.getPasses()) {
     composer.addPass(pass);
   }
   ```

   They come after `OutputPass` (after the gamma-correction pass in set-ups older than Three.js r153), because they work on the finished picture: tone mapped, in display colours. A composer without either of them needs way 2. `getPasses()` always returns the same array (one pass today). SuperAble sets each pass's `enabled`: it is `false` while no visual setting is on, and the composer then skips it. A pass that is not the last one says so once in the console.

When the game switches to another scene or camera, assign it: `a11y.scene = level2; a11y.camera = cutsceneCamera;`. `render()` draws them, and outlines and sound directions follow.

**What each setting does to the picture.**

| Setting               | Effect                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `colorblindMode`      | Moves the colour differences the player cannot see to where they can see them: red-green differences go to brightness and blue (`protanopia`, `deuteranopia`), blue-yellow differences go to red and green (`tritanopia`). Greys and white stay as they are. It does not give back missing colours: it makes colours that looked the same look different. |
| `brightness`          | Below 1: the whole picture is dimmed, white too. Above 1: dark areas are lifted, white stays white.                                                                                                                                                                                                                                                       |
| `contrast`            | Above 1: colours move away from middle grey. Below 1: towards it.                                                                                                                                                                                                                                                                                         |
| `antiFlashEnabled`    | Flash limiter (below).                                                                                                                                                                                                                                                                                                                                    |
| `highContrastOutline` | Outlines around tagged objects (below).                                                                                                                                                                                                                                                                                                                   |
| `reduceMotion`        | Changes no pixel: the game asks `shouldReduceMotion()` and skips its own moving effects.                                                                                                                                                                                                                                                                  |

They are applied in this order: colour filter, brightness, contrast, flash limiter, outlines. The outlines come last, so their colours are never filtered or dimmed. The colour filter uses the colour-blindness simulation of Machado, Oliveira and Fernandes (2009) and works in linear light.

**Flash limiter.** The screen is split into 16 × 9 regions, and the average brightness of each (relative luminance: 0 is black, 1 is white) is measured from every pixel of the finished picture. Three rules decide how much brighter a region may get:

- _How often:_ coming up after a fall costs 0.1, paid from a budget of 0.25 that regains 0.125 per second. Once paid, the rise may go on: a door that opens pays once, a strobe runs out of budget and is held at its dark level. Ripples of up to a tenth of the brightness (at most 0.04) are free, so a scrolling pattern is not taken for a flash.
- _How fast:_ a region rises by at most 5 per second (black to white in a fifth of a second), which leaves room for bright things that move into it, and the average of the whole screen by at most 1.5 per second, so a single white flash comes out as a mild one and a cut to a bright scene takes up to two thirds of a second.
- _Never held back:_ getting darker. Nothing is ever made brighter than the game drew it, and pixels that did not get brighter are left exactly as they are, so a flashing sign does not make the wall around it flicker. Things that move close to a strobe (about one or two regions around it) come out darker, so that they do not flicker with it.

Saturated red (red minus green minus blue, in linear light) has the same rules and a budget of its own, because WCAG counts a much smaller change of it as a flash.

Why these numbers: WCAG 2.3.1 counts a flash as a rise and a fall of 10% or more of full white, and allows at most three in any one second. Each such rise costs a region 0.1, and it can spend at most 0.25 + 0.125 = 0.375 in a second: the average of a region cannot flash more than three times. The limiter runs on real time, and remembers what was shown through stalls and changes of canvas size. A frame that took longer than a twentieth of a second lets no more light in than one of that length: below 20 frames per second the picture takes longer to get bright.

What it does not promise: it works on averages of regions (1/144 of the screen), so a pattern finer than that whose light and dark parts swap places without changing the average is not limited, and neither are many flashes that each stay small. It lowers the risk; it is not a certificate. Avoid flashes and strobes in the game itself, and test with a flash analysis tool.

**Outlines.** `tag(object, role)` tells SuperAble what matters in the scene. With `highContrastOutline` on, every tagged object that is in the scene and visible gets a line in its role's colour and, next to it, a thin edge that contrasts with the line (black next to light colours, white next to dark ones: at least 4.5:1), so the line shows on any background. The line is hidden where something solid is in front of the object; glass, smoke, wireframes, screen effects, sprites, backdrops drawn without depth and invisible helpers do not hide it. Invisible parts of a tagged object (a hitbox) get no line. A tag inside a tagged object wins for its part. Where two roles overlap, an enemy's line is drawn over the others, and an interactive object's over a goal's. The default colours are enemy `#d55e00`, interactive `#f0e442`, goal `#56b4e9`: three colours of the Okabe-Ito palette that stay apart for the common kinds of colour blindness and differ in lightness too. The default width is 3 CSS pixels. Both are the game's choice: `setOutlineStyle()` takes colours as `"#rrggbb"`, `"#rgb"` or `0xrrggbb` and a width, kept between 2 and 8 CSS pixels (thinner lines are easy to miss, thicker ones hide the game); a colour it cannot read is ignored with a console warning. `subscribe()` listeners are called when the style changes, so a legend on the game's settings screen can show `getOutlineStyle().colors`. `tag()` ignores an unknown role or something that is not a Three.js object, with a console warning. SuperAble keeps a tagged object until `untag()` or `dispose()`.

**Less motion.** `shouldReduceMotion()` is true when `config.visual.reduceMotion` is on or the player's system asks for reduced motion (`prefers-reduced-motion`, read each time, so a change while the game runs counts). `reduceMotion` also starts on when the system asks for it.

**Drawing hooks.** While the outlines are drawn, the `onBeforeRender` and `onAfterRender` of the game's objects are not called: they run once per frame, for the game's own draw.

**Cost.** While every visual setting is off, the pass is disabled, `a11y.render()` is one `renderer.render()` call, and nothing is created on the graphics card. With a setting on, the picture takes one extra full-screen draw. The flash limiter adds two full-screen draws and a few tiny ones. Outlines add one full-screen draw and, while a tagged object is on show, two draws of the scene without its shading (first what can hide a line, then what is tagged). `renderer.info` counts the game's own draws and these together.

**Limits.**

- `a11y.render()` and `applyToCanvas()` work on the canvas. If a render target of the game is active, they leave the picture alone, with one console warning. During a VR or AR session they leave the headset's picture alone. Three.js's built-in `renderer.setEffects()` is not supported: use an `EffectComposer`.
- The visual settings reach what the game draws with WebGL in its canvas, not HTML or video placed over it.
- The flash limiter needs a graphics card that can render to float textures (every WebGL 2 browser on desktop); without that it stays off, with one console warning.
- With the flash limiter on, the picture needs a few frames to get as bright as the game drew it (up to two thirds of a second after a cut to a bright scene). A game that draws only when something changes has to go on drawing for a second after a change.
- `a11y.render()` and `applyToCanvas()` work on what is on the canvas: with `preserveDrawingBuffer` and without clearing, a setting would be applied again to what it already changed, frame after frame. Clear the canvas, or use an `EffectComposer`.
- If the game creates the WebGL context itself with `{ alpha: false }`, `a11y.render()` and `applyToCanvas()` leave the picture alone, with one console warning. `getPasses()` works.
- Outlines are drawn for one camera (`a11y.camera`), in the part of the canvas the renderer's viewport is set to when `render()` or `applyToCanvas()` is called. In an `EffectComposer` they take the whole picture.
- Outlines follow an object's plain shape: sprites, points and fat lines (`Line2`) get none, a shape moved by a custom vertex shader is outlined where it would be without it, and a cut-out texture (`alphaTest`) is outlined as a whole.
- Tested on a real WebGL canvas in Chromium (software rendering), with the oldest Three.js the package accepts (r150) and the one it is developed with (r188). Not yet tested on physical graphics cards of different makers, in Firefox, with a flash analysis tool, or with players.

---

## 3. Architectural Constraints

- **Headless:** the SDK renders no UI. It adds no elements, styles, fonts or window listeners to the page; every visible piece of accessibility (settings screen, captions, radar) is drawn by the game from the public API, in the game's style.
- **Zero-Byte Lazy Loading:** `@mediapipe/tasks-vision` is imported in one place only (`sdk/src/input/webcam/loader.ts`), with a dynamic `import()` that runs only after the player turned `config.input.webcamHeadTrackingEnabled` on and the camera was granted. It stays external in the SDK bundle. While the setting is off, nothing of it is downloaded and the camera is never asked for.
- **Composable Visual Pipeline:** the visual module is one post-processing pass that works standalone (`a11y.render()`), on a frame the game drew in its own way (`a11y.visual.applyToCanvas()`) and inside a game's own `EffectComposer` (`a11y.visual.getPasses()`). It imports nothing from `three/addons`, and while every visual setting is off it is disabled and draws nothing.
- **No Demo Leakage:** the demo consumes `superable` purely as an external library. It builds its own settings screen, captions and radar with the public API, like any game, but never reimplements or polyfills SDK logic (rules, ranges, presets, timing, directions, saving).
