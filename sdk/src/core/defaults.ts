import type { A11yConfig, MenuPosition, PresetId } from "./types.js";

export const STORAGE_KEY = "superable_config_v1";

export interface PresetMeta {
  id: PresetId;
  label: string;
  description: string;
}

export const PRESET_DEFINITIONS: ReadonlyArray<PresetMeta> = [
  {
    id: "oneHand",
    label: "One-Hand",
    description: "Turns hold actions into toggles and eases rapid button presses.",
  },
  {
    id: "lowVision",
    label: "Low Vision",
    description: "Enlarges UI to 150%, enables readable typography, high contrast, and outlines.",
  },
  {
    id: "photosensitivity",
    label: "Photosensitivity",
    description: "Enables flash protection, reduces camera motion, and softens brightness.",
  },
  {
    id: "noAudio",
    label: "No Audio",
    description: "Turns on the visual sound radar and on-screen closed captions.",
  },
];

export const MENU_POSITIONS: ReadonlyArray<{ value: MenuPosition; label: string }> = [
  { value: "top-left", label: "Top Left" },
  { value: "top-right", label: "Top Right" },
  { value: "bottom-left", label: "Bottom Left" },
  { value: "bottom-right", label: "Bottom Right" },
];

export function detectSystemReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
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
      menuPosition: "bottom-right",
    },
    paceAudio: {
      gameSpeed: 1.0,
      paused: false,
      masterVolume: 1.0,
      sfxVolume: 1.0,
      musicVolume: 1.0,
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
      reduceMotion: detectSystemReducedMotion(),
    },
  };
}

export function applyPresetChange(
  config: A11yConfig,
  presetId: PresetId,
  enabled: boolean
): A11yConfig {
  const next: A11yConfig = structuredClone(config);
  next.presets[presetId] = enabled;

  switch (presetId) {
    case "oneHand": {
      if (enabled) {
        next.input.holdToToggle = {
          ...next.input.holdToToggle,
          sprint: true,
          crouch: true,
        };
        next.input.antiMashing = {
          ...next.input.antiMashing,
          jump: true,
          interact: true,
        };
      } else {
        next.input.holdToToggle = {
          ...next.input.holdToToggle,
          sprint: false,
          crouch: false,
        };
        next.input.antiMashing = {
          ...next.input.antiMashing,
          jump: false,
          interact: false,
        };
      }
      break;
    }

    case "lowVision": {
      if (enabled) {
        next.ui.uiScale = Math.max(next.ui.uiScale, 1.5);
        next.ui.readableFont = true;
        next.visual.highContrastOutline = true;
        next.visual.contrast = Math.max(next.visual.contrast, 1.25);
      } else {
        next.ui.uiScale = 1.0;
        next.ui.readableFont = false;
        next.visual.highContrastOutline = false;
        next.visual.contrast = 1.0;
      }
      break;
    }

    case "photosensitivity": {
      if (enabled) {
        next.visual.antiFlashEnabled = true;
        next.visual.reduceMotion = true;
        next.visual.brightness = Math.min(next.visual.brightness, 0.9);
      } else {
        next.visual.antiFlashEnabled = false;
        next.visual.reduceMotion = detectSystemReducedMotion();
        next.visual.brightness = 1.0;
      }
      break;
    }

    case "noAudio": {
      if (enabled) {
        next.paceAudio.soundRadarEnabled = true;
        next.paceAudio.captionsEnabled = true;
      } else {
        next.paceAudio.soundRadarEnabled = false;
        next.paceAudio.captionsEnabled = false;
      }
      break;
    }
  }

  return next;
}
