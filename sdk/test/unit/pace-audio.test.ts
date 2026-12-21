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

describe("cue options chosen by the game", () => {
  it("shows the speaker before the line and keeps two speakers apart", () => {
    const a11y = createSdk();
    a11y.updateConfig({ paceAudio: { captionsEnabled: true } });

    a11y.audio.emitCue({ ...beep, category: "dialogue", label: "Get down!", speaker: " Mara " });
    a11y.audio.emitCue({ ...beep, category: "dialogue", label: "Get down!", speaker: "Ivo" });
    a11y.audio.emitCue({ ...beep, speaker: "   " });

    const captions = [...shadow().querySelectorAll(".sa-caption")];
    expect(captions).toHaveLength(3);
    expect(captions[0]?.querySelector(".sa-caption-speaker")?.textContent).toBe("Mara");
    expect(captions[1]?.querySelector(".sa-caption-speaker")?.textContent).toBe("Ivo");
    expect(captions[2]?.querySelector(".sa-caption-speaker")).toBeNull();
  });

  it("keeps a cue for its own duration, and not while the game is paused", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const count = (selector: string): number => shadow().querySelectorAll(selector).length;

    a11y.audio.emitCue({ ...beep, durationMs: 8000 });
    a11y.audio.emitCue({ ...beep, label: "Click", durationMs: Number.NaN });
    vi.advanceTimersByTime(4500);
    expect(count(".sa-caption")).toBe(1); // "Click" fell back to the 4 s default
    expect(count(".sa-marker")).toBe(1);

    a11y.pace.togglePause();
    vi.advanceTimersByTime(10000);
    expect(count(".sa-caption")).toBe(1);

    a11y.pace.togglePause();
    vi.advanceTimersByTime(4000);
    expect(count(".sa-caption, .sa-marker")).toBe(0);
  });
});

describe("cue style", () => {
  function layer(): HTMLElement {
    return shadow().querySelector<HTMLElement>(".sa-cues")!;
  }

  it("adds the category icon to captions and radar markers", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");

    a11y.audio.setCueStyle({ categories: { danger: { icon: "⚠", color: "#ff3b3b" } } });
    a11y.audio.emitCue(beep);

    expect(shadow().querySelector(".sa-caption .sa-cue-icon")?.textContent).toBe("⚠");
    expect(shadow().querySelector(".sa-marker-label")?.textContent).toBe("⚠Beep");
    expect(layer().style.getPropertyValue("--sa-cue-danger")).toBe("#ff3b3b");
  });

  it("merges each call, and undefined brings a default back", () => {
    const a11y = createSdk();

    a11y.audio.setCueStyle({ captionTextSize: 24, captionBackground: "rgba(0, 0, 0, 0.4)" });
    a11y.audio.setCueStyle({ categories: { danger: { color: "red" } } });
    expect(layer().style.getPropertyValue("--sa-caption-size")).toBe("24");
    expect(layer().style.getPropertyValue("--sa-caption-bg")).toBe("rgba(0, 0, 0, 0.4)");

    a11y.audio.setCueStyle({ captionTextSize: undefined, categories: undefined });

    expect(layer().style.getPropertyValue("--sa-caption-size")).toBe("");
    expect(layer().style.getPropertyValue("--sa-cue-danger")).toBe("");
    expect(layer().style.getPropertyValue("--sa-caption-bg")).toBe("rgba(0, 0, 0, 0.4)");
  });

  it("ignores invalid values with a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const a11y = createSdk();

    a11y.audio.setCueStyle({ captionTextSize: -3 });
    a11y.audio.setCueStyle({ categories: { loud: { icon: "!" } } as never });

    expect(layer().style.getPropertyValue("--sa-caption-size")).toBe("");
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("in debug mode, points out once a category told apart by colour alone", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    sdk = new SuperAble({
      renderer: {} as WebGLRenderer,
      scene: {} as Scene,
      camera: new PerspectiveCamera(),
      debug: true,
    });
    info.mockClear();

    sdk.audio.emitCue(beep);
    sdk.audio.emitCue(beep);
    sdk.audio.setCueStyle({ categories: { interaction: { icon: "✋" } } });
    sdk.audio.emitCue({ ...beep, category: "interaction" });

    expect(info).toHaveBeenCalledOnce();
    expect(info.mock.calls[0]?.[0]).toContain('"danger" category have no icon');
  });
});
