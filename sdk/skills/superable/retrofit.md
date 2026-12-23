# Adding SuperAble to an existing Three.js game

For an agent or a developer who did not write the game. The work has two parts: an audit that changes no code, then three tiers. Each tier can ship on its own, and each one can be taken out again.

## Part 1: audit, read-only

Work on a branch. Installing the package (this guide is in it) changes nothing in the game. Besides that, create only one file, `AUDIT_A11Y.md`, in the root of the game. Search the code, then fill in this template with real places (`file:line`):

```md
# Accessibility audit

Three.js version, bundler, language, framework (plain, React Three Fiber, ...):

| Question                                                                         | Where (file:line) | Notes |
| -------------------------------------------------------------------------------- | ----------------- | ----- |
| Where are the renderer, scene and camera created? Do they change?                |                   |       |
| Where is the frame drawn (`renderer.render`, `composer.render`, a library)?      |                   |       |
| Minimap, rear mirror, split screen?                                              |                   |       |
| Where is the frame's time measured, and what uses it? Any `setTimeout` gameplay? |                   |       |
| Is there a pause? What stops, and what keeps running?                            |                   |       |
| Where are sounds played (Three.js audio, Howler, Web Audio, `<audio>`)?          |                   |       |
| Which sounds tell the player something? Speech? Are there volume sliders?        |                   |       |
| Where are keys, mouse, pointer lock, gamepads read?                              |                   |       |
| Is "playing" the same as "the pointer is locked"?                                |                   |       |
| What must be held, and what pressed again and again?                             |                   |       |
| What needs two actions at once, or a quick press? (decides the size of tier 3)   |                   |       |
| What can only be told apart by its colour (red and green items, lamps, bars)?    |                   |       |
| Which texts name a key ("Press E")?                                              |                   |       |
| Which objects matter to the player (enemies, things to use, goals)?              |                   |       |
| First person, or a character seen from outside?                                  |                   |       |
| Camera shake, head bob, zoom or tilt effects?                                    |                   |       |
| Flashes: in the canvas, or HTML on top?                                          |                   |       |
| Menus, HUD and text: HTML or drawn in the canvas? Is there a settings screen?    |                   |       |

## Barriers found

(who is shut out, by what, how bad)

## Plan

Tier 1, 2, 3: files to touch, and what is left out and why.

## Risks

(anything that could change how the game plays or looks with all settings off)
```

Searches that find most of it:

```bash
grep -rnE "\.render\(|EffectComposer|EffectPass|setAnimationLoop|requestAnimationFrame|useFrame|setViewport" src
grep -rnE "getDelta|performance\.now|Date\.now|setTimeout|setInterval|mixer\.update|\.step\(|gsap" src
grep -rnE "\.play\(|PositionalAudio|AudioListener|Howl|createGain|AudioContext" src
grep -rnE "keydown|keyup|mousedown|pointerdown|requestPointerLock|PointerLockControls|getGamepads" src
grep -rniE "shake|flash|strobe|bob|tilt|bloom|vignette" src
```

Then stop and show `AUDIT_A11Y.md` to the person who asked, before changing the game.

## Part 2: three tiers

Copy [a11yBridge.ts](./a11yBridge.ts) into the game (rename it to `.js` and drop the types in a JavaScript game). It makes the one `a11y` and is the **only** file that imports `superable`: every other file imports from it. `a11y` works from the moment the file is loaded; only drawing waits for the renderer. Where the game makes it:

```ts
import { a11y } from "./a11yBridge";

a11y.attach({ renderer, scene, camera });
```

The code for every step is in [SKILL.md](./SKILL.md); its numbers are given below. A React game: [react-three-fiber.md](./react-three-fiber.md) too.

### Tier 1: picture, time, volume, settings screen

Small edits, no change to the gameplay code.

1. **Picture** (step 1). One `renderer.render(scene, camera)`: replace it with `a11y.render()`. Any other way of drawing: keep it and call `a11y.visual.applyToCanvas()` right after it. Not both.
2. **Time** (step 2). Where the frame's time is measured, after the game's own limit for long frames: `const dt = a11y.pace.getDelta(limitedDelta)`. Use `dt` for the world and animation mixers, and the raw time for looking around and menus. Physics with fixed steps needs slower steps too. A pause of the game's own stays, and also calls `a11y.pace.setPaused()`.
3. **Volume** (step 2). Multiply the volumes the game sets by `a11y.audio.getGain("sfx")`, `"music"` or `"voice"`, and set them again in `onSettingsChange()`.
4. **Flashes** (step 4). Move HTML flashes into the scene, at the same strength.
5. **Settings screen** (step 8). Add it to the menu the game already has, in its style, plus a way in before the game starts. In this tier: game speed, volumes the game has no slider for, colour filter, brightness, contrast, limit flashes, text size and readable font (once applied to the game's text).
6. **Menus** (step 6). Call `showScreen()` of the bridge where the game opens and closes them. If the game reads the gamepad for its menus, remove that part now: both would move and press. The press that closes a menu must not also act in the game (jump, skip the intro): let the old input code ignore it until it is released. Gamepad players leave a screen with the right button: define the action `back` (step 5) already now, or they walk down to "Back" on every page.

Check: with every setting at its default the game is unchanged; each control does what it says; settings hold after a reload; a gamepad works the menus. (Try it with a real gamepad: a simulated one is no user action for the browser, which then refuses the pointer lock and the sound.)

### Tier 2: sounds, objects, motion

1. **Sounds** (step 3). Next to each sound that tells the player something, `a11y.audio.emitCue()`, with `source` for what stands in the scene. Clear them on restart. Draw `getCues()` every frame after the picture: captions as text, radar markers around the centre or the edge of the screen.
2. **Objects** (step 4). `a11y.visual.tag()` where objects are created or taken from a pool, `untag()` where they leave. What differs only by colour also gets a shape, a sign or a word, at least while a colour filter is on: the filter helps, it does not solve it.
3. **Motion** (step 4). `if (!a11y.visual.shouldReduceMotion())` in front of every shake, bob and tilt.
4. Add to the settings screen: captions, sound radar, outlines, less motion, and the presets No sound, Low vision and Photosensitivity.

### Tier 3: input

This tier replaces the game's input code, so do it last and one action at a time.

1. List the game's actions in the bridge's `defineActions()` (step 5) with the keys and mouse buttons they have today, plus gamepad inputs. Mark what is held with `supportsToggle` and what is mashed with `supportsAntiMash`.
2. Replace each key check with `a11y.input.isActive()`, `isTriggered()` or `getAxis()`, and delete the old listener for that key. A key handled in both places fires twice.
3. Mouse look: lock the pointer only when `isPointerLockAllowed()`, let the game run without a locked pointer, and add `getEdgeLook()` to the camera's turn.
4. Draw the on-screen actions and the frame of what is about to be pressed (step 7). A game that needs quick or combined presses needs helpers too: plan them as a piece of work of their own.
5. Make texts that name a key follow the player's keys.
6. Add to the settings screen: the controls list with remapping, press on/off and hold instead of mashing, dead zone, sensitivity, one switch and its key, eye gaze, head tracking, and the preset One hand.

If the game's input is a library that owns the keyboard, keep the library and feed it: ask SuperAble for the action, then call what the library's handler would have called.

Then go through the checks of step 9.

### Taking it out

`git revert` of a tier's commit. Nothing outside the changed lines depends on SuperAble.
