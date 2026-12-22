import type { Camera, Scene, WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SuperAble } from "../../src/index.js";
import type { SuperAbleOptions } from "../../src/index.js";

const instances: SuperAble[] = [];

function createSdk(options: Partial<SuperAbleOptions> = {}): SuperAble {
  const sdk = new SuperAble({
    renderer: {} as WebGLRenderer,
    scene: {} as Scene,
    camera: {} as Camera,
    ...options,
  });
  instances.push(sdk);
  return sdk;
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "<main id='game'></main>";
});

afterEach(() => {
  for (const sdk of instances.splice(0)) {
    sdk.dispose();
  }
  vi.restoreAllMocks();
});

describe("lifecycle", () => {
  it("adds nothing to the page: the game owns every pixel", () => {
    const before = document.documentElement.outerHTML;
    const addListener = vi.spyOn(window, "addEventListener");

    const sdk = createSdk();
    sdk.updateConfig({ paceAudio: { captionsEnabled: true } });
    sdk.audio.emitCue({ label: "Beep", position: { x: 1, y: 0, z: 0 }, category: "danger" });

    expect(document.documentElement.outerHTML).toBe(before);
    expect(addListener).not.toHaveBeenCalled();
  });

  it("is silent by default and logs only with debug: true", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    createSdk().dispose();
    expect(info).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();

    createSdk({ debug: true });
    expect(info).toHaveBeenCalledWith("[SuperAble] SDK initialized");
  });

  it("keeps a single active instance", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const first = createSdk();
    first.updateConfig({ paceAudio: { captionsEnabled: true } });
    first.audio.emitCue({ label: "Beep", position: { x: 1, y: 0, z: 0 }, category: "danger" });

    createSdk();

    expect(warn).toHaveBeenCalledOnce();
    expect(first.audio.getCues()).toHaveLength(0);
  });
});

describe("settings API", () => {
  it("reads, updates, resets and notifies", () => {
    const sdk = createSdk();
    const listener = vi.fn();
    sdk.subscribe(listener);

    sdk.updateConfig({ ui: { uiScale: 1.5 } });
    expect(sdk.getConfig().ui.uiScale).toBe(1.5);

    sdk.togglePreset("noAudio");
    expect(sdk.getConfig().paceAudio.captionsEnabled).toBe(true);

    sdk.resetConfig();
    expect(sdk.getConfig().ui.uiScale).toBe(1);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("a storage key of its own keeps two games on one web address apart", () => {
    const first = createSdk({ storageKey: "game-one" });
    first.input.defineActions({ jump: { label: "Jump", defaultKeys: ["Space"] } });
    first.input.rebind("jump", ["KeyJ"]);
    first.dispose();

    const second = createSdk({ storageKey: "game-two" });
    expect(second.getConfig().input.keyBindings).toEqual({});
    second.dispose();

    const again = createSdk({ storageKey: "game-one" });
    expect(again.getConfig().input.keyBindings).toEqual({ jump: ["KeyJ"] });
  });

  it("lists the presets a menu should offer, all of them available", () => {
    const presets = createSdk().getPresets();

    expect(presets.map(({ id, available }) => [id, available])).toEqual([
      ["oneHand", true],
      ["lowVision", true],
      ["photosensitivity", true],
      ["noAudio", true],
    ]);
    expect(presets.every((preset) => preset.label && preset.description)).toBe(true);
    expect(Object.isFrozen(presets[0])).toBe(true);
  });
});
