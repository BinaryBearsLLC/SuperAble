---
name: superable
description: Adds accessibility to a Three.js / WebGL game with the superable SDK - remappable keys, gamepad, one-switch, eye-gaze and head-tracking input, captions and sound radar, colour-blindness filters, outlines, flash limiter, slow motion, volumes. Use when a game that uses Three.js should become playable for people with motor, visual, hearing, photosensitivity or cognitive disabilities, or when code imports "superable".
---

# Accessibility for a Three.js game with SuperAble

SuperAble holds the player's accessibility settings and the rules behind them. It draws no interface and adds nothing to the page: **the game draws everything the player sees** (settings screen, captions, radar, on-screen buttons) in its own style, from SuperAble's data.

- **Existing game:** follow [retrofit.md](./retrofit.md). It starts with an audit that changes no code.
- **New game:** follow the steps below in order.
- **Exact API:** read `node_modules/superable/dist/index.d.ts` (every method is documented there). If a method is not in that file, it does not exist: do not guess.

## Rules

1. Never write accessibility logic that SuperAble already has: no own presets, ranges, cue timing, sound directions, key remapping or filters. Read values from `getConfig()`, write them with `updateConfig()` and `togglePreset()`.
2. Never offer a setting that does nothing in this game. Add a control to the settings screen only after the step that makes it work (see [the table](#4-the-settings-screen)).
3. The look is the game's: colours, fonts, icons, layout, wording. Do not add a default-looking overlay to a game that has a style.
4. Create one `SuperAble` for the page, after the renderer, and keep it. A second one replaces the first.
5. Do not tell anyone the game is "accessible" or "compliant" because of this package. Say what was added and what was not tested with players.

## 1. Create it and draw through it

```ts
import { SuperAble } from "superable";

const a11y = new SuperAble({ renderer, scene, camera });
```

Pick one way to draw, by how the game draws its frame today:

| The game's frame                                                                                              | What to do                                                                                              |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| One `renderer.render(scene, camera)`                                                                          | Replace it with `a11y.render()`                                                                         |
| Anything else: `EffectComposer`, the `postprocessing` library, React Three Fiber, several scenes, split views | Keep it, and call `a11y.visual.applyToCanvas()` right after it, in the same frame, as the last draw     |
| A Three.js `EffectComposer`, where one more copy of the picture costs too much                                | Add every pass of `a11y.visual.getPasses()` to it, last, after `OutputPass`, and do not call the others |

When the game changes scene or camera: `a11y.scene = nextScene; a11y.camera = nextCamera;`.

## 2. Time and volume

```ts
// Game loop: everything that moves the game world uses dt. Menus and effects that must not
// slow down keep the raw time.
const dt = a11y.pace.getDelta(rawDelta);

// Pause screen, or a key:
a11y.pace.togglePause();

// The game's own volume times the player's. Again after every settings change.
function applyVolume(): void {
  music.setVolume(0.4 * a11y.audio.getGain("music"));
  steps.setVolume(0.8 * a11y.audio.getGain("sfx"));
}
applyVolume();
a11y.subscribe(applyVolume);
```

Physics engines, animation mixers and tweens need `dt` too (`mixer.update(dt)`); a `setTimeout` that belongs to the game world becomes a timer that counts `dt`.

## 3. Sounds, objects, motion, keys

**Every sound that tells the player something** is also reported where it is played:

```ts
growl.play();
a11y.audio.emitCue({
  label: "Growl",
  position: enemy.position, // in world space: use getWorldPosition() for a child object
  category: "danger", // or "interaction", "environment", "dialogue"
});

a11y.audio.emitCue({
  label: line.text,
  speaker: line.name,
  position: npc.position,
  category: "dialogue",
  durationMs: 1500 + line.text.length * 60,
});
```

Every frame, after drawing, the game shows the active cues in its own style. Reuse elements by `cue.id`. Tell categories apart by an icon or a word, not only by colour; put captions on a solid background; name the speaker.

```ts
for (const cue of a11y.audio.getCues()) {
  if (cue.caption) drawCaption(cue.speaker, cue.label, cue.direction?.word);
  // angle: 0 ahead, +π/2 right, ±π behind, -π/2 left
  if (cue.radar && cue.direction) drawMarker(cue.direction.angle, cue.label, cue.category);
}
```

**Objects that matter** get a tag, once, and lose it when they leave the game for good:

```ts
a11y.visual.tag(enemy, "enemy"); // or "interactive", "goal"
a11y.visual.untag(enemy);
a11y.visual.setOutlineStyle({ width: 4, colors: { goal: "#ffffff" } }); // optional
```

**Camera shake, head bob, screen tilt, speed lines, zoom punches** only run when this is false:

```ts
if (!a11y.visual.shouldReduceMotion()) {
  shakeCamera();
}
```

**Keys** become actions. SuperAble then listens to the keyboard, gamepads and head movements, and the game asks for actions, not keys. Remove the game's own `keydown` / `keyup` handling of these keys.

```ts
a11y.input.defineActions({
  left: {
    label: "Move left",
    defaultKeys: ["KeyA", "GamepadAxis0-"],
    axis: { name: "moveX", value: -1 },
    context: "game",
  },
  right: {
    label: "Move right",
    defaultKeys: ["KeyD", "GamepadAxis0+"],
    axis: { name: "moveX", value: 1 },
    context: "game",
  },
  // Must be held: the player may turn it into on/off.
  sprint: {
    label: "Sprint",
    defaultKeys: ["ShiftLeft", "GamepadButton10"],
    supportsToggle: true,
    context: "game",
  },
  // Must be pressed again and again: the player may hold it instead.
  breakFree: {
    label: "Break free",
    defaultKeys: ["KeyE", "GamepadButton2"],
    supportsAntiMash: true,
    context: "game",
  },
  jump: { label: "Jump", defaultKeys: ["Space", "GamepadButton0"], context: "game" },
  pause: { label: "Pause", defaultKeys: ["KeyP", "GamepadButton9"], context: "game" },
  play: { label: "Play", defaultKeys: ["GamepadButton9"], context: "menu" },
});
a11y.input.setContext("menu"); // "game" while playing

// Game loop: read each isTriggered() once per frame.
player.position.x += a11y.input.getAxis("moveX") * SPEED * dt;
if (a11y.input.isActive("sprint")) sprint();
if (a11y.input.isTriggered("jump")) jump();
```

A game with mouse look needs three more lines, so that eye trackers and head mice can play it:

```ts
if (a11y.input.isPointerLockAllowed()) {
  canvas.requestPointerLock();
}

// Game loop (zero unless the player uses eye-gaze mode):
const look = a11y.input.getEdgeLook();
camera.rotation.y -= look.x * TURN_SPEED * dt;
```

Players who cannot press keys get the actions on screen, as real `<button>` elements of the game (at least 44 px, better 64 px):

```ts
// Every frame. null unless the player uses one-switch scanning or eye-gaze mode.
const onScreen = a11y.input.getOnScreenActions();
actionBar.hidden = !onScreen;
onScreen?.actions.forEach((action, index) => {
  drawActionButton(action.id, action.label, {
    lit: index === onScreen.scanIndex, // the one the switch would press now
    on: a11y.input.isActive(action.id),
    onClick: () => a11y.input.activate(action.id),
  });
});
```

With one switch the whole game must be reachable: starting and leaving it are actions too (`play`, `pause` above).

## 4. The settings screen

Build it with the game's own UI. The player must be able to open it **before playing** (title screen, first start) and from the pause menu, with keyboard, mouse and gamepad alike. Use real HTML controls (`<button>`, `<input>`, `<select>`, with labels) unless the game has its own accessible ones.

Start with the presets, one switch each, then the single settings:

```ts
for (const preset of a11y.getPresets()) {
  addSwitch(preset.label, preset.description, {
    checked: () => a11y.getConfig().presets[preset.id],
    disabled: !preset.available, // show "Coming soon"
    onChange: (on) => a11y.togglePreset(preset.id, on),
  });
}

addSlider("Game speed", {
  min: 0.25,
  max: 1,
  value: () => a11y.getConfig().paceAudio.gameSpeed,
  onChange: (gameSpeed) => a11y.updateConfig({ paceAudio: { gameSpeed } }),
});

// A preset changes several settings at once: redraw every control after each change.
a11y.subscribe(refreshControls);
```

Settings are checked, limited to their range and saved in `localStorage` by SuperAble. Offer a control only when the game did what the last column says:

| Setting                           | Values                                             | Works once the game                                                             |
| --------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------- |
| `ui.uiScale`                      | 1 to 2                                             | multiplies the size of its text and controls by it (HUD, menus, captions)       |
| `ui.readableFont`                 | on / off                                           | swaps to a plain, well-spaced font while it is on                               |
| `paceAudio.gameSpeed`             | 0.25 to 1                                          | moves its world with `pace.getDelta()`                                          |
| `paceAudio.masterVolume`          | 0 to 1                                             | multiplies its volumes by `audio.getGain()`                                     |
| `paceAudio.sfxVolume`             | 0 to 1                                             | uses `getGain("sfx")`                                                           |
| `paceAudio.musicVolume`           | 0 to 1                                             | uses `getGain("music")`                                                         |
| `paceAudio.voiceVolume`           | 0 to 1                                             | uses `getGain("voice")`                                                         |
| `paceAudio.captionsEnabled`       | on / off                                           | reports sounds with `emitCue()` and draws cues with `caption`                   |
| `paceAudio.soundRadarEnabled`     | on / off                                           | reports sounds with `emitCue()` and draws cues with `radar`                     |
| `visual.colorblindMode`           | `none`, `protanopia`, `deuteranopia`, `tritanopia` | draws through SuperAble (step 1)                                                |
| `visual.brightness`               | 0.5 to 1.5                                         | draws through SuperAble                                                         |
| `visual.contrast`                 | 0.5 to 1.5                                         | draws through SuperAble                                                         |
| `visual.antiFlashEnabled`         | on / off                                           | draws through SuperAble, and its flashes are in the canvas (not HTML over it)   |
| `visual.highContrastOutline`      | on / off                                           | draws through SuperAble and tags objects                                        |
| `visual.reduceMotion`             | on / off                                           | asks `visual.shouldReduceMotion()` before every shake                           |
| `input.deadzone`                  | 0 to 0.6                                           | defines actions with gamepad inputs                                             |
| `input.sensitivity`               | 0.2 to 2.5                                         | defines actions with gamepad inputs; multiplies its own mouse look by it        |
| `input.oneSwitchEnabled`          | on / off                                           | draws `getOnScreenActions()`                                                    |
| `input.oneSwitchIntervalMs`       | 500 to 10000                                       | same                                                                            |
| `input.switchKeys`                | list of key codes                                  | same; lets the player pick their switch with `captureKey()`                     |
| `input.eyeGazeMode`               | on / off                                           | uses `isPointerLockAllowed()`, `getEdgeLook()` and draws `getOnScreenActions()` |
| `input.dwellTimeMs`               | 300 to 3000                                        | same; draws the progress from `getDwell()`                                      |
| `input.webcamHeadTrackingEnabled` | on / off                                           | binds head movements (`"HeadYaw+"`...) and shows `getHeadTracking()` next to it |

| Preset             | Offer it only if                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `oneHand`          | actions with `supportsToggle` or `supportsAntiMash` go through `defineActions()`            |
| `lowVision`        | the game draws through SuperAble, tags objects, and applies `ui.uiScale` and `readableFont` |
| `photosensitivity` | the game draws through SuperAble and asks `shouldReduceMotion()`                            |
| `noAudio`          | the game reports its sounds and draws captions and radar                                    |

The controls list comes from `getActions()`; a "press a key" button remaps:

```ts
async function remap(action: string): Promise<void> {
  const key = await a11y.input.captureKey(); // null: the player pressed Escape
  if (key) {
    const losers = a11y.input.rebind(action, [key]);
    showMessage(losers.length > 0 ? `That key no longer does: ${losers.join(", ")}` : "Saved");
  }
}

for (const action of a11y.input.getActions()) {
  const keys = action.keys.map((key) => a11y.input.getKeyLabel(key)).join(", ");
  addControlsRow(action.label, keys, () => remap(action.id));
  // supportsToggle: a "Press on/off" switch that shows action.toggle and writes
  // updateConfig({ input: { holdToToggle: { [action.id]: on } } });
  // supportsAntiMash: the same with action.antiMash and input.antiMashing.
}
```

## 5. Check it

Run the game and check each point; do not report a point that was not run.

1. With every setting off, the game looks, sounds and plays exactly as before, and the console has no `[SuperAble]` warning.
2. Each control on the settings screen visibly changes something, and still holds after a reload.
3. The settings screen opens and works with the keyboard alone, with the focus always visible.
4. Captions and radar appear for each sound that matters, and point the right way when the camera turns.
5. With One hand on, sprint-like actions stay on after one press, and mash-like actions work by holding.
6. With One switch on (Space), the game can be started, played and left.
7. Text: at least 18 px at 1080p, 4.5:1 contrast, and nothing cut off at `uiScale` 2.

## Limits to tell the developer about

- The picture settings change the game's WebGL canvas, not HTML or video on top of it.
- `renderer.setEffects()` of recent Three.js versions is not supported: use an `EffectComposer`.
- Sprites, points, fat lines and shapes made by a custom vertex shader get no correct outline.
- The flash limiter lowers the risk; it is not a certificate. Avoid strobes in the game itself. With it on, a game that draws only when something changes has to go on drawing for a second after each change.
- Webcam head-tracking downloads its files from a public CDN only when the player turns it on; `headTracking: { wasmUrl, modelUrl }` in the constructor points to copies the game hosts.
- Desktop Chrome, Edge and Firefox are the target. There is no touch input and no screen-reader description of the 3D world.
