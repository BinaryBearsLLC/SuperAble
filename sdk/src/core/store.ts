import {
  PRESET_DEFINITIONS,
  DEFAULT_SWITCH_KEYS,
  PRESET_IDS,
  SETTING_RANGES,
  STORAGE_KEY,
  applyPresetChange,
  createDefaultConfig,
  getPresetPaths,
  getReducedMotionQuery,
} from "./defaults.js";
import type { PresetBackupEntry, PresetBackups } from "./defaults.js";
import type {
  A11yConfig,
  ColorblindMode,
  ConfigListener,
  DeepPartial,
  DeepReadonly,
  PresetId,
  SettingRange,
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

/** Moves `value` into the range; anything that is not a finite number keeps `current`. */
function inRange(value: unknown, { min, max }: SettingRange, current: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : current;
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
    const { uiScale, readableFont } = raw.ui;
    // Whole percents, so a stepped control shows round numbers.
    next.ui.uiScale =
      Math.round(inRange(uiScale, SETTING_RANGES.ui.uiScale, next.ui.uiScale) * 100) / 100;
    if (typeof readableFont === "boolean") next.ui.readableFont = readableFont;
  }

  if (isPlainObject(raw.paceAudio)) {
    const from = raw.paceAudio;
    const to = next.paceAudio;
    const ranges = SETTING_RANGES.paceAudio;
    for (const name of [
      "gameSpeed",
      "masterVolume",
      "sfxVolume",
      "musicVolume",
      "voiceVolume",
    ] as const) {
      to[name] = inRange(from[name], ranges[name], to[name]);
    }
    for (const name of ["paused", "soundRadarEnabled", "captionsEnabled"] as const) {
      if (typeof from[name] === "boolean") to[name] = from[name];
    }
  }

  if (isPlainObject(raw.input)) {
    const from = raw.input;
    const to = next.input;
    const ranges = SETTING_RANGES.input;
    to.keyBindings = mergeStringArrayMap(from.keyBindings, to.keyBindings);
    to.holdToToggle = mergeBooleanMap(from.holdToToggle, to.holdToToggle);
    to.antiMashing = mergeBooleanMap(from.antiMashing, to.antiMashing);
    for (const name of ["deadzone", "sensitivity"] as const) {
      to[name] = inRange(from[name], ranges[name], to[name]);
    }
    for (const name of ["oneSwitchIntervalMs", "dwellTimeMs"] as const) {
      to[name] = Math.round(inRange(from[name], ranges[name], to[name]));
    }
    for (const name of ["oneSwitchEnabled", "eyeGazeMode", "webcamHeadTrackingEnabled"] as const) {
      if (typeof from[name] === "boolean") to[name] = from[name];
    }
    if (Array.isArray(from.switchKeys)) {
      const keys = from.switchKeys.filter(
        (key): key is string => typeof key === "string" && key !== ""
      );
      // Never without a switch: the player could not get back.
      to.switchKeys = keys.length > 0 ? [...new Set(keys)] : [...DEFAULT_SWITCH_KEYS];
    }
  }

  if (isPlainObject(raw.visual)) {
    const from = raw.visual;
    const to = next.visual;
    const ranges = SETTING_RANGES.visual;
    if (VALID_COLORBLIND_MODES.has(from.colorblindMode as ColorblindMode)) {
      to.colorblindMode = from.colorblindMode as ColorblindMode;
    }
    for (const name of ["brightness", "contrast"] as const) {
      to[name] = inRange(from[name], ranges[name], to[name]);
    }
    for (const name of ["highContrastOutline", "antiFlashEnabled", "reduceMotion"] as const) {
      if (typeof from[name] === "boolean") to[name] = from[name];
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
  private readonly reducedMotion = getReducedMotionQuery();
  private readonly warned = new Set<string>();
  /** The player has not chosen `reduceMotion` in the game: it follows the system. */
  private followsSystem = true;
  /** Settings changed from now on are not saved: they would overwrite those of the next store. */
  private disposed = false;

  constructor(storageKey: string = STORAGE_KEY) {
    this.storageKey = storageKey;
    const loaded = this.loadFromStorage();
    this.followSystem(loaded.config);
    this.reducedMotion?.addEventListener("change", this.onSystemChange);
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
    this.warnUnknown(patch);
    const { presets, ...settings } = patch;
    if (typeof patch.visual?.reduceMotion === "boolean") {
      this.followsSystem = false;
    }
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
    this.followsSystem = true;
    const next = createDefaultConfig();
    // A pause is not a preference: a reset from the pause menu must not start the game behind it.
    next.paceAudio.paused = this.config.paceAudio.paused;
    this.commit(next, {});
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
      if (this.config !== snapshot) {
        // A listener changed a setting: everyone has been told the newer settings by now.
        return;
      }
      try {
        listener(snapshot);
      } catch (error) {
        // A failing host listener must not break the SDK or other listeners.
        console.error("[SuperAble] A config listener threw an error:", error);
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.reducedMotion?.removeEventListener("change", this.onSystemChange);
    this.listeners.clear();
  }

  private followSystem(config: A11yConfig): void {
    if (this.followsSystem) {
      config.visual.reduceMotion =
        config.presets.photosensitivity || (this.reducedMotion?.matches ?? false);
    }
  }

  /** The player changed the system's setting while the game runs. */
  private readonly onSystemChange = (): void => {
    const next = structuredClone(this.config) as A11yConfig;
    this.followSystem(next);
    if (next.visual.reduceMotion !== this.config.visual.reduceMotion) {
      this.config = deepFreeze(next);
      this.notify();
    }
  };

  /** A setting that does not exist is a typing mistake in the game: said once each. */
  private warnUnknown(patch: DeepPartial<A11yConfig>): void {
    const known = this.config as unknown as Record<string, object | undefined>;
    for (const [section, values] of Object.entries(patch)) {
      const names = isPlainObject(values) ? Object.keys(values) : [];
      const fields = known[section];
      const unknown = fields
        ? names.filter((name) => !(name in fields)).map((name) => `${section}.${name}`)
        : [section];
      for (const name of unknown) {
        if (!this.warned.has(name)) {
          this.warned.add(name);
          console.warn(`[SuperAble] updateConfig() ignored "${name}": there is no such setting.`);
        }
      }
    }
  }

  private commit(next: A11yConfig, backups: DeepReadonly<PresetBackups>): void {
    this.followSystem(next);
    const isSame = JSON.stringify(next) === JSON.stringify(this.config);
    if (!isSame) {
      this.config = deepFreeze(next);
    }
    this.backups = deepFreeze(structuredClone(backups) as PresetBackups);
    this.saveToStorage();
    if (!isSame) {
      this.notify();
    }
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
      this.followsSystem = !(
        isPlainObject(parsed) &&
        isPlainObject(parsed.visual) &&
        typeof parsed.visual.reduceMotion === "boolean"
      );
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
    if (this.disposed || typeof window === "undefined" || !("localStorage" in window)) {
      return;
    }
    try {
      // Only what the player chose: next time, the system may have changed its mind.
      const visual = {
        ...this.config.visual,
        reduceMotion: this.followsSystem ? undefined : this.config.visual.reduceMotion,
      };
      window.localStorage.setItem(
        this.storageKey,
        JSON.stringify({ ...this.config, visual, [BACKUPS_FIELD]: this.backups })
      );
    } catch {
      // Ignore quota or privacy-mode storage errors silently
    }
  }
}
