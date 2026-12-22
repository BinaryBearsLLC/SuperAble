export type PresetId = "oneHand" | "lowVision" | "photosensitivity" | "noAudio";

export type ColorblindMode = "none" | "protanopia" | "deuteranopia" | "tritanopia";

/** A preset as a game's menu should offer it (see `SuperAble.getPresets`). */
export interface PresetInfo {
  readonly id: PresetId;
  /** Short name, e.g. "Low vision" (English: translate it if your game does). */
  readonly label: string;
  /** One sentence on what it does for the player. */
  readonly description: string;
  /**
   * False while SuperAble cannot deliver what the description promises yet: the preset stays
   * off whatever the game asks. Show it as "Coming soon", never as a working option.
   */
  readonly available: boolean;
}

export interface A11yPresetsConfig {
  oneHand: boolean;
  lowVision: boolean;
  photosensitivity: boolean;
  noAudio: boolean;
}

/** Player preferences for the game's own interface (menus, HUD, captions): the game applies them. */
export interface A11yUiConfig {
  /** Text and interface size the player wants, as a multiplier (1.0 to 2.0). */
  uiScale: number;
  /** The player wants a high-legibility font with extra letter and word spacing. */
  readableFont: boolean;
}

export interface A11yPaceAudioConfig {
  /** Simulation time scale (0.25 to 1.0). */
  gameSpeed: number;
  /** Global pause state. */
  paused: boolean;
  /** Master gain multiplier (0.0 to 1.0). */
  masterVolume: number;
  /** Sound effects gain multiplier (0.0 to 1.0). */
  sfxVolume: number;
  /** Background music gain multiplier (0.0 to 1.0). */
  musicVolume: number;
  /** Voices and dialogue gain multiplier (0.0 to 1.0). */
  voiceVolume: number;
  /** The player wants to see where sounds come from (see `audio.getCues()`). */
  soundRadarEnabled: boolean;
  /** The player wants sounds shown as captions (see `audio.getCues()`). */
  captionsEnabled: boolean;
}

export interface A11yInputConfig {
  /** Action name -> list of KeyboardEvent.code or Gamepad binding identifiers. */
  keyBindings: Record<string, string[]>;
  /** Actions converted from hold-to-activate into press-to-toggle. */
  holdToToggle: Record<string, boolean>;
  /** Actions where rapid mashing is converted into a single press or sustained hold. */
  antiMashing: Record<string, boolean>;
  /** Analog stick radial deadzone (0.0 to 0.6) to filter tremor/drift. */
  deadzone: number;
  /** Pointer / analog sensitivity multiplier (0.2 to 2.5). */
  sensitivity: number;
  /** Enable One-Switch automatic action scanning bar. */
  oneSwitchEnabled: boolean;
  /** Scanning highlight interval in milliseconds (500 to 3000). */
  oneSwitchIntervalMs: number;
  /** Enable Eye-Gaze / No-Pointer-Lock mode with edge look and dwell clicking. */
  eyeGazeMode: boolean;
  /** Dwell-to-click confirmation duration in milliseconds (300 to 800). */
  dwellTimeMs: number;
  /** Enable lazy-loaded webcam head-tracking via @mediapipe/tasks-vision (default: false). */
  webcamHeadTrackingEnabled: boolean;
}

export interface A11yVisualConfig {
  /** Post-processing color vision deficiency filter. */
  colorblindMode: ColorblindMode;
  /** Brightness (0.5 to 1.5, default 1.0): below 1 dims everything, above 1 lifts dark areas. */
  brightness: number;
  /** Contrast (0.5 to 1.5, default 1.0), around middle grey. */
  contrast: number;
  /** Outlines around the objects the game tagged with `visual.tag()`. */
  highContrastOutline: boolean;
  /** Limit how often and how fast areas of the screen get brighter (photosensitivity). */
  antiFlashEnabled: boolean;
  /** Reduce or disable camera shake and high-motion visual effects. */
  reduceMotion: boolean;
}

export interface A11yConfig {
  presets: A11yPresetsConfig;
  ui: A11yUiConfig;
  paceAudio: A11yPaceAudioConfig;
  input: A11yInputConfig;
  visual: A11yVisualConfig;
}

/**
 * Partial patch accepted by `updateConfig()`. Nested objects are merged; map-like
 * fields (`keyBindings`, `holdToToggle`, `antiMashing`) are merged key by key, and a
 * key set to `undefined` is removed from the map.
 */
export type DeepPartial<T> = {
  [K in keyof T]?:
    | (T[K] extends ReadonlyArray<infer E>
        ? ReadonlyArray<E>
        : T[K] extends object
          ? DeepPartial<T[K]>
          : T[K])
    | undefined;
};

/** Deeply read-only view. Config snapshots returned by the SDK are frozen at runtime. */
export type DeepReadonly<T> =
  T extends ReadonlyArray<infer E>
    ? ReadonlyArray<DeepReadonly<E>>
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

export type ConfigListener = (config: DeepReadonly<A11yConfig>) => void;
