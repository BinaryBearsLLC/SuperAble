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

| Preset             | Key Settings Applied                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `oneHand`          | Changes no stored value: while on, hold-to-toggle and anti-mashing are on for every action that supports them |
| `lowVision`        | Sets `uiScale: 1.5`, `readableFont: true`, `highContrastOutline: true`, increases `contrast`                  |
| `photosensitivity` | Enables `antiFlashEnabled: true`, `reduceMotion: true`, moderates `brightness`                                |
| `noAudio`          | Enables `soundRadarEnabled: true`, `captionsEnabled: true`                                                    |

**Availability:** a preset is available only once the SDK delivers what its description promises: `photosensitivity` from Milestone 4. Until then the SDK keeps it off: `togglePreset()` and `updateConfig({ presets })` leave it off and log a console warning, and one saved as on by an older version is turned off when the settings load. `getPresets()` reports `available: false`, so the game shows it as "Coming soon" (disabled), never as a working option. `oneHand` is available since Milestone 3A; it works through the input module, so offer it only if the game uses `input.defineActions()` (the player's own choice for one action, in `input.holdToToggle` / `input.antiMashing`, always wins over the preset). `lowVision` is available, and its description only promises what works today (bigger text and captions, readable font); its `contrast` and `highContrastOutline` values take effect with Milestone 4.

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

`SuperAbleOptions`, `A11yConfig`, `A11yPresetsConfig`, `A11yUiConfig`, `A11yPaceAudioConfig`, `A11yInputConfig`, `A11yVisualConfig`, `PresetId`, `PresetInfo`, `ColorblindMode`, `ConfigListener`, `DeepPartial`, `DeepReadonly`, `PaceModule`, `AudioModule`, `AudioChannel`, `AudioCueCategory`, `AudioCueOptions`, `ActiveCue`, `CueDirectionWord`, `InputModule`, `ActionDefinition`, `ActionInfo`, `OnScreenActions`, `DwellState`, `HeadTrackingState`, `HeadTrackingStatus`, `HeadTrackingOptions`.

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
  /** The camera the player looks through: sound directions are measured from it. */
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
  readonly scene: Scene;
  readonly camera: Camera;
  /** Slow motion and global pause (Milestone 2). */
  readonly pace: PaceModule;
  /** Volume channels and sound cues for captions and radar (Milestone 2). */
  readonly audio: AudioModule;
  /** Game actions on keyboard and gamepad: remapping, hold-to-toggle, anti-mashing, one-switch, eye gaze, webcam head-tracking (Milestones 3A–3C). */
  readonly input: InputModule;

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

  /** Stops the SDK: forgets active cues and its listeners. Settings stay saved (from Milestone 4: also GPU resources). */
  dispose(): void;

  // Planned, not implemented yet:
  // readonly visual: VisualModule; // Milestone 4
  // render(): void;                // Milestone 4: renders through the visual pipeline (standalone mode)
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
- **`isTriggered()`** is true once per press, on the first call after it; read it once per frame. A press nobody read within 500 ms is dropped, so a key pressed while the game was not reading input never fires late.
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
- **One-switch scanning** (`config.input.oneSwitchEnabled`): the actions light up one after the other, each for `oneSwitchIntervalMs` (500 to 3000); `scanIndex` is the lit one and `scanProgress` (0 to 1) how long it has been lit. When the player presses the switch, SuperAble activates the lit action, which stays lit for one more turn (so it can be repeated). The switch is Space, Enter, the gamepad's bottom button (`GamepadButton0`) or a click on the game canvas, the things switch interfaces send; while scanning, those keys do not do their own action. The scan starts again from the first action when the context changes.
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

### Module APIs (Planned: Milestone 4, not implemented yet)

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

- **Headless:** the SDK renders no UI. It adds no elements, styles, fonts or window listeners to the page; every visible piece of accessibility (settings screen, captions, radar) is drawn by the game from the public API, in the game's style.
- **Zero-Byte Lazy Loading:** `@mediapipe/tasks-vision` is imported in one place only (`sdk/src/input/webcam/loader.ts`), with a dynamic `import()` that runs only after the player turned `config.input.webcamHeadTrackingEnabled` on and the camera was granted. It stays external in the SDK bundle. While the setting is off, nothing of it is downloaded and the camera is never asked for.
- **No Demo Leakage:** the demo consumes `superable` purely as an external library. It builds its own settings screen, captions and radar with the public API, like any game, but never reimplements or polyfills SDK logic (rules, ranges, presets, timing, directions, saving).
