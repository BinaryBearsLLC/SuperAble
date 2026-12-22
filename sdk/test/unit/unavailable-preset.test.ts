import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as Defaults from "../../src/core/defaults.js";
import { STORAGE_KEY, applyPresetChange, createDefaultConfig } from "../../src/core/defaults.js";
import { ConfigStore } from "../../src/core/store.js";

/**
 * Every preset is available today. A preset whose features are not built yet is listed with
 * `available: false`: here one is marked that way, to check that it can never be turned on.
 */
vi.mock("../../src/core/defaults.js", async (importOriginal) => {
  const original = await importOriginal<typeof Defaults>();
  return {
    ...original,
    PRESET_DEFINITIONS: original.PRESET_DEFINITIONS.map((preset) =>
      preset.id === "photosensitivity" ? { ...preset, available: false } : preset
    ),
  };
});

beforeEach(() => {
  localStorage.clear();
});

describe("a preset the SDK cannot deliver yet", () => {
  it("is never turned on", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const store = new ConfigStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.togglePreset("photosensitivity");
    store.togglePreset("photosensitivity", true);
    store.update({ presets: { photosensitivity: true }, ui: { uiScale: 1.25 } });

    expect(store.get().presets.photosensitivity).toBe(false);
    expect(store.get().visual.antiFlashEnabled).toBe(false);
    expect(store.get().ui.uiScale).toBe(1.25);
    expect(listener).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });

  it("is turned off when it was saved by an older version", () => {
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

  it("leaves the other presets working", () => {
    const store = new ConfigStore();

    store.togglePreset("noAudio");

    expect(store.get().presets.noAudio).toBe(true);
  });
});
