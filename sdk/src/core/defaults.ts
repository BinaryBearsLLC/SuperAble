import type { A11yConfig, DeepReadonly, PresetId, SettingRange, SettingRanges } from "./types.js";

export const STORAGE_KEY = "superable_config_v1";

export interface PresetMeta {
  id: PresetId;
  label: string;
  description: string;
  /**
   * False while the SDK does not deliver what the description promises yet: the preset
   * cannot be turned on, and a game's menu should show it as "Coming soon".
   */
  available: boolean;
}

export const PRESET_DEFINITIONS: ReadonlyArray<PresetMeta> = [
  {
    id: "oneHand",
    label: "One hand",
    description: "Press once instead of holding. Hold instead of pressing again and again.",
    available: true,
  },
  {
    id: "lowVision",
    label: "Low vision",
    description:
      "Bigger text and captions in a more readable font, stronger contrast, outlines around important objects.",
    available: true,
  },
  {
    id: "photosensitivity",
    label: "Photosensitivity",
    description: "Limits flashes, calms camera motion, lowers brightness.",
    available: true,
  },
  {
    id: "noAudio",
    label: "No sound",
    description: "Shows sounds as captions and on-screen direction markers.",
    available: true,
  },
];

const range = (min: number, max: number, step: number): SettingRange =>
  Object.freeze({ min, max, step });
const volume = range(0, 1, 0.05);

/** What each numeric setting accepts: values outside are moved to the nearest end. */
export const SETTING_RANGES: SettingRanges = Object.freeze({
  ui: Object.freeze({ uiScale: range(1, 2, 0.1) }),
  paceAudio: Object.freeze({
    gameSpeed: range(0.25, 1, 0.05),
    masterVolume: volume,
    sfxVolume: volume,
    musicVolume: volume,
    voiceVolume: volume,
  }),
  input: Object.freeze({
    deadzone: range(0, 0.6, 0.05),
    sensitivity: range(0.2, 2.5, 0.1),
    oneSwitchIntervalMs: range(500, 10_000, 100),
    dwellTimeMs: range(300, 3000, 100),
  }),
  visual: Object.freeze({ brightness: range(0.5, 1.5, 0.05), contrast: range(0.5, 1.5, 0.05) }),
});

/** Switch interfaces act as a keyboard (Space or Enter) or as a gamepad button. */
export const DEFAULT_SWITCH_KEYS: ReadonlyArray<string> = ["Space", "Enter", "GamepadButton0"];

/** The system's "reduce motion" setting, or null where the browser cannot tell. */
export function getReducedMotionQuery(): MediaQueryList | null {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
  } catch {
    return null;
  }
}

export function createDefaultConfig(): A11yConfig {
  return {
    presets: {
      oneHand: false,
      lowVision: false,
      photosensitivity: false,
      noAudio: false,
    },
    ui: {
      uiScale: 1.0,
      readableFont: false,
    },
    paceAudio: {
      gameSpeed: 1.0,
      paused: false,
      masterVolume: 1.0,
      sfxVolume: 1.0,
      musicVolume: 1.0,
      voiceVolume: 1.0,
      soundRadarEnabled: false,
      captionsEnabled: false,
    },
    input: {
      keyBindings: {},
      holdToToggle: {},
      antiMashing: {},
      deadzone: 0.15,
      sensitivity: 1.0,
      oneSwitchEnabled: false,
      oneSwitchIntervalMs: 1200,
      switchKeys: [...DEFAULT_SWITCH_KEYS],
      eyeGazeMode: false,
      dwellTimeMs: 500,
      webcamHeadTrackingEnabled: false,
    },
    visual: {
      colorblindMode: "none",
      brightness: 1.0,
      contrast: 1.0,
      highContrastOutline: false,
      antiFlashEnabled: false,
      reduceMotion: getReducedMotionQuery()?.matches ?? false,
    },
  };
}

/** One setting changed by a preset: where it lives and the value the preset wants. */
interface PresetEffect {
  path: readonly string[];
  /** `undefined`: takes the key out of a map. */
  value: boolean | number | undefined;
}

/**
 * What a preset changed when it was enabled, so disabling it can restore the
 * user's previous values instead of resetting them to defaults.
 */
export interface PresetBackupEntry {
  path: string[];
  /** Value before the preset was enabled (`undefined` = key was absent from a map). */
  before: unknown;
  /** Value the preset applied. Restored only if the setting still holds this value. */
  applied: unknown;
}

export type PresetBackups = Partial<Record<PresetId, PresetBackupEntry[]>>;

export const PRESET_IDS: ReadonlyArray<PresetId> = PRESET_DEFINITIONS.map((preset) => preset.id);

const ONE_HAND_MAPS = ["holdToToggle", "antiMashing"] as const;

function getPresetEffects(presetId: PresetId, config: DeepReadonly<A11yConfig>): PresetEffect[] {
  switch (presetId) {
    case "oneHand":
      // While it is on, the input module turns on hold-to-toggle and anti-mashing for every
      // action that supports them, unless the player turns one off meanwhile. One that was off
      // from before is forgotten here (until the preset goes off): the preset would do nothing.
      return ONE_HAND_MAPS.flatMap((name) =>
        Object.entries(config.input[name])
          .filter(([, isOn]) => !isOn)
          .map(([action]) => ({ path: ["input", name, action], value: undefined }))
      );
    case "lowVision":
      return [
        { path: ["ui", "uiScale"], value: Math.max(config.ui.uiScale, 1.5) },
        { path: ["ui", "readableFont"], value: true },
        { path: ["visual", "highContrastOutline"], value: true },
        { path: ["visual", "contrast"], value: Math.max(config.visual.contrast, 1.25) },
      ];
    case "photosensitivity":
      return [
        { path: ["visual", "antiFlashEnabled"], value: true },
        { path: ["visual", "reduceMotion"], value: true },
        { path: ["visual", "brightness"], value: Math.min(config.visual.brightness, 0.9) },
      ];
    case "noAudio":
      return [
        { path: ["paceAudio", "soundRadarEnabled"], value: true },
        { path: ["paceAudio", "captionsEnabled"], value: true },
      ];
  }
}

/** Whether a preset may touch this setting (used to validate persisted backups). */
export function isPresetPath(presetId: PresetId, path: readonly string[]): boolean {
  if (presetId === "oneHand") {
    return (
      path.length === 3 && path[0] === "input" && ONE_HAND_MAPS.some((name) => name === path[1])
    );
  }
  return getPresetEffects(presetId, createDefaultConfig()).some(
    (effect) => effect.path.join(".") === path.join(".")
  );
}

function getAtPath(root: unknown, path: readonly string[]): unknown {
  let node: unknown = root;
  for (const key of path) {
    if (typeof node !== "object" || node === null) {
      return undefined;
    }
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

function setAtPath(root: object, path: readonly string[], value: unknown): void {
  let node = root as Record<string, unknown>;
  for (const key of path.slice(0, -1)) {
    node = node[key] as Record<string, unknown>;
  }
  const last = path[path.length - 1]!;
  if (value === undefined) {
    delete node[last];
  } else {
    node[last] = value;
  }
}

export interface PresetChangeResult {
  config: A11yConfig;
  backups: PresetBackups;
}

/**
 * Enables or disables a preset. Enabling records the previous value of every setting
 * it changes; disabling restores those values, except for settings the user changed
 * afterwards (their newer choice wins).
 */
export function applyPresetChange(
  config: DeepReadonly<A11yConfig>,
  backups: DeepReadonly<PresetBackups>,
  presetId: PresetId,
  enabled: boolean
): PresetChangeResult {
  const next = structuredClone(config) as A11yConfig;
  const nextBackups = structuredClone(backups) as PresetBackups;

  if (config.presets[presetId] === enabled) {
    return { config: next, backups: nextBackups };
  }

  if (enabled) {
    const entries: PresetBackupEntry[] = [];
    for (const effect of getPresetEffects(presetId, config)) {
      entries.push({
        path: [...effect.path],
        before: getAtPath(next, effect.path),
        applied: effect.value,
      });
      setAtPath(next, effect.path, effect.value);
    }
    nextBackups[presetId] = entries;
  } else {
    // Without a backup (e.g. state saved by an older version), fall back to defaults.
    const defaults = createDefaultConfig();
    const entries =
      nextBackups[presetId] ??
      getPresetEffects(presetId, config).map((effect) => ({
        path: [...effect.path],
        before: getAtPath(defaults, effect.path),
        applied: getAtPath(next, effect.path),
      }));
    for (const entry of entries) {
      if (Object.is(getAtPath(next, entry.path), entry.applied)) {
        setAtPath(next, entry.path, entry.before);
      }
    }
    delete nextBackups[presetId];
  }

  next.presets[presetId] = enabled;
  return { config: next, backups: nextBackups };
}
