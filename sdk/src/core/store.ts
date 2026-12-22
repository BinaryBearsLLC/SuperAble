import {
  PRESET_DEFINITIONS,
  PRESET_IDS,
  STORAGE_KEY,
  applyPresetChange,
  createDefaultConfig,
  getPresetPaths,
} from "./defaults.js";
import type { PresetBackupEntry, PresetBackups } from "./defaults.js";
import type {
  A11yConfig,
  ColorblindMode,
  ConfigListener,
  DeepPartial,
  DeepReadonly,
  PresetId,
} from "./types.js";

/** Property of the persisted JSON that holds preset backups (not part of `A11yConfig`). */
const BACKUPS_FIELD = "_presetBackups";

/** Presets the SDK cannot deliver yet: they can never be turned on (see `PresetMeta.available`). */
const UNAVAILABLE_PRESETS: ReadonlySet<PresetId> = new Set(
  PRESET_DEFINITIONS.filter((preset) => !preset.available).map((preset) => preset.id)
);

function warnUnavailable(presetId: PresetId): void {
  console.warn(
    `[SuperAble] The "${presetId}" preset is not available yet, so it stays off ` +
      "(see getPresets(): show it as coming soon)."
  );
}

const VALID_COLORBLIND_MODES: ReadonlySet<ColorblindMode> = new Set([
  "none",
  "protanopia",
  "deuteranopia",
  "tritanopia",
]);

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || Number.isNaN(value) || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Merges a partial map into `base`: arrays/booleans set a key, `undefined`/`null` remove it. */
function mergeStringArrayMap(
  input: unknown,
  base: DeepReadonly<Record<string, string[]>>
): Record<string, string[]> {
  const result = structuredClone(base) as Record<string, string[]>;
  if (!isPlainObject(input)) {
    return result;
  }
  for (const [key, val] of Object.entries(input)) {
    if (val === undefined || val === null) {
      delete result[key];
    } else if (Array.isArray(val)) {
      result[key] = val.filter((item): item is string => typeof item === "string");
    }
  }
  return result;
}

function mergeBooleanMap(
  input: unknown,
  base: DeepReadonly<Record<string, boolean>>
): Record<string, boolean> {
  const result: Record<string, boolean> = { ...base };
  if (!isPlainObject(input)) {
    return result;
  }
  for (const [key, val] of Object.entries(input)) {
    if (val === undefined || val === null) {
      delete result[key];
    } else if (typeof val === "boolean") {
      result[key] = val;
    }
  }
  return result;
}

function sanitizeBackups(raw: unknown, config: DeepReadonly<A11yConfig>): PresetBackups {
  const result: PresetBackups = {};
  if (!isPlainObject(raw)) {
    return result;
  }
  for (const id of PRESET_IDS) {
    const entries = raw[id];
    if (!config.presets[id] || !Array.isArray(entries)) {
      continue;
    }
    const allowedPaths = new Set(getPresetPaths(id));
    const valid: PresetBackupEntry[] = [];
    for (const entry of entries) {
      if (
        isPlainObject(entry) &&
        Array.isArray(entry.path) &&
        entry.path.every((part) => typeof part === "string") &&
        allowedPaths.has(entry.path.join("."))
      ) {
        valid.push({ path: entry.path, before: entry.before, applied: entry.applied });
      }
    }
    result[id] = valid;
  }
  return result;
}

function deepFreeze<T>(value: T): DeepReadonly<T> {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value as DeepReadonly<T>;
}

function sanitizeConfig(raw: unknown, base: DeepReadonly<A11yConfig>): A11yConfig {
  const next = structuredClone(base) as A11yConfig;
  if (!isPlainObject(raw)) {
    return next;
  }

  if (isPlainObject(raw.presets)) {
    const p = raw.presets;
    if (typeof p.oneHand === "boolean") next.presets.oneHand = p.oneHand;
    if (typeof p.lowVision === "boolean") next.presets.lowVision = p.lowVision;
    if (typeof p.photosensitivity === "boolean") {
      next.presets.photosensitivity = p.photosensitivity;
    }
    if (typeof p.noAudio === "boolean") next.presets.noAudio = p.noAudio;
  }

  if (isPlainObject(raw.ui)) {
    const u = raw.ui;
    if (typeof u.uiScale === "number") {
      next.ui.uiScale = Math.round(clamp(u.uiScale, 1.0, 2.0, next.ui.uiScale) * 100) / 100;
    }
    if (typeof u.readableFont === "boolean") {
      next.ui.readableFont = u.readableFont;
    }
  }

  if (isPlainObject(raw.paceAudio)) {
    const pa = raw.paceAudio;
    if (typeof pa.gameSpeed === "number") {
      next.paceAudio.gameSpeed = clamp(pa.gameSpeed, 0.25, 1.0, next.paceAudio.gameSpeed);
    }
    if (typeof pa.paused === "boolean") next.paceAudio.paused = pa.paused;
    if (typeof pa.masterVolume === "number") {
      next.paceAudio.masterVolume = clamp(pa.masterVolume, 0, 1, next.paceAudio.masterVolume);
    }
    if (typeof pa.sfxVolume === "number") {
      next.paceAudio.sfxVolume = clamp(pa.sfxVolume, 0, 1, next.paceAudio.sfxVolume);
    }
    if (typeof pa.musicVolume === "number") {
      next.paceAudio.musicVolume = clamp(pa.musicVolume, 0, 1, next.paceAudio.musicVolume);
    }
    if (typeof pa.voiceVolume === "number") {
      next.paceAudio.voiceVolume = clamp(pa.voiceVolume, 0, 1, next.paceAudio.voiceVolume);
    }
    if (typeof pa.soundRadarEnabled === "boolean") {
      next.paceAudio.soundRadarEnabled = pa.soundRadarEnabled;
    }
    if (typeof pa.captionsEnabled === "boolean") {
      next.paceAudio.captionsEnabled = pa.captionsEnabled;
    }
  }

  if (isPlainObject(raw.input)) {
    const inp = raw.input;
    if (inp.keyBindings !== undefined) {
      next.input.keyBindings = mergeStringArrayMap(inp.keyBindings, next.input.keyBindings);
    }
    if (inp.holdToToggle !== undefined) {
      next.input.holdToToggle = mergeBooleanMap(inp.holdToToggle, next.input.holdToToggle);
    }
    if (inp.antiMashing !== undefined) {
      next.input.antiMashing = mergeBooleanMap(inp.antiMashing, next.input.antiMashing);
    }
    if (typeof inp.deadzone === "number") {
      next.input.deadzone = clamp(inp.deadzone, 0, 0.6, next.input.deadzone);
    }
    if (typeof inp.sensitivity === "number") {
      next.input.sensitivity = clamp(inp.sensitivity, 0.2, 2.5, next.input.sensitivity);
    }
    if (typeof inp.oneSwitchEnabled === "boolean") {
      next.input.oneSwitchEnabled = inp.oneSwitchEnabled;
    }
    if (typeof inp.oneSwitchIntervalMs === "number") {
      next.input.oneSwitchIntervalMs = Math.round(
        clamp(inp.oneSwitchIntervalMs, 500, 3000, next.input.oneSwitchIntervalMs)
      );
    }
    if (typeof inp.eyeGazeMode === "boolean") {
      next.input.eyeGazeMode = inp.eyeGazeMode;
    }
    if (typeof inp.dwellTimeMs === "number") {
      next.input.dwellTimeMs = Math.round(clamp(inp.dwellTimeMs, 300, 800, next.input.dwellTimeMs));
    }
    if (typeof inp.webcamHeadTrackingEnabled === "boolean") {
      next.input.webcamHeadTrackingEnabled = inp.webcamHeadTrackingEnabled;
    }
  }

  if (isPlainObject(raw.visual)) {
    const v = raw.visual;
    if (
      typeof v.colorblindMode === "string" &&
      VALID_COLORBLIND_MODES.has(v.colorblindMode as ColorblindMode)
    ) {
      next.visual.colorblindMode = v.colorblindMode as ColorblindMode;
    }
    if (typeof v.brightness === "number") {
      next.visual.brightness = clamp(v.brightness, 0.5, 1.5, next.visual.brightness);
    }
    if (typeof v.contrast === "number") {
      next.visual.contrast = clamp(v.contrast, 0.5, 1.5, next.visual.contrast);
    }
    if (typeof v.highContrastOutline === "boolean") {
      next.visual.highContrastOutline = v.highContrastOutline;
    }
    if (typeof v.antiFlashEnabled === "boolean") {
      next.visual.antiFlashEnabled = v.antiFlashEnabled;
    }
    if (typeof v.reduceMotion === "boolean") {
      next.visual.reduceMotion = v.reduceMotion;
    }
  }

  return next;
}

export class ConfigStore {
  /** Current state: a deep-frozen snapshot, replaced (never mutated) on every change. */
  private config: DeepReadonly<A11yConfig>;
  private backups: DeepReadonly<PresetBackups>;
  private readonly listeners = new Set<ConfigListener>();
  private readonly storageKey: string;

  constructor(storageKey: string = STORAGE_KEY) {
    this.storageKey = storageKey;
    const loaded = this.loadFromStorage();
    this.config = deepFreeze(loaded.config);
    this.backups = deepFreeze(loaded.backups);
  }

  /** Returns the current frozen snapshot. Cheap: safe to call every frame. */
  public get(): DeepReadonly<A11yConfig> {
    return this.config;
  }

  /**
   * Applies a partial patch. Preset flags in `patch.presets` are applied first (with
   * their effects, exactly like `togglePreset`), then the explicit settings, which win.
   */
  public update(patch: DeepPartial<A11yConfig>): void {
    const { presets, ...settings } = patch;
    let config = this.config;
    let backups = this.backups;
    if (presets) {
      for (const id of PRESET_IDS) {
        const wanted = presets[id];
        if (wanted === true && UNAVAILABLE_PRESETS.has(id)) {
          warnUnavailable(id);
        } else if (typeof wanted === "boolean") {
          ({ config, backups } = applyPresetChange(config, backups, id, wanted));
        }
      }
    }
    // Values restored from a saved backup are checked like any others.
    const checked = sanitizeConfig(config, createDefaultConfig());
    this.commit(sanitizeConfig(settings, checked), backups);
  }

  public togglePreset(presetId: PresetId, force?: boolean): void {
    const enabled = force ?? !this.config.presets[presetId];
    if (enabled === this.config.presets[presetId]) {
      return;
    }
    if (enabled && UNAVAILABLE_PRESETS.has(presetId)) {
      warnUnavailable(presetId);
      return;
    }
    const result = applyPresetChange(this.config, this.backups, presetId, enabled);
    this.commit(sanitizeConfig(result.config, createDefaultConfig()), result.backups);
  }

  public reset(): void {
    this.commit(createDefaultConfig(), {});
  }

  public subscribe(listener: ConfigListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Calls the listeners with the current settings, for changes outside the config that a
   * game's settings screen shows too (e.g. key names once the keyboard layout is known).
   */
  public notify(): void {
    const snapshot = this.config;
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot);
      } catch (error) {
        // A failing host listener must not break the SDK or other listeners.
        console.error("[SuperAble] A config listener threw an error:", error);
      }
    }
  }

  private commit(next: A11yConfig, backups: DeepReadonly<PresetBackups>): void {
    this.config = deepFreeze(next);
    this.backups = deepFreeze(structuredClone(backups) as PresetBackups);
    this.saveToStorage();
    this.notify();
  }

  private loadFromStorage(): { config: A11yConfig; backups: PresetBackups } {
    const defaults = createDefaultConfig();
    if (typeof window === "undefined" || !("localStorage" in window)) {
      return { config: defaults, backups: {} };
    }
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) {
        return { config: defaults, backups: {} };
      }
      const parsed: unknown = JSON.parse(raw);
      const config = sanitizeConfig(parsed, defaults);
      // A pause belongs to one play session: the game never starts frozen after a reload.
      config.paceAudio.paused = false;
      const backups = sanitizeBackups(
        isPlainObject(parsed) ? parsed[BACKUPS_FIELD] : undefined,
        config
      );
      // Saved by an older version while still allowed: turned off, restoring its values.
      let result: { config: A11yConfig; backups: PresetBackups } = { config, backups };
      for (const id of UNAVAILABLE_PRESETS) {
        if (result.config.presets[id]) {
          result = applyPresetChange(result.config, result.backups, id, false);
        }
      }
      return result;
    } catch {
      return { config: defaults, backups: {} };
    }
  }

  private saveToStorage(): void {
    if (typeof window === "undefined" || !("localStorage" in window)) {
      return;
    }
    try {
      window.localStorage.setItem(
        this.storageKey,
        JSON.stringify({ ...this.config, [BACKUPS_FIELD]: this.backups })
      );
    } catch {
      // Ignore quota or privacy-mode storage errors silently
    }
  }
}
