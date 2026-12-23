# SuperAble Technical Specification (`v0.1`)

This document defines the reactive configuration schema and public TypeScript API of the `superable` SDK. Every module in `sdk/` implements a slice of this specification.

**SuperAble is headless.** It draws nothing and adds nothing to the page: no menu, no button, no captions, no styles, no fonts. It holds the player's accessibility settings, the accessibility rules (ranges, presets, timing, directions, saving) and the data a game needs to show them. The game builds its own settings screen (in its onboarding, its Options menu, wherever it wants), and draws its own captions and markers, in its own style, from this API. The demo (`demo/src/settings.ts`, `demo/src/cue-view.ts`) shows one way to do it.

---

## 1. Configuration Schema (`A11yConfig`)

All user preferences live in a single reactive `A11yConfig` store and are automatically persisted to `localStorage` under the key:

```text
superable_config_v1
```

A game that shares its web address with other games (`example.com/one`, `example.com/two`) gives a key of its own with the `storageKey` option: otherwise they share the settings, the player's keys included.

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
    /** Sensitivity of sticks, head movements, looking around and the edge look (0.2 to 2.5). */
    sensitivity: number;
    /** Enable One-Switch automatic action scanning bar. */
    oneSwitchEnabled: boolean;
    /** Scanning highlight interval in milliseconds (500 to 10000). */
    oneSwitchIntervalMs: number;
    /** What the player's switch sends (default Space, Enter, GamepadButton0); never empty. */
    switchKeys: string[];
    /** Enable Eye-Gaze / No-Pointer-Lock mode with edge look and dwell clicking. */
    eyeGazeMode: boolean;
    /** Dwell-to-click confirmation duration in milliseconds (300 to 3000). */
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
    /** Less motion: the game skips camera shake and the like (`visual.shouldReduceMotion()`). Follows the player's system until they choose. */
    reduceMotion: boolean;
  };
}
```

### Default Presets Mapping

| Preset             | Key Settings Applied                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| `oneHand`          | While on, hold-to-toggle and anti-mashing are on for every action that supports them                           |
| `lowVision`        | Sets `uiScale` to at least 1.5, `readableFont: true`, `highContrastOutline: true`, `contrast` to at least 1.25 |
| `photosensitivity` | Sets `antiFlashEnabled: true`, `reduceMotion: true`, `brightness` to at most 0.9                               |
| `noAudio`          | Enables `soundRadarEnabled: true`, `captionsEnabled: true`                                                     |

**Availability:** every preset is available in this version: `getPresets()` reports `available: true` for all four. The field stays in the API for presets whose features are not built yet. Such a preset is kept off (`togglePreset()` and `updateConfig({ presets })` leave it off and log a console warning, and one saved as on by an older version is turned off when the settings load), and the game shows it as "Coming soon" (disabled), never as a working option.

**What a preset needs from the game:** `oneHand` works through the input module, so offer it only if the game uses `input.defineActions()` (what the player turns off for one action while the preset is on stays off; what was off from before, in `input.holdToToggle` / `input.antiMashing`, is on with the preset and off again after it). The picture settings of `lowVision` and `photosensitivity` (contrast, outlines, brightness, flash limiter) reach the screen only if the game draws through `a11y.render()`, `visual.applyToCanvas()` or `visual.getPasses()`; outlines appear on the objects the game tagged; less motion is the game's part (`visual.shouldReduceMotion()`).

Disabling a preset restores the values it replaced, except settings the user changed while it was on (their newer choice wins). The values to restore are persisted with the config (in a `_presetBackups` field of the same `localStorage` entry), so this also works after a reload.

### Update Semantics

- `updateConfig(patch)` deep-merges `patch` into the current settings; out-of-range values are clamped and invalid values ignored.
- Map fields (`keyBindings`, `holdToToggle`, `antiMashing`) merge key by key; setting a key to `undefined` removes it.
- A setting or section that does not exist is ignored, with one console warning per name.
- `visual.reduceMotion` follows `prefers-reduced-motion`, also when it changes while the game runs (listeners are called), until the player sets it with `updateConfig()`. From then on their choice counts and is saved, also when it is the value it had; `resetConfig()` goes back to following the system.
- `resetConfig()` puts every setting back to its default, except `paceAudio.paused`: a reset from the pause menu does not start the game behind it.
- Listeners are called when a setting changed, not when an update left everything as it was. When a listener changes a setting itself, the others are told the newest settings only.
- Preset flags in `patch.presets` apply the full preset (same as `togglePreset`), then the other fields of the same patch are applied on top.
- Config snapshots (`getConfig()`, `subscribe` listeners) are deep-frozen and typed `DeepReadonly<A11yConfig>`; the same object is returned until the next change, so reading it every frame costs nothing.

---

## 2. Public SDK API (`SuperAble`)

### Package Entry & Public Exports

```ts
import { SuperAble } from "superable"; // ESM only; `three` (>=0.150) is a peer dependency
```

The package exposes exactly one runtime export, `SuperAble`, plus these types:

`SuperAbleOptions`, `A11yConfig`, `A11yPresetsConfig`, `A11yUiConfig`, `A11yPaceAudioConfig`, `A11yInputConfig`, `A11yVisualConfig`, `PresetId`, `PresetInfo`, `ColorblindMode`, `ConfigListener`, `DeepPartial`, `DeepReadonly`, `PaceModule`, `AudioModule`, `AudioChannel`, `AudioCueCategory`, `AudioCueOptions`, `ActiveCue`, `CueDirectionWord`, `InputModule`, `ActionDefinition`, `ActionInfo`, `OnScreenActions`, `DwellState`, `HeadTrackingState`, `HeadTrackingStatus`, `HeadTrackingOptions`, `VisualModule`, `VisualPass`, `VisualTagRole`, `OutlineStyle`, `CanvasArea`, `SettingRange`, `SettingRanges`.

The package also ships its guides: `llms.txt` and the agent skill `skills/superable` (`SKILL.md`, `retrofit.md`, `react-three-fiber.md` and `a11yBridge.ts`, a file to copy into an existing game).

The types are defined, with their documentation, in [`sdk/src/index.ts`](../sdk/src/index.ts), [`core/types.ts`](../sdk/src/core/types.ts), [`input/types.ts`](../sdk/src/input/types.ts), [`pace-audio/types.ts`](../sdk/src/pace-audio/types.ts) and [`visual/types.ts`](../sdk/src/visual/types.ts). This document says how they behave.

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
  renderer?: WebGLRenderer | undefined;
  scene?: Scene | undefined;
  /** The camera the player looks through: sound directions and outlines are measured from it. */
  camera?: Camera | undefined;
  /** Log SDK lifecycle messages to the console (default false: the SDK is silent). */
  debug?: boolean | undefined;
  /** The `localStorage` key of the settings (default "superable_config_v1"). */
  storageKey?: string | undefined;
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
  /** Null until the game gives one (constructor or attach). */
  readonly renderer: WebGLRenderer | null;
  /** The scene and camera in use: assign others when the game switches. */
  scene: Scene | null;
  camera: Camera | null;
  /** The player's character, in a game seen from outside: sound directions are measured from it. */
  listener: Object3D | null;
  /** Slow motion and global pause (Milestone 2). */
  readonly pace: PaceModule;
  /** Volume channels and sound cues for captions and radar (Milestone 2). */
  readonly audio: AudioModule;
  /** Game actions on keyboard and gamepad: remapping, hold-to-toggle, anti-mashing, one-switch, eye gaze, webcam head-tracking (Milestones 3A–3C). */
  readonly input: InputModule;
  /** Colour filter, brightness, contrast, flash limiter, outlines, reduced motion (Milestone 4). */
  readonly visual: VisualModule;

  constructor(options?: SuperAbleOptions);
  /** Gives the renderer, scene and camera later, or new ones; what is left out stays. */
  attach(view: { renderer?: WebGLRenderer; scene?: Scene; camera?: Camera }): void;

  // Settings (Milestone 1): everything a game's own settings screen needs.
  getConfig(): DeepReadonly<A11yConfig>;
  updateConfig(patch: DeepPartial<A11yConfig>): void;
  togglePreset(presetId: PresetId, force?: boolean): void;
  /** The presets in display order, with name, description and availability (frozen). */
  getPresets(): ReadonlyArray<PresetInfo>;
  /** Min, max and step of every numeric setting (frozen), for sliders and steppers. */
  getRanges(): SettingRanges;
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

**Before the game can draw:** `new SuperAble()` needs nothing. Settings, input, tags and sounds work at once; `render()` and `applyToCanvas()` need the renderer, scene and camera (`attach()`), and say so once in the console. It can also be created where there is no page (server-side rendering).

**Single instance:** only one `SuperAble` may be active per page. Creating a second one disposes the previous instance and logs a warning (keeps hot-reload safe; never two settings stores).

**The game's settings screen:** build it from `getPresets()` (show `available: false` as disabled "Coming soon"), read values from `getConfig()`, write them with `updateConfig()` / `togglePreset()`, and keep the controls in sync with `subscribe()` (a preset changes several settings at once). The SDK checks every value (ranges, invalid values, unavailable presets) and saves it. Where the screen lives, how it opens (key, button, pause menu, onboarding) and how it looks are the game's choice; apply `ui.uiScale` and `ui.readableFont` to the game's own text.

---

### Pace & Audio Modules (Milestone 2)

#### Pace Module (`a11y.pace`)

Integration: run the game simulation on `a11y.pace.getDelta(rawDelta)` instead of the raw frame delta. The player picks the speed (25–100%) and can pause, from the game's settings screen.

- `getDelta(rawDelta)` scales the frame's time; 0 while paused. A game that limits long frames does that first (`getDelta(Math.min(raw, 0.05))`): the other way round, slow motion is lost in long frames.
- `getSpeed()` is the same as a number (0 while paused), for what takes a speed: a tween library, a sound's playback rate.
- `isPaused()`, `togglePause()`, `setPaused(paused)`. A game with a pause of its own calls `setPaused()` when that changes, so that captions wait. The pause is not restored after a reload.

#### Audio Module (`a11y.audio`)

Integration: call `emitCue()` whenever the game plays a meaningful sound, multiply the game's own gains by `getGain(channel)` (separate channels for effects, music and voices, as the guidelines ask, so dialogue can stay audible over the rest), and every frame draw `getCues()` in the game's own style. SuperAble decides which cues are active, for how long, and where each comes from compared with the camera; the game decides how they look and where on screen.

- A cue is kept only while the player has captions or the sound radar on (the `noAudio` preset turns on both); otherwise `emitCue()` ignores it and `getCues()` is empty. Each `ActiveCue` says what the player wants: `caption` (show it as text) and `radar` (show where it comes from).
- `source` says who makes the sound. The same sound (label, speaker, category) from another source is another cue; from the same source it starts the cue again, with the same `id` and place in the list. A Three.js object as `source` also gives the position and is followed while it moves. Without a `source`, the same sound from within 30° of the cue's direction counts as the same, from elsewhere as a new one.
- A sound without a place (music, a narrator, the player's own gun) has neither `position` nor an object as `source`: `position` and `direction` are `null` and `radar` is false.
- When several cues have the same text and the same direction word, only one has `caption`, the one that has had it longest: enemies ahead and behind make two lines, three of them ahead make one. When a source turns to where another one with the same text already is, its own line goes, but not before it has been there for a second (or its cue ends). Show the word with the text.
- `direction.angle` is in radians (0 ahead, +π/2 right, ±π behind, −π/2 left); `direction.word` is the same in one word: `ahead` within 30°, `behind` beyond 150°, otherwise `left` or `right`. A cue keeps its word until it is 5° past the border, so that the word does not flicker. `direction` is `null` when the sound is on the camera. It is measured from the camera's last rendered view, so call `getCues()` after `renderer.render()`. It is measured over the ground, turned like the camera, and height does not count: an enemy behind stays `behind` while the player looks at the floor. Up is the camera's `up`. A camera that banks or turns over (a plane, a spaceship) has no ground: there the direction is the one in the view. With `a11y.listener` set (a character seen from outside or from above), it is measured from that object: `ahead` is up the screen and `right` is right on the screen, also for a camera straight above. An orthographic camera that looks along the ground shows a 2D game: `ahead` is up the screen there too, whatever layers the sprites are on. So it is with a perspective camera when the sound and the listener are at exactly the same depth in the world (all at `z = 0`), also while the camera turns by up to 18° to follow or shake; if they are not, or the camera turns more, give the listener an `up` that points at the camera (`0, 0, 1`). In a 3D game that rule can only meet a sound in exactly the same row of a grid as the listener, higher or lower, with the camera square to the row: its marker is then drawn as in a 2D game. In a world where z is up, set `Object3D.DEFAULT_UP` (or the listener's `up`), not only the camera's: with the camera's alone, a level camera looks the same as one above a map with +z up the screen, and is taken for it.
- Each cue lasts `durationMs` (default 4000 ms; set it e.g. from the length of the line: `1500 + line.length * 60`). `ageMs` only grows while the game is not paused (`pace.isPaused()`), so a paused player never misses a caption; slow motion does not change it. Expired cues are dropped; `clearCues()` drops all of them (a restart, another level), `clearCues(source)` those of one source (an enemy that died, or whose object goes back to a pool).
- At most 32 cues are kept; the oldest goes first. Invalid cues (empty label, position not finite, unknown category) are ignored, with one console warning per kind of mistake, also while captions and radar are off.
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

---

### Input Module (Milestones 3A–3C)

#### Input Module (`a11y.input`)

Integration: tell SuperAble the game's actions once (`defineActions`), then ask for actions instead of keys in the game loop. SuperAble listens to the keyboard (only from `defineActions` on; `dispose()` removes the listeners) and to the mouse buttons (only if an action uses one), reads gamepads (only when the game asks for input, and only if an action uses one) and applies what the player chose: other keys, hold-to-toggle, anti-mashing, dead zone, sensitivity, one-switch scanning, eye-gaze mode. The game builds its own controls screen from `getActions()` and its own on-screen buttons from `getOnScreenActions()`.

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

- **Keys** are `KeyboardEvent.code` values (a position on the keyboard, the same on every layout). A name that no key, button or movement has (`"w"`, `"Mouse0"`) gives one console warning. An action's keys are the player's (`config.input.keyBindings[action]`) or else its `defaultKeys`.
- **Mouse buttons** go in the same list: `MouseButton0` left, `1` middle, `2` right, `3` back, `4` forward. They count for the same device as the keyboard when keys are changed. A left click on a control of the page is for that control, unless the pointer is locked. The browser's own use of a button that drives an action (context menu, page back) is stopped. Touch does not count.
- **Scrolling:** a key that drives an action does not scroll the page (Space, arrows, Page Up/Down, Home, End) or open the browser's search bar, and Tab does not move the focus away from the game. With Ctrl, Alt or Meta it stays the browser's, and so does Tab in a menu opened with `setMenu()` and wherever the focus is on something else than the game (a button, a dialog).
- **Hold-to-toggle** (actions with `supportsToggle`): one press turns the action on, the next turns it off; `isActive()` reports the switch. Sticks and head movements are never toggles: they work as they are pushed. `release(action?)` switches off what the player left on, when the game ends it. Show the switched-on state on screen (the demo shows "Sprint on").
- **Anti-mashing** (actions with `supportsAntiMash`): while the key is held, `isTriggered()` keeps returning presses, `mashRate` per second (default 8), so holding replaces rapid pressing.
- Both are on when the player chose so for that action (`config.input.holdToToggle[action]` / `antiMashing[action]`), or else while the `oneHand` preset is on. `getActions()` and `getAction(id)` give the result (`toggle`, `antiMash`): read it there, not from the config.
- **`isTriggered()`** is true once per press, on the first call after it; read it once per frame. Presses between two reads count as one, except for actions with `supportsAntiMash`: those give every press, one per call (up to 5 wait), so `while (isTriggered(...))` counts them on a slow computer too. A press nobody read is dropped after 500 ms and three frames of the page, so a key pressed while the game was not reading input never fires late, and a slow frame does not lose one.
- **Keys that belong to the page:** a key typed in a text field (`input`, `textarea`, `contenteditable`) or a list (`select`, except Escape), the arrow keys, Home, End, Page Up and Page Down on a slider or radio button, and Space or Enter on any control or link never drive actions. Other keys do, whatever has the focus: Escape closes a settings screen also from a slider. Key releases always count, and everything is released when the window loses focus, so no key stays stuck.
- **Remapping:** `captureKey()` waits for the player's next key, gamepad input or head movement, and mouse button if an action of the game has one (it reaches neither the game nor the page; Escape, `cancelCapture()`, `setContext()` and `dispose()` resolve `null`, and so does the switch of a player with one switch, who has nothing else to leave the prompt with; a left click on a control of the page works that control), `rebind(action, keys)` stores it, device by device: a new keyboard key replaces the action's keyboard keys and leaves its gamepad inputs alone, and the other way round; an empty list removes every key. A key drives one action at a time: other actions that can be used in the same context lose it and their ids are returned, so the game can tell the player. `resetBindings()` puts all the defaults back; `resetBindings(action)` those of one action, and returns the ids of the actions that lose a key to it because the player had given it to them. `getKeyLabel(code)` names a key or gamepad input for display, following the player's keyboard layout where the browser knows it (Chrome, Edge); `subscribe()` listeners are called again once it is known.
- **Contexts:** give actions a `context` (e.g. `"game"`, `"menu"`, or several: `["game", "paused"]`) and call `setContext()` when the game changes state: only the actions of the current context, and those without one, work, so the same key or button can do one thing in the menu and another in the game (Start: play / pause). Until `setContext()` is called, every action works. Toggles and on-screen buttons that are on stay on if their action works in the new context too. The others go off, and are on again when the player comes straight back (after a pause), unless the game called `release()` or the player turned the option off meanwhile. An on-screen button that is mashed goes off for good: it would press by itself on the next screen. A key that is still down counts as held for the actions of the new context, but not as a new press, so walking goes on after a pause. `setEnabled(false)` and `true` do the same, and keep toggles.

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
- **Sensitivity** (`config.input.sensitivity`, 0.2 to 2.5) is part of what `getAxis()` gives. An axis defined with `look: true` (turning the camera, moving a cursor) is multiplied by it, with keys too: at 0.5 the camera turns at half the game's speed, at 2 twice as fast, so the value can go beyond 1. For every other axis it is about how far a stick or the head has to move: above 1, a small push is enough for full speed (limited reach or strength); below 1, a small push does less. Pushed all the way they still give 1, so that nobody walks slower or faster than the game allows, and keys always give 1. Use the same value for the game's own mouse look (e.g. `PointerLockControls.pointerSpeed`).
- `getAxis()` is analog with a stick (pushed halfway: about 0.5). `isActive()` / `isTriggered()` treat a stick direction as pressed from half its travel, and as released only once it clearly returns, so a tremor near the limit does not press again and again.
- There is no per-frame update call: SuperAble reads the gamepads when the game asks (`isActive`, `isTriggered`, `getAxis`, `getOnScreenActions`), at most once per millisecond.

**On-screen actions and one-switch scanning (Milestone 3B).** Players who cannot press the keys need the actions on screen. `getOnScreenActions()` returns them (the actions usable now, minus those defined with `onScreen: false`, or with a function that says no at the moment: `onScreen: () => isNearDoor`; one that is switched on stays, so that the player can switch it off) while one-switch scanning or eye-gaze mode is on, else `null`. The list is empty while a menu is open (`setMenu`) or input is off. The game draws them as its own buttons, shows what is on with `isActive()`, and calls `activate(action)` when one is clicked.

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
- **One-switch scanning** (`config.input.oneSwitchEnabled`): the actions light up one after the other, each for `oneSwitchIntervalMs` (500 to 10000); `scanIndex` is the lit one and `scanProgress` (0 to 1) how long it has been lit. When the player presses the switch, SuperAble activates the action that was lit on screen at that moment, even if the game stutters; it stays lit for one more turn (so it can be repeated). The switch is what `config.input.switchKeys` lists (by default Space, Enter and the gamepad's bottom button, the things switch interfaces send) or a click on the game canvas, which the game itself does not receive; while there is something to scan, those keys do nothing else, whatever has the focus. The scan starts again from the first action when the context changes.
- For the whole game to be playable with one switch, give starting and leaving the game an action too (e.g. `play` in a `"menu"` context, `pause` in `"game"`).

**Menus without a mouse.** `setMenu(element)` tells SuperAble which menu of the game is open, `setMenu(null)` that none is. While one is open:

- **Gamepad:** the D-pad and the left stick move from control to control in the order of the Tab key (one stop per group of radio buttons, none in text fields) and repeat while held; left and right change a slider, a list or a radio group, and are what the player sees in a right-to-left language too; a custom control (`role="slider"`, `"tab"`, `"radio"`) gets the arrow key that a keyboard would send; the bottom button presses. These inputs drive no action meanwhile.
- **One switch:** the controls light up one after the other; the switch presses the lit one. A list or radio group goes one step on, and starts over after the last. A slider goes a tenth up (or its own step, if that is more; 1 when it has none, as in browsers), and turns round at its end: starting over would make a volume mute. When the scan has moved on and comes back, it goes up again. A game may draw its menu again after a change, or call `setMenu()` again within a second of it: if the same control (tag, type, role, `id`, `name`) is in the same place, the player goes on from there, the same way. Any other screen starts at its first control. The gamepad's bottom button does the same. `getMenuScan()` gives the lit control and the progress, for the game to draw. A click next to the controls counts as the switch. The scan stands still while `captureKey()` waits.
- A held Enter presses a button once, not again and again as browsers do: a slow finger does not go through one screen after the other, and the press that closes a menu does not open it again. Text fields keep it.
- SuperAble moves the keyboard focus (with the browser's focus ring asked for), so the menu's own focus style shows where the player is. Controls that are hidden, disabled or in a closed `<details>` are left out. A menu drawn in the canvas has no controls to visit: give it actions in a context of its own.

**Eye-gaze mode (Milestone 3B).** Eye trackers and head mice move the system pointer, so a game that locks the pointer shuts them out. With `config.input.eyeGazeMode` on:

- `isPointerLockAllowed()` is false: do not call `requestPointerLock()` (or `PointerLockControls.lock()`).
- `getEdgeLook()` gives the camera turn from the pointer's position: zero in the middle of the game canvas, growing to 1 in the outer 20% of each side, times the player's `sensitivity`. It is zero while the pointer is over the game's own buttons (anything that is not the canvas itself: give decorative overlays `pointer-events: none`), outside the page, and when the mode is off.
- **Dwell click:** when the pointer rests on a control for `config.input.dwellTimeMs` (300 to 3000), SuperAble clicks it once; the pointer has to leave it before it can be clicked again. Controls are real controls: `button`, `a[href]`, `summary`, `input`, `select`, `textarea`, `label`, and elements with the roles button, switch, checkbox, radio, tab, menuitem, link or option; disabled ones are skipped. A control inside a `label` counts as its label; text fields get focus instead of a click, a slider goes to where the pointer rests (again when it moves along), and a `select` to its next choice. `getDwell()` gives the control and the progress (0 to 1) so the game can draw it. A real click cancels the pending dwell.
- **Lists that scroll:** eye trackers cannot turn a mouse wheel. A pointer that rests in the outer 20% (at most 120 px) of a scrolling element, at its top or bottom, scrolls it, faster towards the edge, and nothing is clicked meanwhile. At the end of the list its last controls can be clicked there. A control that does not move with the list (`position: sticky` or `fixed`, such as a "Close" button) is clicked as ever. A list with snap points goes from one to the next at the same pace. A list that no longer moves although it says it could (`column-reverse`) counts as at its end after a few seconds at most. The page itself scrolls in the same way, unless the game hides what is outside the window (`overflow: hidden`).
- **The game stays on the screen:** a pointer on the canvas, or on what is drawn over it, scrolls the page (or another box around the game) only as far as a part of the canvas is still outside the window: the whole game comes into view, and then stays. The same holds for the open menu (`setMenu()`) with the pointer on it: a menu longer than the window scrolls to its top and its end, and no further. The panel under the pointer and rows that go on below their box count with it when they stick out of the element that the game named; what the menu keeps elsewhere (`position: absolute` outside the window) does not. A canvas with `position: fixed` stays anyway, so the page over it scrolls freely.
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

- **How far it is tested:** unit tests with a simulated camera and tracker; the whole chain (camera, real MediaPipe library, real face model) on a recorded face in Chromium, where a 15° head tilt reads as 15°. The demo's tests of loading, switching on and off and the camera (a fake one) also pass in Firefox; the recorded face was not tried there. Not yet tested by players on physical webcams.

---

### Visual Module (Milestone 4)

#### Visual Module (`a11y.visual`) and `a11y.render()`

The visual module changes the game's finished picture to the player's settings in `config.visual`: a colour filter for colour blindness, brightness, contrast, a flash limiter, and outlines around the objects the game tagged. It also tells the game when to skip camera shake. It is still headless: it adds nothing to the page, and the only thing it adds to the picture is the outlines the player asked for.

**Three ways to use it.** The settings always apply to the finished picture. Pick the way that fits how the game draws:

1. _The game calls `renderer.render(scene, camera)` itself._ Call `a11y.render()` in its place. It makes that same call and then, only while a visual setting is on, takes the picture from the canvas and draws it back with the player's settings. With every visual setting off, `a11y.render()` is exactly `renderer.render(scene, camera)`.
2. _The game draws its frame in any other way_ (an `EffectComposer`, the `postprocessing` library, several scenes, split parts of the canvas). Keep that code, and call `a11y.visual.applyToCanvas()` after it, in the same frame:

   ```ts
   composer.render();
   a11y.visual.applyToCanvas();
   ```

   `applyToCanvas({ insets })` names the areas where the game drew something else over the main view, such as a minimap (`x`, `y`, `width`, `height` in CSS pixels from the bottom left corner, as for `renderer.setViewport()`): no outline of the main view is drawn there.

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

When the game switches to another scene or camera, assign it (`a11y.scene = level2; a11y.camera = cutsceneCamera;`) or call `attach()`. `render()` draws them, and outlines and sound directions follow.

**What each setting does to the picture.**

| Setting               | Effect                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `colorblindMode`      | Moves the colour differences the player cannot see to where they can see them: red-green differences go to brightness and blue (`protanopia`, `deuteranopia`), blue-yellow differences go to red and green (`tritanopia`). Greys and white stay as they are. It does not give back missing colours: it makes colours that looked the same look different. |
| `brightness`          | Below 1: the whole picture is dimmed, white too. Above 1: dark areas are lifted, white stays white.                                                                                                                                                                                                                                                       |
| `contrast`            | Above 1: colours move away from middle grey, along a curve that ends in black and white, so that dark places keep their detail. Below 1: towards it.                                                                                                                                                                                                      |
| `antiFlashEnabled`    | Flash limiter (below).                                                                                                                                                                                                                                                                                                                                    |
| `highContrastOutline` | Outlines around tagged objects (below).                                                                                                                                                                                                                                                                                                                   |
| `reduceMotion`        | Changes no pixel: the game asks `shouldReduceMotion()` and skips its own moving effects.                                                                                                                                                                                                                                                                  |

They are applied in this order: colour filter, brightness, contrast, flash limiter, outlines. The outlines come last, so their colours are never filtered or dimmed. The colour filter uses the colour-blindness simulation of Machado, Oliveira and Fernandes (2009) and works in linear light.

**Flash limiter.** The screen is split into 16 × 9 regions, and the average brightness of each (relative luminance: 0 is black, 1 is white) is measured from every pixel of the finished picture. Three rules decide how much brighter a region may get:

- _How often:_ coming up after a fall costs 0.1, paid from a budget of 0.25 that regains 0.125 per second. Once paid, the rise may go on: a door that opens pays once, a strobe runs out of budget and is held at its dark level. Ripples of up to a tenth of the brightness (at most 0.04) are free, so a scrolling pattern is not taken for a flash.
- _How fast:_ a region rises by at most 5 per second (black to white in a fifth of a second), which leaves room for bright things that move into it, and the average of the whole screen by at most 1.5 per second, so a single white flash comes out as a mild one and a cut to a bright scene takes up to two thirds of a second.
- _Never held back:_ getting darker. Nothing is ever made brighter than the game drew it, and pixels that did not get brighter are left exactly as they are, so a flashing sign does not make the wall around it flicker. Things that move close to a strobe (about one or two regions around it) come out darker, so that they do not flicker with it.

Saturated red (red minus green minus blue, in linear light) has the same rules and a budget of its own, because WCAG counts a much smaller change of it as a flash. Red that may not show yet is faded towards a grey of the same brightness, not darkened, so a red flash does not become a dark blink.

Why these numbers: WCAG 2.3.1 counts a flash as a rise and a fall of 10% or more of full white, and allows at most three in any one second. Each such rise costs a region 0.1, and it can spend at most 0.25 + 0.125 = 0.375 in a second: the average of a region cannot flash more than three times. The limiter runs on real time, and remembers what was shown through stalls and changes of canvas size. A frame that took longer than a twentieth of a second lets no more light in than one of that length: below 20 frames per second the picture takes longer to get bright.

What it does not promise: it works on averages of regions (1/144 of the screen), so a pattern finer than that whose light and dark parts swap places without changing the average is not limited, and neither are many flashes that each stay small. It lowers the risk; it is not a certificate. Avoid flashes and strobes in the game itself, and test with a flash analysis tool.

**Outlines.** `tag(object, role)` tells SuperAble what matters in the scene. With `highContrastOutline` on, every tagged object that is in the scene and visible gets a line in its role's colour and, next to it, a thin edge that contrasts with the line (black next to light colours, white next to dark ones: at least 4.5:1), so the line shows on any background. The line is hidden where something solid is in front of the object, tagged or not; the holes of a cut-out material (`alphaTest`, `alphaHash`), glass, smoke, wireframes, screen effects, sprites, backdrops drawn without depth and invisible helpers do not hide it. Invisible parts of a tagged object (a hitbox) get no line. A tag inside a tagged object wins for its part. Where two roles overlap, an enemy's line is drawn over the others, an interactive object's over a goal's, and a goal's over a player's. The roles are `enemy` (what harms, also bullets and traps), `interactive`, `goal` and `player` (the player's own character where the game shows it, and those on their side). The default colours are enemy `#d55e00`, interactive `#f0e442`, goal `#56b4e9` and player `#ffffff`: three colours of the Okabe-Ito palette, and white, that stay apart for the common kinds of colour blindness and differ in lightness too. The default width is 3 CSS pixels, and never less than one pixel of the picture. Both are the game's choice: `setOutlineStyle()` takes colours as `"#rrggbb"`, `"#rgb"` or `0xrrggbb` and a width, kept between 2 and 8 CSS pixels (thinner lines are easy to miss, thicker ones hide the game); a colour it cannot read is ignored with a console warning. `subscribe()` listeners are called when the style changes, so a legend on the game's settings screen can show `getOutlineStyle().colors`. `tag()` ignores an unknown role or something that is not a Three.js object, with a console warning. SuperAble keeps a tagged object until `untag()` or `dispose()`.

**Less motion.** `shouldReduceMotion()` says what `config.visual.reduceMotion` is: the player's choice, or, until they make one, what their system asks for (`prefers-reduced-motion`).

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
- Tested on a real WebGL canvas in Chromium (software rendering), with the oldest Three.js the package accepts (r150) and the one it is developed with (r188), and in Firefox with r188. Not yet tested on physical graphics cards of different makers, with a flash analysis tool, or with players.

---

## 3. Architectural Constraints

- **Headless:** the SDK renders no UI. It adds no elements, styles or fonts to the page, and listens to keys, mouse and pointer only for what the game or the player uses; every visible piece of accessibility (settings screen, captions, radar) is drawn by the game from the public API, in the game's style.
- **Zero-Byte Lazy Loading:** `@mediapipe/tasks-vision` is imported in one place only (`sdk/src/input/webcam/loader.ts`), with a dynamic `import()` that runs only after the player turned `config.input.webcamHeadTrackingEnabled` on and the camera was granted. It stays external in the SDK bundle. While the setting is off, nothing of it is downloaded and the camera is never asked for.
- **Composable Visual Pipeline:** the visual module is one post-processing pass that works standalone (`a11y.render()`), on a frame the game drew in its own way (`a11y.visual.applyToCanvas()`) and inside a game's own `EffectComposer` (`a11y.visual.getPasses()`). It imports nothing from `three/addons`, and while every visual setting is off it is disabled and draws nothing.
- **No Demo Leakage:** the demo consumes `superable` purely as an external library. It builds its own settings screen, captions and radar with the public API, like any game, but never reimplements or polyfills SDK logic (rules, ranges, presets, timing, directions, saving).
