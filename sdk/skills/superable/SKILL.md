---
name: superable
description: Adds accessibility to a Three.js / WebGL game with the superable SDK - remappable keys, mouse buttons and gamepad, one-switch, eye-gaze and head-tracking input, menus without a mouse, captions and sound radar, colour-blindness filters, outlines, flash limiter, slow motion, volumes. Use when a game that uses Three.js should become playable for people with motor, visual, hearing, photosensitivity or cognitive disabilities, or when code imports "superable".
---

# Accessibility for a Three.js game with SuperAble

SuperAble holds the player's accessibility settings and the rules behind them. It draws no interface and adds nothing to the page: **the game draws everything the player sees** (settings screen, captions, radar, on-screen buttons) in its own style, from SuperAble's data.

- **Existing game:** follow [retrofit.md](./retrofit.md). It starts with an audit that changes no code, and points back here for the details.
- **New game:** follow the steps below in order.
- **React Three Fiber:** read [react-three-fiber.md](./react-three-fiber.md) too.
- **Exact API:** read `node_modules/superable/dist/index.d.ts` (every method is documented there). If a method is not in that file, it does not exist: do not guess.

## Rules

1. Never write accessibility logic that SuperAble already has: no own presets, ranges, cue timing, sound directions, key remapping, gamepad menus or filters. Read values from `getConfig()`, write them with `updateConfig()` and `togglePreset()`.
2. Never offer a setting that does nothing in this game. Add a control to the settings screen only after the step that makes it work (see [the tables](#8-the-settings-screen)).
3. The look is the game's: colours, fonts, icons, layout, wording. Do not add a default-looking overlay to a game that has a style.
4. Create one `SuperAble` for the page, once, and keep it. A second one replaces the first.
5. A `[SuperAble]` warning in the console is a mistake in the integration (a wrong key name, an unknown setting, a cue without a label): fix it.
6. Do not tell anyone the game is "accessible" or "compliant" because of this package. Say what was added and what was not tested with players.

## 1. Create it and draw through it

Create it in a module of its own, before there is anything to draw, and give it the renderer, scene and camera where the game makes them. Everything except drawing works from the start: settings, keys, tagged objects, sounds. Several games on one web address (`example.com/one`, `example.com/two`): `new SuperAble({ storageKey: "one" })`, or they share the player's settings and keys.

```ts
import { SuperAble } from "superable";

export const a11y = new SuperAble();

// Where the game makes its renderer. Call it again when the game shows another scene or looks
// through another camera: what is left out stays.
a11y.attach({ renderer, scene, camera });
```

Pick one way to draw, by how the game draws its frame today:

| The game's frame                                                                                              | What to do                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One `renderer.render(scene, camera)`                                                                          | Replace it with `a11y.render()`                                                                                                                                                                                 |
| Anything else: `EffectComposer`, the `postprocessing` library, React Three Fiber, several scenes, split views | Keep it, and call `a11y.visual.applyToCanvas()` right after it, in the same frame, as the last draw                                                                                                             |
| A Three.js `EffectComposer`, where one more copy of the picture costs too much                                | Add every pass of `a11y.visual.getPasses()` to it, last, after `OutputPass`, and do not call the others. Not for a game that draws full-screen flashes after its composer ([step 4](#4-objects-motion-flashes)) |

A minimap or a rear mirror drawn over the main view: name its place, so that no outline of the main view crosses it.

```ts
// The numbers the game gives to renderer.setViewport() for it.
a11y.visual.applyToCanvas({ insets: [{ x: 16, y: 16, width: 200, height: 200 }] });
```

**No bundler:** the browser needs an import map for `three`, `superable` and `@mediapipe/tasks-vision` (only fetched when the player turns head-tracking on). The server must send `.mjs` files as JavaScript and `.wasm` files as `application/wasm`.

```html
<script type="importmap">
  {
    "imports": {
      "three": "./node_modules/three/build/three.module.js",
      "three/addons/": "./node_modules/three/examples/jsm/",
      "superable": "./node_modules/superable/dist/index.js",
      "@mediapipe/tasks-vision": "./node_modules/@mediapipe/tasks-vision/vision_bundle.mjs"
    }
  }
</script>
```

## 2. Time, pause and volume

```ts
// Game loop. Limit long frames first, then slow down; the other way round, slow motion would
// be lost in every long frame.
const dt = a11y.pace.getDelta(Math.min(rawDelta, 0.05));

// The game has a pause of its own: say so whenever it changes, so that captions wait too.
a11y.pace.setPaused(isPaused);

// The game's own volume times the player's. Again after every settings change.
function applyVolume(): void {
  music.setVolume(0.4 * a11y.audio.getGain("music"));
  steps.setVolume(0.8 * a11y.audio.getGain("sfx"));
}
applyVolume();
a11y.subscribe(applyVolume);
```

- **Uses `dt`:** movement, enemies, timers of the game world, `mixer.update(dt)`. A `setTimeout` that belongs to the game world becomes a timer that counts `dt`.
- **Physics with fixed steps:** slow down the step too, `if (dt > 0) world.step(a11y.pace.getSpeed() / 60, dt)`. With full steps and less time, slow motion is a stutter: at a quarter of the speed nothing moves in three frames out of four.
- **Uses the raw time:** looking around (mouse, stick, keys), menus, effects that fade on the screen. Slow motion must not make the camera sluggish.
- **Wants a speed, not a time** (a tween library's time scale, a sound's `playbackRate`): `a11y.pace.getSpeed()`, 0 while paused, again after every settings change.
- **The game already has volume sliders:** keep them and multiply; offer SuperAble's only for what the game has none for. Two sliders for one thing confuse.

## 3. Sounds

**Every sound that tells the player something** is also reported where it is played. Skip constant background noise, and what is too far away to be heard.

```ts
growl.play();
a11y.audio.emitCue({
  label: "Growl",
  source: enemy, // a Three.js object: gives the place, and is followed while it moves
  category: "danger", // or "interaction", "environment", "dialogue"
});

// From a place without an object: `position`. Speech: who speaks, and time to read it.
a11y.audio.emitCue({
  label: line.text,
  speaker: line.name,
  position: npc.position, // in world space
  category: "dialogue",
  durationMs: 1500 + line.text.length * 60,
});

// Without a place (the player's own gun, a narrator, "Wave 3"): a caption, no direction.
a11y.audio.emitCue({ label: "Reloading", category: "interaction" });

// A new game or another level. One enemy that died, or goes back to a pool: clearCues(enemy).
a11y.audio.clearCues();
```

- Several enemies of one kind: always give `source`, or their equal sounds count as one.
- The camera is behind or above the player's character: `a11y.listener = player;`, so directions are measured from the character. In a world where z is up, set `Object3D.DEFAULT_UP`, not only the camera's `up`. In a 2D game or a side-scroller with a perspective camera, give it an empty child of the player with `up` at `0, 0, 1`: "ahead" is then up the screen wherever the camera turns, so show the word `ahead` as "above" and `behind` as "below".
- The player runs past what makes the sound (a coin, a crash): give the player's object as `source`, or no place at all. A place left behind says "behind" a moment later.
- A warning that lasts as long as the attack: cues count real time, so in slow motion give `durationMs: 1200 / a11y.pace.getSpeed()`.
- The game already shows its speech as text: do not report that speech, or it is there twice. Keep the game's own lines longer while `captionsEnabled` is on.
- Browsers keep sound off until the player does something. Start it on `click` too, not only on `keydown` or `pointerdown`: the key of a one-switch player presses a button of the menu and does not reach the game's own listeners.

Every frame, after drawing, the game shows the active cues in its own style. Reuse elements by `cue.id`. Tell categories apart by an icon or a word, not only by colour; put captions on a solid background; name the speaker. Enemies ahead and behind make two lines with the same text: show the direction with it. Captions cover neither the player's character nor the game's own messages, also when both are there at once.

```ts
for (const cue of a11y.audio.getCues()) {
  if (cue.caption) drawCaption(cue.speaker, cue.label, cue.direction?.word);
  // angle: 0 ahead, +π/2 right, ±π behind, -π/2 left
  if (cue.radar && cue.direction) drawMarker(cue.direction.angle, cue.label, cue.category);
}
```

## 4. Objects, motion, flashes

**Objects that matter** get a tag, once, and lose it when they leave the game for good:

```ts
a11y.visual.tag(enemy, "enemy"); // what harms, also bullets and traps
a11y.visual.tag(npc, "interactive"); // or "goal"
a11y.visual.tag(player, "player"); // the player's character, where the game shows it
a11y.visual.untag(enemy);
a11y.visual.setOutlineStyle({ width: 4, colors: { goal: "#00c2ff" } }); // optional
```

**Camera shake, head bob, screen tilt, speed lines, zoom punches** only run when this is false:

```ts
if (!a11y.visual.shouldReduceMotion()) {
  shakeCamera();
}
```

**Flashes** that are HTML over the canvas (hit, explosion, fade to white) are out of the flash limiter's reach. Draw them in the scene, at the same strength: the first frame shows the flash in full, and it fades from the next one on.

```ts
const flash = new THREE.Mesh(
  new THREE.PlaneGeometry(10, 10),
  new THREE.MeshBasicMaterial({
    color: "white",
    transparent: true,
    opacity: 0, // the game's flash code sets this, and `visible`
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })
);
flash.position.z = -2 * camera.near; // right in front of the camera
flash.renderOrder = 999;
flash.visible = false;
camera.add(flash);
scene.add(camera); // what hangs on the camera is only drawn when the camera is in the scene
```

With an `EffectComposer` that flash would be brighter than before (bloom and tone mapping work on it). Draw it over the finished picture instead, from a scene of its own, and let `applyToCanvas()` come last. (With `getPasses()` in the composer the flash would come after the limiter: take those passes out and use `applyToCanvas()`.)

```ts
const flashScene = new THREE.Scene();
const flashCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
flash.position.z = -1; // the same mesh, not on the camera
flashScene.add(flash);

// Every frame:
composer.render();
if (flash.visible) {
  renderer.autoClear = false;
  renderer.render(flashScene, flashCamera);
  renderer.autoClear = true;
}
a11y.visual.applyToCanvas();
```

## 5. Keys, mouse buttons, gamepad

They become actions: the game asks for actions, not keys. SuperAble listens to what is named here, applies the player's remapping and options, and keeps used keys from scrolling the page. Remove the game's own `keydown` / `mousedown` / gamepad handling of the same inputs, or they fire twice.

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
  // `look`: turns the camera or moves a cursor, as fast as the player's sensitivity says.
  lookLeft: {
    label: "Look left",
    defaultKeys: ["ArrowLeft", "GamepadAxis2-", "HeadYaw-"],
    axis: { name: "lookX", value: -1, look: true },
    context: "game",
  },
  lookRight: {
    label: "Look right",
    defaultKeys: ["ArrowRight", "GamepadAxis2+", "HeadYaw+"],
    axis: { name: "lookX", value: 1, look: true },
    context: "game",
  },
  shoot: {
    label: "Shoot",
    defaultKeys: ["MouseButton0", "GamepadButton7"],
    context: "game",
  },
  // Must be held: the player may turn it into on/off.
  aim: {
    label: "Aim",
    defaultKeys: ["MouseButton2", "GamepadButton6"],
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
  // One action for both ways, so that a new key works for both.
  pause: {
    label: "Pause or go on",
    defaultKeys: ["KeyP", "GamepadButton9"],
    context: ["game", "paused"],
  },
  // The button that gamepad players leave a screen with. On the pause screen: go on playing.
  back: {
    label: "Back",
    defaultKeys: ["GamepadButton1"],
    context: ["menu", "paused"],
  },
});
a11y.input.setContext("menu"); // "game" while playing, "paused" on the pause screen

// Game loop, once per frame:
player.position.x += a11y.input.getAxis("moveX") * SPEED * dt;
if (a11y.input.isActive("aim")) aim();
if (a11y.input.isTriggered("jump")) jump();
// Presses that count one by one: all of them, also when the game lags.
while (a11y.input.isTriggered("breakFree")) hits += 1;
```

- **Names:** `KeyboardEvent.code` (`"KeyW"`, `"ArrowUp"`, `"Space"`), `"MouseButton0"` left, `"MouseButton1"` middle, `"MouseButton2"` right, `"GamepadButton0"` to `"GamepadButton16"`, `"GamepadAxis0+"` / `"GamepadAxis0-"`, `"HeadYaw+"` right, `"HeadPitch+"` up, `"HeadRoll+"` tilted right, and their opposites.
- **`supportsToggle`** is for sprint, crouch, aim. Not for walking or steering. One key that jumps when pressed and glides when held can have it too, if the game calls `release("jump")` on landing: otherwise the next press only switches it off.
- **Contexts:** a key may do different things in different contexts. Actions without a context always work. Over a pause, held keys stay held, and what was switched on (sprint, an on-screen button) is on again when the player comes straight back. A screen that a held action opens and something else closes (a weapon wheel): `release("wheel")` when it closes, or it opens again.
- **When the game ends an action** (out of breath), `a11y.input.release("sprint")`; all of them, when a new run or level starts: `release()`. Once, when it happens: in every frame of standing still, it would take back the press of a player who switches sprint on before walking.
- **Sticks and head:** the dead zone and the sensitivity are already in `getAxis()`. Remove the game's own.
- **Texts such as "Press E", "Hold to aim":** build them from `getAction("use")` and `getKeyLabel()`, again after every settings change, so that they name the player's key.
- **A key that opens the settings at any time** may stay a `keydown` listener of the game.

A game with mouse look needs this, so that eye trackers and head mice can play it:

```ts
if (a11y.input.isPointerLockAllowed()) {
  canvas.requestPointerLock();
}

document.addEventListener("mousemove", (event) => {
  if (document.pointerLockElement === canvas) {
    camera.rotation.y -= event.movementX * 0.002 * a11y.getConfig().input.sensitivity;
  }
});

// Game loop. The edges of the screen turn the camera in eye-gaze mode, and give 0 otherwise.
const turn = a11y.input.getAxis("lookX") + a11y.input.getEdgeLook().x;
camera.rotation.y -= turn * TURN_SPEED * rawDelta;
```

"Playing" and "the pointer is locked" are then two different things: a game that pauses because the pointer is free would never run in eye-gaze mode, or when it was started with a gamepad. Browsers can also refuse the lock, and the sound, at a start without a real click or key: always when the pointer only rested on "Play" (eye gaze), sometimes with a gamepad. Ask for both, start the game without waiting for either (no `await context.resume()` before it), and ask again at the next click, key or gamepad button.

## 6. Menus without a mouse

Name the menu that is open, and its buttons, switches, sliders and lists work with a gamepad (D-pad or left stick, bottom button) and with one switch, in addition to the mouse and the Tab key:

```ts
a11y.input.setMenu(pauseMenu); // an element; the innermost one when a dialog is on top
a11y.input.setMenu(null); // playing
```

- The game had its own menu handling for gamepads: remove it, or each press counts twice. A handler for the arrow keys stays: SuperAble does not use them in menus.
- A menu whose rows were drawn, not real controls, brings the game's own key handlers with it. Once the rows are real: let Tab, Space and Enter through while a menu is open (many games block them everywhere), do not also press the row in a handler for Enter (the button's `click` does it), and prevent the default of arrow keys that move between rows, or they move a slider too.
- Left and right change sliders, lists and radio groups. On a plain button ("Quality: medium") they go to the next control: make it a `<select>` or a radio group.
- "Back" on a gamepad is the game's: the action `back` of step 5, on every screen that can be left.
- SuperAble moves the keyboard focus. Give `:focus` (not only `:focus-visible`) a clear style.
- Use real `<button>`, `<input>`, `<select>`, `<summary>` with labels. A clickable `<div>` is not reached.
- Keep "Close" or "Back" in view at every text size, outside the part that scrolls. A list scrolls when an eye-gaze pointer rests near its top or bottom, and so does the page when the open menu is longer than the window.
- A long settings screen: fold its groups (`<details>`, tabs). With one switch, a hundred controls in a row take minutes.
- One switch: draw a frame around `getMenuScan().target`, and its `progress` if you like. Each press moves a slider up by a tenth, and at its end it turns round and goes down: say so next to one-switch scanning.
- The game draws its menu in the canvas: make "up", "down" and "choose" actions of the menu's context, and it works with the gamepad and with one switch as they do.

## 7. Actions on screen

Players who cannot press keys get the actions on screen, as real `<button>` elements of the game (at least 44 px, better 64 px), away from the middle of the screen:

```ts
// Every frame. null unless the player uses one-switch scanning or eye-gaze mode; an empty list
// while a menu is open.
const onScreen = a11y.input.getOnScreenActions();
actionBar.hidden = !onScreen?.actions.length;
onScreen?.actions.forEach((action, index) => {
  drawActionButton(action.id, action.label, {
    lit: index === onScreen.scanIndex, // the one the switch would press now
    on: a11y.input.isActive(action.id),
    onClick: () => a11y.input.activate(action.id),
  });
});

// Eye gaze: the button about to be clicked. One switch in a menu: the control that is lit.
const waiting = a11y.input.getDwell() ?? a11y.input.getMenuScan();
if (waiting) drawFrameAround(waiting.target, waiting.progress);
```

- With one switch the whole game must be reachable, from the start to the end, also leaving it. Buttons alone do that in a slow game. Where the player must do two things at once or be quick (a platformer, a fast shooter), it takes helpers, and they are the largest part of the work: say so in the audit.
- A helper plays the part between two decisions: walk until something is in the way, then one press jumps, and the helper times the jump. One that walks goes around every obstacle, or turning stays on screen as well.
- A moment that needs a quick answer (a warning, an enemy that is open for a second) lasts longer while one switch or eye gaze is on: at least one full turn of the scan, which is the number of actions times `oneSwitchIntervalMs`.
- The game cannot be played this way yet: leave one switch and eye gaze out of the settings, and tell the developer. An option that leads to a dead end is worse than none.
- Fewer actions make a faster turn: `onScreen: false` hides those that others cover (walking back, looking up), and a function those of no use right now: `onScreen: () => isNearCrate`.
- What needs aiming needs a helper that exists only on screen: an action with `defaultKeys: []`, such as "Turn to the nearest enemy".
- The switch is Space, Enter, the gamepad's bottom button or a click on the game, unless the player picked others (`input.switchKeys`).

## 8. The settings screen

Build it with the game's own UI. The player must be able to open it **before playing** (title screen, first start) and from the pause menu, with keyboard, mouse and gamepad alike.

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
  ...a11y.getRanges().paceAudio.gameSpeed, // min, max, step
  value: () => a11y.getConfig().paceAudio.gameSpeed,
  onChange: (gameSpeed) => a11y.updateConfig({ paceAudio: { gameSpeed } }),
});

// A preset changes several settings at once: redraw every control after each change.
a11y.subscribe(refreshControls);
```

Settings are checked, limited to their range and saved in `localStorage` by SuperAble. `visual.reduceMotion` follows the player's system until they choose. Offer a control only when the game did what the last column says:

| Setting                           | Values                                             | Works once the game                                                                 |
| --------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `ui.uiScale`                      | 1 to 2                                             | multiplies the size of its text and controls by it (HUD, menus, captions)           |
| `ui.readableFont`                 | on / off                                           | swaps to a plain, well-spaced font while it is on                                   |
| `paceAudio.gameSpeed`             | 0.25 to 1                                          | moves its world with `pace.getDelta()`                                              |
| `paceAudio.masterVolume`          | 0 to 1                                             | multiplies its volumes by `audio.getGain()`                                         |
| `paceAudio.sfxVolume`             | 0 to 1                                             | uses `getGain("sfx")`                                                               |
| `paceAudio.musicVolume`           | 0 to 1                                             | uses `getGain("music")`                                                             |
| `paceAudio.voiceVolume`           | 0 to 1                                             | uses `getGain("voice")`                                                             |
| `paceAudio.captionsEnabled`       | on / off                                           | reports sounds with `emitCue()` and draws cues with `caption`                       |
| `paceAudio.soundRadarEnabled`     | on / off                                           | reports sounds with `emitCue()` and draws cues with `radar`                         |
| `visual.colorblindMode`           | `none`, `protanopia`, `deuteranopia`, `tritanopia` | draws through SuperAble (step 1)                                                    |
| `visual.brightness`               | 0.5 to 1.5                                         | draws through SuperAble                                                             |
| `visual.contrast`                 | 0.5 to 1.5                                         | draws through SuperAble                                                             |
| `visual.antiFlashEnabled`         | on / off                                           | draws through SuperAble, and its flashes are in the canvas (not HTML over it)       |
| `visual.highContrastOutline`      | on / off                                           | draws through SuperAble and tags objects                                            |
| `visual.reduceMotion`             | on / off                                           | asks `visual.shouldReduceMotion()` before every shake                               |
| `input.deadzone`                  | 0 to 0.6                                           | defines actions with gamepad inputs                                                 |
| `input.sensitivity`               | 0.2 to 2.5                                         | defines actions with gamepad inputs or `look` axes; multiplies its mouse look by it |
| `input.oneSwitchEnabled`          | on / off                                           | draws `getOnScreenActions()` and names its menus with `setMenu()`                   |
| `input.oneSwitchIntervalMs`       | 500 to 10000                                       | same                                                                                |
| `input.switchKeys`                | list of key codes                                  | same; lets the player pick their switch with `captureKey()`                         |
| `input.eyeGazeMode`               | on / off                                           | uses `isPointerLockAllowed()`, `getEdgeLook()` and draws `getOnScreenActions()`     |
| `input.dwellTimeMs`               | 300 to 3000                                        | same; draws the progress from `getDwell()`                                          |
| `input.webcamHeadTrackingEnabled` | on / off                                           | binds head movements (`"HeadYaw+"`...) and shows `getHeadTracking()` next to it     |

| Preset             | Offer it only if                                                                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `oneHand`          | actions with `supportsToggle` or `supportsAntiMash` go through `defineActions()` (only one of the two: write your own description, the preset's names both) |
| `lowVision`        | the game draws through SuperAble, tags objects, and applies `ui.uiScale` and `readableFont`                                                                 |
| `photosensitivity` | the game draws through SuperAble and asks `shouldReduceMotion()`                                                                                            |
| `noAudio`          | the game reports its sounds and draws captions, and radar markers for those with a place                                                                    |

The controls list comes from `getActions()`; a "press a key" button remaps:

```ts
async function remap(action: string): Promise<void> {
  // null: the player pressed Escape or, with one switch on, their switch; or the game called
  // cancelCapture() or setContext().
  const key = await a11y.input.captureKey();
  if (key) {
    const losers = a11y.input.rebind(action, [key]);
    // Ids of actions: show the player their labels.
    const labels = a11y.input
      .getActions()
      .filter(({ id }) => losers.includes(id))
      .map(({ label }) => label);
    showMessage(labels.length > 0 ? `That key no longer does: ${labels.join(", ")}` : "Saved");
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

A "Reset all settings" button calls `resetConfig()`, which also switches off one switch, eye gaze and head tracking: ask "Are you sure?" first, or one wrong press shuts these players out. A "Default keys" button calls `resetBindings()`, or `resetBindings(action)` for one row: it returns the actions that lose a key to it, like `rebind()`.

The player's switch is picked in the same way: `updateConfig({ input: { switchKeys: [key] } })`. Call `cancelCapture()` when the screen closes while it waits for a key, and offer a "Cancel" button: not every player has an Escape key. While it waits the scan stands still and the switch cancels: give "Cancel" the focus, so that it is the control that is lit. Head-tracking: show the `status` of `getHeadTracking()`, its `stream` as a small mirrored preview, and a button that calls `calibrateHead()`.

## 9. Check it

Run the game and check each point; do not report a point that was not run.

1. With every setting off, the game looks, sounds and plays exactly as before, and the console has no `[SuperAble]` warning. Existing text keeps its size. New are only the mark of the focus in menus and, on a gamepad, how a half-pushed stick feels (SuperAble's dead zone replaces the game's).
2. Each control on the settings screen visibly changes something, and still holds after a reload.
3. The settings screen opens, works and closes with the keyboard alone, and with a gamepad alone, with the focus always visible.
4. Captions and radar appear for each sound that matters, and point the right way when the camera turns. They cover neither each other nor the player's character nor the game's own messages, also with the text at its largest.
5. With One hand on, aim-like actions stay on after one press, and mash-like actions work by holding.
6. With One switch on and only Space, the game can be started, played to its end, paused and left, and the settings can be changed, also leaving the "press a key" prompt. The same with Eye gaze on and a pointer that only rests, never clicks, also with the text at its largest.
7. Text added for accessibility (captions, settings, prompts) is at least 18 px at 1080p with 4.5:1 contrast. The game's older text gets there with `uiScale`, and nothing is cut off at 2.

## Limits to tell the developer about

- The picture settings change the game's WebGL canvas, not HTML or video on top of it.
- `renderer.setEffects()` of recent Three.js versions is not supported: use an `EffectComposer`.
- Sprites, points, fat lines and shapes made by a custom vertex shader get no correct outline.
- The flash limiter lowers the risk; it is not a certificate. Avoid strobes in the game itself. With it on, a game that draws only when something changes has to go on drawing for a second after each change.
- The package brings `@mediapipe/tasks-vision` into `node_modules` (66 MB). Players download none of it until they turn webcam head-tracking on; then it comes from a public CDN, unless `headTracking: { wasmUrl, modelUrl }` in the constructor points to copies the game hosts (`wasmUrl`: the package's `wasm` folder).
- Desktop Chrome, Edge and Firefox are the target. There is no touch input, no mouse wheel binding and no screen-reader description of the 3D world.
