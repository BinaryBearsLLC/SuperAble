import { PerspectiveCamera } from "three";
import type { Scene, WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEY } from "../../src/core/defaults.js";
import { cueDirection } from "../../src/pace-audio/direction.js";
import { SuperAble } from "../../src/index.js";
import type { AudioCueOptions } from "../../src/index.js";

let sdk: SuperAble | undefined;

function createSdk(camera = new PerspectiveCamera()): SuperAble {
  camera.updateMatrixWorld();
  sdk = new SuperAble({ renderer: {} as WebGLRenderer, scene: {} as Scene, camera });
  return sdk;
}

function shadow(): ShadowRoot {
  return document.querySelector<HTMLElement>("[data-superable-ui]")!.shadowRoot!;
}

const beep: AudioCueOptions = { label: "Beep", position: { x: 5, y: 0, z: 0 }, category: "danger" };

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  sdk?.dispose();
  sdk = undefined;
});

describe("pace", () => {
  it("scales the frame delta by game speed", () => {
    const a11y = createSdk();
    expect(a11y.pace.getDelta(0.016)).toBeCloseTo(0.016);

    a11y.updateConfig({ paceAudio: { gameSpeed: 0.5 } });

    expect(a11y.pace.getDelta(0.016)).toBeCloseTo(0.008);
    expect(a11y.pace.getDelta(-1)).toBe(0);
    expect(a11y.pace.getDelta(Number.NaN)).toBe(0);
  });

  it("returns 0 while paused and toggles the pause", () => {
    const a11y = createSdk();
    const listener = vi.fn();
    a11y.subscribe(listener);

    expect(a11y.pace.togglePause()).toBe(true);
    expect(a11y.pace.isPaused()).toBe(true);
    expect(a11y.pace.getDelta(0.016)).toBe(0);
    expect(listener).toHaveBeenCalledOnce();

    expect(a11y.pace.togglePause()).toBe(false);
    expect(a11y.pace.getDelta(0.016)).toBeCloseTo(0.016);
  });

  it("never starts paused after a reload", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ paceAudio: { paused: true, gameSpeed: 0.5 } })
    );

    const a11y = createSdk();

    expect(a11y.pace.isPaused()).toBe(false);
    expect(a11y.getConfig().paceAudio.gameSpeed).toBe(0.5);
  });
});

describe("audio gains", () => {
  it("combines the master volume with each channel", () => {
    const a11y = createSdk();
    a11y.updateConfig({ paceAudio: { masterVolume: 0.5, sfxVolume: 0.8, musicVolume: 0.2 } });

    expect(a11y.audio.getGain("master")).toBeCloseTo(0.5);
    expect(a11y.audio.getGain("sfx")).toBeCloseTo(0.4);
    expect(a11y.audio.getGain("music")).toBeCloseTo(0.1);
  });
});

describe("cue direction", () => {
  it("is relative to where the camera looks", () => {
    const camera = new PerspectiveCamera();
    camera.updateMatrixWorld();
    expect(cueDirection(camera, { x: 0, y: 0, z: -5 })?.word).toBe("ahead");
    expect(cueDirection(camera, { x: 5, y: 0, z: 0 })?.word).toBe("right");
    expect(cueDirection(camera, { x: -5, y: 0, z: 0 })?.word).toBe("left");
    expect(cueDirection(camera, { x: 0, y: 0, z: 5 })?.word).toBe("behind");

    // Turned 90° to the left: what was on the left is now ahead.
    camera.rotation.y = Math.PI / 2;
    camera.updateMatrixWorld();
    expect(cueDirection(camera, { x: -5, y: 0, z: 0 })?.word).toBe("ahead");
    expect(cueDirection(camera, { x: 0, y: 0, z: -5 })?.word).toBe("right");
  });

  it("is unknown without a view matrix or for a sound on the camera", () => {
    expect(cueDirection({}, { x: 1, y: 0, z: 0 })).toBeNull();
    expect(cueDirection(new PerspectiveCamera(), { x: 0, y: 3, z: 0 })).toBeNull();
  });
});

describe("audio cues", () => {
  it("shows nothing until the player turns captions or the radar on", () => {
    const a11y = createSdk();

    a11y.audio.emitCue(beep);

    expect(shadow().querySelectorAll(".sa-caption, .sa-marker")).toHaveLength(0);
  });

  it("shows a caption with direction and a radar marker", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");

    a11y.audio.emitCue(beep);

    const caption = shadow().querySelector(".sa-caption")!;
    expect(caption.querySelector(".sa-caption-label")?.textContent).toBe("Beep");
    expect(caption.querySelector(".sa-caption-where")?.textContent).toBe("right");
    expect(shadow().querySelector(".sa-marker")?.textContent).toBe("Beep");
  });

  it("replaces a repeated sound and drops invalid cues", () => {
    const a11y = createSdk();
    a11y.updateConfig({ paceAudio: { captionsEnabled: true } });

    a11y.audio.emitCue(beep);
    a11y.audio.emitCue(beep);
    a11y.audio.emitCue({ ...beep, label: "  " });
    a11y.audio.emitCue({ ...beep, position: { x: Number.NaN, y: 0, z: 0 } });

    expect(shadow().querySelectorAll(".sa-caption")).toHaveLength(1);
    expect(shadow().querySelectorAll(".sa-marker")).toHaveLength(0);
  });

  it("clears captions as soon as the player turns them off", () => {
    const a11y = createSdk();
    a11y.updateConfig({ paceAudio: { captionsEnabled: true } });
    a11y.audio.emitCue(beep);

    a11y.updateConfig({ paceAudio: { captionsEnabled: false } });

    expect(shadow().querySelectorAll(".sa-caption")).toHaveLength(0);
  });
});
