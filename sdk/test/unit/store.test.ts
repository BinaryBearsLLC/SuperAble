import { beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEY } from "../../src/core/defaults.js";
import { ConfigStore } from "../../src/core/store.js";

beforeEach(() => {
  localStorage.clear();
});

describe("snapshots", () => {
  it("returns the same frozen snapshot until something changes", () => {
    const store = new ConfigStore();
    const snapshot = store.get();

    expect(store.get()).toBe(snapshot);
    expect(Object.isFrozen(snapshot.ui)).toBe(true);
    expect(() => {
      (snapshot.ui as { uiScale: number }).uiScale = 2;
    }).toThrow(TypeError);
  });

  it("replaces the snapshot on every change", () => {
    const store = new ConfigStore();
    const before = store.get();

    store.update({ ui: { uiScale: 1.4 } });

    expect(store.get()).not.toBe(before);
    expect(before.ui.uiScale).toBe(1);
    expect(store.get().ui.uiScale).toBe(1.4);
  });
});

describe("update", () => {
  it("clamps out-of-range numbers and ignores invalid values", () => {
    const store = new ConfigStore();

    store.update({ ui: { uiScale: 9 }, paceAudio: { gameSpeed: 0 } });
    store.update({ ui: { readableFont: "yes" as never }, visual: { contrast: Number.NaN } });

    expect(store.get().ui.uiScale).toBe(2);
    expect(store.get().paceAudio.gameSpeed).toBe(0.25);
    expect(store.get().ui.readableFont).toBe(false);
    expect(store.get().visual.contrast).toBe(1);
  });

  it("tells the developer about settings that do not exist, once each", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const store = new ConfigStore();

    for (let i = 0; i < 2; i += 1) {
      store.update({ visual: { nope: 3 }, sound: {} } as never);
    }

    expect(warn.mock.calls.map(([message]) => /"(.*?)"/.exec(String(message))?.[1])).toEqual([
      "visual.nope",
      "sound",
    ]);
    warn.mockRestore();
  });

  it("keeps the player's switch keys, and never leaves them without one", () => {
    const store = new ConfigStore();
    expect(store.get().input.switchKeys).toEqual(["Space", "Enter", "GamepadButton0"]);

    store.update({ input: { switchKeys: ["KeyB", "KeyB", ""] } });
    expect(store.get().input.switchKeys).toEqual(["KeyB"]);

    store.update({ input: { switchKeys: [] } });
    expect(store.get().input.switchKeys).toEqual(["Space", "Enter", "GamepadButton0"]);
  });

  it("merges map fields key by key and removes keys set to undefined", () => {
    const store = new ConfigStore();

    store.update({ input: { keyBindings: { jump: ["Space"] } } });
    store.update({ input: { keyBindings: { fire: ["KeyF"] } } });
    expect(store.get().input.keyBindings).toEqual({ jump: ["Space"], fire: ["KeyF"] });

    store.update({ input: { keyBindings: { jump: undefined } } });
    expect(store.get().input.keyBindings).toEqual({ fire: ["KeyF"] });
  });

  it("a reset from the pause menu leaves the game paused", () => {
    const store = new ConfigStore();
    store.update({ paceAudio: { paused: true, gameSpeed: 0.5 } });

    store.reset();

    expect(store.get().paceAudio).toMatchObject({ paused: true, gameSpeed: 1 });
  });

  it("restores every default on reset", () => {
    const store = new ConfigStore();
    store.update({ ui: { uiScale: 1.6 } });
    store.togglePreset("noAudio");

    store.reset();

    expect(store.get().ui.uiScale).toBe(1);
    expect(store.get().presets.noAudio).toBe(false);
    expect(store.get().paceAudio.captionsEnabled).toBe(false);
  });
});

describe("presets", () => {
  it("keeps a user value that is already above the preset's", () => {
    const store = new ConfigStore();
    store.update({ ui: { uiScale: 1.8 } });

    store.togglePreset("lowVision");
    expect(store.get().ui.uiScale).toBe(1.8);
    store.togglePreset("lowVision");

    expect(store.get().ui.uiScale).toBe(1.8);
    expect(store.get().ui.readableFont).toBe(false);
  });

  it("restores the values it replaced when disabled", () => {
    const store = new ConfigStore();
    store.update({ ui: { uiScale: 1.3 } });

    store.togglePreset("lowVision");
    expect(store.get().ui.uiScale).toBe(1.5);
    store.togglePreset("lowVision");

    expect(store.get().ui.uiScale).toBe(1.3);
    expect(store.get().visual.contrast).toBe(1);
  });

  it("keeps settings the user changed while the preset was on", () => {
    const store = new ConfigStore();

    store.togglePreset("lowVision");
    store.update({ ui: { uiScale: 1.7 } });
    store.togglePreset("lowVision");

    expect(store.get().ui.uiScale).toBe(1.7);
    expect(store.get().ui.readableFont).toBe(false);
  });

  it("restores values after a page reload", () => {
    const first = new ConfigStore();
    first.update({ ui: { uiScale: 1.2 } });
    first.togglePreset("lowVision");

    const reloaded = new ConfigStore();
    reloaded.togglePreset("lowVision", false);

    expect(reloaded.get().ui.uiScale).toBe(1.2);
  });

  it("falls back to defaults when no backup was saved", () => {
    const store = new ConfigStore();
    store.update({ ui: { uiScale: 1.5, readableFont: true } });
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...saved, presets: { lowVision: true }, _presetBackups: undefined })
    );

    const reloaded = new ConfigStore();
    reloaded.togglePreset("lowVision", false);

    expect(reloaded.get().ui.uiScale).toBe(1);
    expect(reloaded.get().ui.readableFont).toBe(false);
  });

  it("One hand works for an action switched off before, which is off again afterwards", () => {
    const store = new ConfigStore();
    const input = {
      holdToToggle: { sprint: false, "aim.down": false, crouch: true },
      antiMashing: { push: false, pull: false },
    };
    store.update({ input });

    store.togglePreset("oneHand");
    // Without a choice of the player's, the input module asks the preset.
    expect(store.get().input.holdToToggle).toEqual({ crouch: true });
    expect(store.get().input.antiMashing).toEqual({});

    // What the player chooses meanwhile stays, also after a reload.
    store.update({ input: { antiMashing: { pull: true } } });
    const reloaded = new ConfigStore();
    reloaded.togglePreset("oneHand", false);
    expect(reloaded.get().input.holdToToggle).toEqual(input.holdToToggle);
    expect(reloaded.get().input.antiMashing).toEqual({ push: false, pull: true });
  });

  it("photosensitivity limits flashes, calms motion and lowers brightness", () => {
    const store = new ConfigStore();
    store.update({ visual: { reduceMotion: false } });

    store.togglePreset("photosensitivity");

    expect(store.get().presets.photosensitivity).toBe(true);
    expect(store.get().visual.antiFlashEnabled).toBe(true);
    expect(store.get().visual.reduceMotion).toBe(true);
    expect(store.get().visual.brightness).toBe(0.9);

    store.togglePreset("photosensitivity");

    expect(store.get().visual.antiFlashEnabled).toBe(false);
    expect(store.get().visual.reduceMotion).toBe(false);
    expect(store.get().visual.brightness).toBe(1);
  });

  it("photosensitivity never makes a picture the player dimmed brighter", () => {
    const store = new ConfigStore();
    store.update({ visual: { brightness: 0.6 } });

    store.togglePreset("photosensitivity");

    expect(store.get().visual.brightness).toBe(0.6);
  });

  it("applies the full preset through update({ presets })", () => {
    const store = new ConfigStore();

    store.update({ presets: { noAudio: true } });

    expect(store.get().presets.noAudio).toBe(true);
    expect(store.get().paceAudio.captionsEnabled).toBe(true);
    expect(store.get().paceAudio.soundRadarEnabled).toBe(true);
  });

  it("lets explicit settings in the same patch win over the preset", () => {
    const store = new ConfigStore();

    store.update({ presets: { lowVision: true }, ui: { uiScale: 1.25 } });

    expect(store.get().ui.readableFont).toBe(true);
    expect(store.get().ui.uiScale).toBe(1.25);
  });

  it("checks what a saved backup holds, whichever way the preset is turned off", () => {
    const entry = (key: string, before: unknown, applied: unknown): object => ({
      path: ["visual", key],
      before,
      applied,
    });
    const saved = JSON.stringify({
      presets: { photosensitivity: true },
      visual: { brightness: 0.9, antiFlashEnabled: true },
      _presetBackups: {
        photosensitivity: [entry("brightness", 99, 0.9), entry("antiFlashEnabled", "yes", true)],
      },
    });

    for (const turnOff of [
      (store: ConfigStore) => {
        store.update({ presets: { photosensitivity: false } });
      },
      (store: ConfigStore) => {
        store.togglePreset("photosensitivity", false);
      },
    ]) {
      localStorage.setItem(STORAGE_KEY, saved);
      const store = new ConfigStore();
      turnOff(store);
      expect(store.get().visual).toMatchObject({ brightness: 1.5, antiFlashEnabled: false });
    }
  });

  it("does nothing when toggled to its current state", () => {
    const store = new ConfigStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.togglePreset("noAudio", false);

    expect(listener).not.toHaveBeenCalled();
  });
});

describe("persistence", () => {
  it("saves every change and loads it back", () => {
    new ConfigStore().update({ ui: { readableFont: true } });

    expect(new ConfigStore().get().ui.readableFont).toBe(true);
  });

  it("remembers that the player chose, also when the value stays the same", () => {
    new ConfigStore().update({ visual: { reduceMotion: false } });

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as {
      visual: { reduceMotion?: boolean };
    };
    expect(saved.visual.reduceMotion).toBe(false);
  });

  it("a store that was disposed no longer saves over the player's settings", () => {
    const old = new ConfigStore();
    old.dispose();
    new ConfigStore().update({ ui: { uiScale: 1.8 } });

    // A handler left over from before the hot reload.
    old.update({ paceAudio: { paused: true } });

    expect(new ConfigStore().get().ui.uiScale).toBe(1.8);
  });

  it("starts from defaults when storage is corrupted", () => {
    localStorage.setItem(STORAGE_KEY, "{not json");

    expect(new ConfigStore().get().ui.uiScale).toBe(1);
  });
});

describe("listeners", () => {
  it("stay silent when nothing changed, so two stores can follow each other", () => {
    const store = new ConfigStore();
    const listener = vi.fn(({ paceAudio }: { paceAudio: { musicVolume: number } }) => {
      // The game's own store tells SuperAble what it just heard.
      store.update({ paceAudio: { musicVolume: paceAudio.musicVolume } });
    });
    store.subscribe(listener);

    store.update({ paceAudio: { musicVolume: 0.5 } });
    const snapshot = store.get();
    store.update({ paceAudio: { musicVolume: 0.5 } });

    expect(listener).toHaveBeenCalledOnce();
    expect(store.get()).toBe(snapshot);
  });

  it("the last call has the current settings, also when a listener changed one", () => {
    const store = new ConfigStore();
    const seen: boolean[] = [];
    store.subscribe(() => {
      // The game cannot draw outlines: it switches the option off again.
      store.update({ visual: { highContrastOutline: false } });
    });
    store.subscribe(({ visual }) => seen.push(visual.highContrastOutline));

    store.togglePreset("lowVision");

    expect(seen).toEqual([false]);
  });

  it("notifies listeners with the new snapshot until unsubscribed", () => {
    const store = new ConfigStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.update({ ui: { uiScale: 1.1 } });
    const snapshot = store.get();
    unsubscribe();
    store.update({ ui: { uiScale: 1.2 } });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(snapshot);
  });

  it("keeps notifying other listeners when one throws", () => {
    const store = new ConfigStore();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const healthy = vi.fn();
    store.subscribe(() => {
      throw new Error("host bug");
    });
    store.subscribe(healthy);

    store.update({ ui: { uiScale: 1.1 } });

    expect(healthy).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledOnce();
  });
});
