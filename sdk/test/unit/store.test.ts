import { beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEY, applyPresetChange, createDefaultConfig } from "../../src/core/defaults.js";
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

  it("merges map fields key by key and removes keys set to undefined", () => {
    const store = new ConfigStore();

    store.update({ input: { keyBindings: { jump: ["Space"] } } });
    store.update({ input: { keyBindings: { fire: ["KeyF"] } } });
    expect(store.get().input.keyBindings).toEqual({ jump: ["Space"], fire: ["KeyF"] });

    store.update({ input: { keyBindings: { jump: undefined } } });
    expect(store.get().input.keyBindings).toEqual({ fire: ["KeyF"] });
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

  it("removes the map keys it added (One-Hand)", () => {
    const on = applyPresetChange(createDefaultConfig(), {}, "oneHand", true);
    expect(on.config.input.holdToToggle).toEqual({ sprint: true, crouch: true });

    const off = applyPresetChange(on.config, on.backups, "oneHand", false);

    expect(off.config.input.holdToToggle).toEqual({});
    expect(off.config.input.antiMashing).toEqual({});
  });

  it("never turns on a preset the SDK cannot deliver yet", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const store = new ConfigStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.togglePreset("oneHand");
    store.togglePreset("photosensitivity", true);
    store.update({ presets: { photosensitivity: true }, ui: { uiScale: 1.25 } });

    expect(store.get().presets.oneHand).toBe(false);
    expect(store.get().presets.photosensitivity).toBe(false);
    expect(store.get().visual.antiFlashEnabled).toBe(false);
    expect(store.get().ui.uiScale).toBe(1.25);
    expect(listener).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });

  it("turns off a not-yet-available preset saved by an older version", () => {
    const saved = applyPresetChange(createDefaultConfig(), {}, "photosensitivity", true);
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...saved.config, _presetBackups: saved.backups })
    );

    const store = new ConfigStore();

    expect(store.get().presets.photosensitivity).toBe(false);
    expect(store.get().visual.antiFlashEnabled).toBe(false);
    expect(store.get().visual.brightness).toBe(1);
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

  it("starts from defaults when storage is corrupted", () => {
    localStorage.setItem(STORAGE_KEY, "{not json");

    expect(new ConfigStore().get().ui.uiScale).toBe(1);
  });
});

describe("listeners", () => {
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
