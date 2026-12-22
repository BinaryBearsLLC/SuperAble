/**
 * The only file of the game that talks to SuperAble. Copy it, then change it to fit the game:
 * remove what the game does not use, add what it needs. Before `startA11y()` every function
 * answers as if no accessibility setting were on.
 */
import { SuperAble } from "superable";
import type { ActiveCue, AudioCueOptions, SuperAbleOptions, VisualTagRole } from "superable";
import type { Camera, Object3D, Scene } from "three";

let instance: SuperAble | null = null;

/** Call it once, where the renderer, the scene and the camera exist. */
export function startA11y(options: SuperAbleOptions): SuperAble {
  instance = new SuperAble(options);
  return instance;
}

export function stopA11y(): void {
  instance?.dispose();
  instance = null;
}

/** The SDK itself, for the settings screen and the input code. */
export function a11y(): SuperAble {
  if (!instance) {
    throw new Error("Call startA11y() before a11y().");
  }
  return instance;
}

/** When the game shows another scene or looks through another camera. */
export function setView(scene: Scene, camera: Camera): void {
  if (instance) {
    instance.scene = scene;
    instance.camera = camera;
  }
}

// --- Tier 1: picture, time, volume ---

/** In place of the game's one `renderer.render(scene, camera)`. */
export function drawFrame(): void {
  a11y().render();
}

/** Right after the game drew its frame in its own way (composer, library, several scenes). */
export function finishFrame(): void {
  instance?.visual.applyToCanvas();
}

/** The frame's time for the game world: slower, or 0 while paused, if the player says so. */
export function gameDelta(rawDelta: number): number {
  return instance ? instance.pace.getDelta(rawDelta) : rawDelta;
}

/** Multiply the game's own volumes by this (0 to 1). */
export function volume(channel: "sfx" | "music" | "voice"): number {
  return instance ? instance.audio.getGain(channel) : 1;
}

/** Runs now and after every settings change: volumes, text size, font, menu controls. */
export function onSettingsChange(apply: () => void): () => void {
  apply();
  return a11y().subscribe(apply);
}

// --- Tier 2: sounds, objects, motion ---

/** Next to every sound that tells the player something. */
export function reportSound(cue: AudioCueOptions): void {
  instance?.audio.emitCue(cue);
}

/** Every frame, after drawing: the captions and radar markers to show now. */
export function activeCues(): ReadonlyArray<ActiveCue> {
  return instance ? instance.audio.getCues() : [];
}

/** What the player should be able to find: it gets an outline when they ask for one. */
export function markObject(object: Object3D, role: VisualTagRole): void {
  instance?.visual.tag(object, role);
}

export function unmarkObject(object: Object3D): void {
  instance?.visual.untag(object);
}

/** True: no camera shake, head bob, tilt or zoom effects. */
export function lessMotion(): boolean {
  return instance ? instance.visual.shouldReduceMotion() : false;
}
