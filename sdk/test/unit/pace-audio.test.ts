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

const beep: AudioCueOptions = { label: "Beep", position: { x: 5, y: 0, z: 0 }, category: "danger" };

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  sdk?.dispose();
  sdk = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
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
    a11y.updateConfig({
      paceAudio: { masterVolume: 0.5, sfxVolume: 0.8, musicVolume: 0.2, voiceVolume: 0.6 },
    });

    expect(a11y.audio.getGain("master")).toBeCloseTo(0.5);
    expect(a11y.audio.getGain("sfx")).toBeCloseTo(0.4);
    expect(a11y.audio.getGain("music")).toBeCloseTo(0.1);
    expect(a11y.audio.getGain("voice")).toBeCloseTo(0.3);
  });

  it("keeps the voice volume in range, and full for settings saved before it existed", () => {
    const saved = createSdk();
    saved.updateConfig({ paceAudio: { voiceVolume: 7 } });
    expect(saved.getConfig().paceAudio.voiceVolume).toBe(1);
    saved.updateConfig({ paceAudio: { voiceVolume: -1 } });
    expect(saved.getConfig().paceAudio.voiceVolume).toBe(0);
    saved.dispose();

    const old = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as {
      paceAudio: Record<string, unknown>;
    };
    delete old.paceAudio.voiceVolume;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(old));

    const a11y = createSdk();
    expect(a11y.getConfig().paceAudio.voiceVolume).toBe(1);
    expect(a11y.audio.getGain("voice")).toBe(1);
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
  it("are ignored until the player turns captions or the radar on", () => {
    const a11y = createSdk();

    a11y.audio.emitCue(beep);
    a11y.updateConfig({ paceAudio: { captionsEnabled: true } });

    expect(a11y.audio.getCues()).toEqual([]);
  });

  it("come back as data: text, direction and what the player wants shown", () => {
    const a11y = createSdk();
    a11y.updateConfig({ paceAudio: { soundRadarEnabled: true } });

    a11y.audio.emitCue({ ...beep, label: "  Beep " });

    const [cue] = a11y.audio.getCues();
    expect(cue).toMatchObject({
      label: "Beep",
      speaker: undefined,
      category: "danger",
      position: { x: 5, y: 0, z: 0 },
      caption: false,
      radar: true,
      durationMs: 4000,
    });
    expect(cue?.direction?.word).toBe("right");
    expect(cue?.direction?.angle).toBeCloseTo(Math.PI / 2);
    expect(Object.isFrozen(cue)).toBe(true);
  });

  it("follows the camera: the direction is computed when the game asks", () => {
    const camera = new PerspectiveCamera();
    const a11y = createSdk(camera);
    a11y.togglePreset("noAudio");
    a11y.audio.emitCue(beep);

    camera.rotation.y = -Math.PI / 2; // turn right, towards the sound
    camera.updateMatrixWorld();

    expect(a11y.audio.getCues()[0]?.direction?.word).toBe("ahead");
  });

  it("keeps the speaker, restarts a repeated sound and drops invalid cues", () => {
    const a11y = createSdk();
    a11y.updateConfig({ paceAudio: { captionsEnabled: true } });

    a11y.audio.emitCue({ ...beep, category: "dialogue", label: "Get down!", speaker: " Mara " });
    a11y.audio.emitCue({ ...beep, category: "dialogue", label: "Get down!", speaker: "Ivo" });
    a11y.audio.emitCue(beep);
    a11y.audio.emitCue(beep);
    a11y.audio.emitCue({ ...beep, label: "  " });
    a11y.audio.emitCue({ ...beep, position: { x: Number.NaN, y: 0, z: 0 } });
    a11y.audio.emitCue({ ...beep, category: "loud" as never });

    const cues = a11y.audio.getCues();
    expect(cues.map((cue) => [cue.speaker, cue.label])).toEqual([
      ["Mara", "Get down!"],
      ["Ivo", "Get down!"],
      [undefined, "Beep"],
    ]);
    expect(new Set(cues.map((cue) => cue.id)).size).toBe(3);
  });

  it("copies the position, so the game can reuse its own object", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const position = { x: 5, y: 0, z: 0 };

    a11y.audio.emitCue({ ...beep, position });
    position.x = -5;

    expect(a11y.audio.getCues()[0]?.position.x).toBe(5);
  });

  it("lasts its own duration, and its time stops while the game is paused", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const labels = (): string[] => a11y.audio.getCues().map((cue) => cue.label);

    a11y.audio.emitCue({ ...beep, durationMs: 8000 });
    a11y.audio.emitCue({ ...beep, label: "Click", durationMs: Number.NaN });
    vi.advanceTimersByTime(4500);
    expect(labels()).toEqual(["Beep"]); // "Click" fell back to the 4 s default
    expect(a11y.audio.getCues()[0]?.ageMs).toBe(4500);

    a11y.pace.togglePause();
    vi.advanceTimersByTime(10000);
    expect(labels()).toEqual(["Beep"]);

    a11y.pace.togglePause();
    vi.advanceTimersByTime(3500);
    expect(labels()).toEqual([]);
  });

  it("are forgotten as soon as the player turns both captions and the radar off", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    a11y.audio.emitCue(beep);

    a11y.updateConfig({ paceAudio: { soundRadarEnabled: false } });
    expect(a11y.audio.getCues()[0]).toMatchObject({ caption: true, radar: false });

    a11y.updateConfig({ paceAudio: { captionsEnabled: false } });
    a11y.updateConfig({ paceAudio: { captionsEnabled: true } });
    expect(a11y.audio.getCues()).toEqual([]);
  });
});
