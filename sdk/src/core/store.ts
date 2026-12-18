import {
  STORAGE_KEY,
  applyPresetChange,
  createDefaultConfig,
} from "./defaults.js";
import type {
  A11yConfig,
  ColorblindMode,
  ConfigListener,
  DeepPartial,
  MenuPosition,
  PresetId,
} from "./types.js";

const VALID_MENU_POSITIONS: ReadonlySet<MenuPosition> = new Set([
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
]);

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

function sanitizeStringArrayMap(
  input: unknown,
  fallback: Record<string, string[]>
): Record<string, string[]> {
  if (!isPlainObject(input)) {
    return { ...fallback };
  }
  const result: Record<string, string[]> = {};
  for (const [key, val] of Object.entries(input)) {
    if (Array.isArray(val)) {
      result[key] = val.filter((item): item is string => typeof item === "string");
    }
  }
  return result;
}

function sanitizeBooleanMap(
  input: unknown,
  fallback: Record<string, boolean>
): Record<string, boolean> {
  if (!isPlainObject(input)) {
    return { ...fallback };
  }
  const result: Record<string, boolean> = {};
  for (const [key, val] of Object.entries(input)) {
    if (typeof val === "boolean") {
      result[key] = val;
    }
  }
  return result;
}

function sanitizeConfig(raw: unknown, base: A11yConfig): A11yConfig {
  const next = structuredClone(base);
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
    if (
      typeof u.menuPosition === "string" &&
      VALID_MENU_POSITIONS.has(u.menuPosition as MenuPosition)
    ) {
      next.ui.menuPosition = u.menuPosition as MenuPosition;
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
      next.input.keyBindings = sanitizeStringArrayMap(inp.keyBindings, next.input.keyBindings);
    }
    if (inp.holdToToggle !== undefined) {
      next.input.holdToToggle = sanitizeBooleanMap(inp.holdToToggle, next.input.holdToToggle);
    }
    if (inp.antiMashing !== undefined) {
      next.input.antiMashing = sanitizeBooleanMap(inp.antiMashing, next.input.antiMashing);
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
      next.input.dwellTimeMs = Math.round(
        clamp(inp.dwellTimeMs, 300, 800, next.input.dwellTimeMs)
      );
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
  private config: A11yConfig;
  private readonly listeners = new Set<ConfigListener>();
  private readonly storageKey: string;

  constructor(storageKey: string = STORAGE_KEY) {
    this.storageKey = storageKey;
    this.config = this.loadFromStorage();
  }

  public get(): Readonly<A11yConfig> {
    return structuredClone(this.config);
  }

  public update(patch: DeepPartial<A11yConfig>): void {
    const merged = sanitizeConfig(patch, this.config);
    this.commit(merged);
  }

  public togglePreset(presetId: PresetId, force?: boolean): void {
    const nextState = force ?? !this.config.presets[presetId];
    const updated = applyPresetChange(this.config, presetId, nextState);
    this.commit(sanitizeConfig(updated, createDefaultConfig()));
  }

  public reset(): void {
    const defaults = createDefaultConfig();
    this.commit(defaults);
  }

  public subscribe(listener: ConfigListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private commit(next: A11yConfig): void {
    this.config = next;
    this.saveToStorage(next);
    const snapshot = this.get();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private loadFromStorage(): A11yConfig {
    const defaults = createDefaultConfig();
    if (typeof window === "undefined" || !("localStorage" in window)) {
      return defaults;
    }
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) {
        return defaults;
      }
      const parsed: unknown = JSON.parse(raw);
      return sanitizeConfig(parsed, defaults);
    } catch {
      return defaults;
    }
  }

  private saveToStorage(config: A11yConfig): void {
    if (typeof window === "undefined" || !("localStorage" in window)) {
      return;
    }
    try {
      window.localStorage.setItem(this.storageKey, JSON.stringify(config));
    } catch {
      // Ignore quota or privacy-mode storage errors silently
    }
  }
}
