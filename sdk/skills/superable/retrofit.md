# Adding SuperAble to an existing Three.js game

For an agent or a developer who did not write the game. The work has two parts: an audit that changes no code, then three tiers. Each tier can ship on its own, and each one can be taken out again.

## Part 1: audit, read-only

Change no file except a new `AUDIT_A11Y.md` in the root of the game. Do not install anything yet. Search the code, then fill in this template with real places (`file:line`):

```md
# Accessibility audit

Three.js version, bundler, language, framework (plain, React Three Fiber, ...):

| Question                                                                         | Where (file:line) | Notes |
| -------------------------------------------------------------------------------- | ----------------- | ----- |
| Where are the renderer, scene and camera created? Do they change?                |                   |       |
| Where is the frame drawn (`renderer.render`, `composer.render`, a library)?      |                   |       |
| Where is the frame's time measured, and what uses it? Any `setTimeout` gameplay? |                   |       |
| Where are sounds played (Three.js audio, Howler, Web Audio, `<audio>`)?          |                   |       |
| Which sounds tell the player something? Speech?                                  |                   |       |
| Where are keys, mouse, pointer lock, gamepads read?                              |                   |       |
| What must be held, and what pressed again and again?                             |                   |       |
| Which objects matter to the player (enemies, things to use, goals)?              |                   |       |
| Camera shake, head bob, zoom or tilt effects?                                    |                   |       |
| Flashes: in the canvas, or HTML on top?                                          |                   |       |
| Menus, HUD and text: HTML or drawn in the canvas? Is there a settings screen?    |                   |       |
| Is there a pause? What stops, and what keeps running?                            |                   |       |

## Barriers found

(who is shut out, by what, how bad)

## Plan

Tier 1, 2, 3: files to touch, and what is left out and why.

## Risks

(anything that could change how the game plays or looks with all settings off)
```

Searches that find most of it:

```bash
grep -rnE "\.render\(|EffectComposer|EffectPass|setAnimationLoop|requestAnimationFrame|useFrame" src
grep -rnE "getDelta|performance\.now|Date\.now|setTimeout|setInterval|mixer\.update|\.step\(" src
grep -rnE "\.play\(|PositionalAudio|AudioListener|Howl|createGain|AudioContext" src
grep -rnE "keydown|keyup|mousedown|pointerdown|requestPointerLock|PointerLockControls|getGamepads" src
grep -rniE "shake|flash|strobe|bob|tilt|bloom|vignette" src
```

Then stop and show `AUDIT_A11Y.md` to the person who asked, before changing the game.

## Part 2: the bridge

Install the package. Copy [a11yBridge.ts](./a11yBridge.ts) into the game (rename it to `.js` and drop the types in a JavaScript game). It is the **only** file that imports `superable`: the rest of the game calls its functions. That keeps the change small, easy to review, and easy to take out. Its functions do nothing harmful before `startA11y()` was called, so load order does not matter.

Create it once, where the renderer, scene and camera exist:

```ts
import { startA11y } from "./a11yBridge";

startA11y({ renderer, scene, camera });
```

### Tier 1: picture, time, volume, settings screen

Small edits, no change to the gameplay code.

1. **Picture.** One `renderer.render(scene, camera)`: replace it with `drawFrame()`. Any other way of drawing: keep it and call `finishFrame()` right after it. Not both.
2. **Time.** Where the frame's delta is measured: `const dt = gameDelta(rawDelta)`, and use `dt` for the world, physics, animation mixers. If the game has its own pause, keep it: `gameDelta()` is on top of it.
3. **Volume.** Multiply the volumes the game sets by `volume("sfx")`, `volume("music")` or `volume("voice")`, and set them again in `onSettingsChange()`.
4. **Settings screen.** Add it to the menu the game already has, in its style, plus a way in before the game starts. SKILL.md, step 4, has the table of settings and what each needs. In this tier: game speed, volumes, colour filter, brightness, contrast, limit flashes, text size and readable font (once applied to the game's text).

Check: with every setting at its default the game is unchanged; each control does what it says; settings hold after a reload.

### Tier 2: sounds, objects, motion

1. **Sounds.** Next to each sound that tells the player something, call `reportSound(...)`. Skip constant background noise. Draw `activeCues()` every frame after the picture: captions as text, radar markers around the centre or the edge of the screen.
2. **Objects.** `markObject(enemy, "enemy")` where objects are created or taken from a pool, `unmarkObject(enemy)` where they leave.
3. **Motion.** `if (!lessMotion())` in front of every shake, bob and tilt.
4. Add to the settings screen: captions, sound radar, outlines, less motion, and the presets No audio, Low vision and Photosensitivity.

### Tier 3: input

This tier replaces the game's keyboard code, so do it last and one action at a time.

1. List the game's actions in `defineActions()` (see SKILL.md, step 3) with the keys they have today, plus gamepad inputs. Mark what is held with `supportsToggle` and what is mashed with `supportsAntiMash`.
2. Replace each key check with `a11y().input.isActive()`, `isTriggered()` or `getAxis()`, and delete the old listener for that key. A key handled in both places fires twice.
3. Call `setContext()` where the game goes from menu to play and back.
4. Mouse look: lock the pointer only when `isPointerLockAllowed()`, and add `getEdgeLook()` to the camera's turn.
5. Draw the on-screen actions and the dwell progress.
6. Add to the settings screen: the controls list with remapping, press on/off and hold instead of mashing, dead zone, sensitivity, one switch, eye gaze, head tracking, and the preset One hand.

If the game's input is a library that owns the keyboard, keep the library and feed it: ask SuperAble for the action, then call what the library's handler would have called.

### Taking it out

`git revert` of a tier's commit, or make the bridge's functions return their neutral values (`gameDelta` its input, `volume` 1, `lessMotion` false, `activeCues` an empty list, `drawFrame` the plain `renderer.render`). Nothing else in the game knows about SuperAble.

## React Three Fiber

- Create the bridge from inside the canvas: `const { gl, scene, camera } = useThree()`, then `startA11y({ renderer: gl, scene, camera })` in an effect, and `stopA11y()` when it is cleaned up.
- A `useFrame` with a priority above 0 takes over drawing. With no other post-processing: `useFrame(() => drawFrame(), 1)`. With `@react-three/postprocessing`, whose composer draws at priority 1: `useFrame(() => finishFrame(), 2)`.
- `useFrame((_, rawDelta) => ...)`: pass `rawDelta` through `gameDelta()`.
