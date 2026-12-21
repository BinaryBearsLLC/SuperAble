import type { ConfigStore } from "../core/store.js";
import { CUE_CATEGORIES } from "./CueOverlay.js";
import type { CueOverlay } from "./CueOverlay.js";
import type {
  AudioChannel,
  AudioCueCategory,
  AudioCueOptions,
  AudioModule,
  CueCategoryStyle,
  CueStyle,
} from "./types.js";

const CATEGORIES: ReadonlySet<string> = new Set(CUE_CATEGORIES);

/** Volume channels and audio cues (captions + sound radar). */
export class AudioCues implements AudioModule {
  /** Categories already reported as told apart by colour alone (debug hint, once each). */
  private readonly colourOnlyReported = new Set<AudioCueCategory>();

  constructor(
    private readonly store: ConfigStore,
    private readonly overlay: CueOverlay | null,
    private readonly debug = false
  ) {}

  public getGain(channel: AudioChannel): number {
    const { masterVolume, sfxVolume, musicVolume } = this.store.get().paceAudio;
    switch (channel) {
      case "sfx":
        return masterVolume * sfxVolume;
      case "music":
        return masterVolume * musicVolume;
      default:
        return masterVolume;
    }
  }

  public emitCue(cue: AudioCueOptions): void {
    if (!isValidCue(cue)) {
      return;
    }
    this.hintColourOnly(cue.category);
    const { captionsEnabled, soundRadarEnabled } = this.store.get().paceAudio;
    if (!this.overlay || (!captionsEnabled && !soundRadarEnabled)) {
      return;
    }
    // Copy what is shown: the game may keep moving (or reuse) its own position object.
    const { x, y, z } = cue.position;
    const shown: AudioCueOptions = {
      label: cue.label.trim(),
      category: cue.category,
      position: { x, y, z },
    };
    const speaker = typeof cue.speaker === "string" ? cue.speaker.trim() : "";
    if (speaker) {
      shown.speaker = speaker;
    }
    // An invalid duration falls back to the default instead of dropping the cue.
    if (
      typeof cue.durationMs === "number" &&
      Number.isFinite(cue.durationMs) &&
      cue.durationMs > 0
    ) {
      shown.durationMs = cue.durationMs;
    }
    this.overlay.show(shown, captionsEnabled, soundRadarEnabled);
  }

  public setCueStyle(style: CueStyle): void {
    if (typeof style !== "object" || style === null) {
      warn("setCueStyle() expects an object.");
      return;
    }
    const patch: CueStyle = {};
    if ("captionTextSize" in style) {
      const size = style.captionTextSize;
      if (size === undefined || (typeof size === "number" && Number.isFinite(size) && size > 0)) {
        patch.captionTextSize = size;
      } else {
        warn(`captionTextSize must be a positive number of pixels, got ${String(size)}.`);
      }
    }
    if ("captionBackground" in style) {
      const background = style.captionBackground;
      if (background === undefined || isColour(background)) {
        patch.captionBackground = background;
      } else {
        warn(`captionBackground must be a CSS colour, got ${String(background)}.`);
      }
    }
    if ("categories" in style && style.categories !== undefined) {
      const categories: NonNullable<CueStyle["categories"]> = {};
      for (const [category, categoryStyle] of Object.entries(style.categories)) {
        if (!CATEGORIES.has(category)) {
          warn(`Unknown cue category "${category}".`);
          continue;
        }
        categories[category as AudioCueCategory] = sanitizeCategoryStyle(category, categoryStyle);
      }
      patch.categories = categories;
    } else if ("categories" in style) {
      // `categories: undefined` resets every category.
      const categories: NonNullable<CueStyle["categories"]> = {};
      for (const category of CUE_CATEGORIES) {
        categories[category] = undefined;
      }
      patch.categories = categories;
    }
    this.overlay?.setStyle(patch);
  }

  /** With `debug: true`, points out once per category that only its colour tells it apart. */
  private hintColourOnly(category: AudioCueCategory): void {
    if (!this.debug || this.overlay?.hasIcon(category) || this.colourOnlyReported.has(category)) {
      return;
    }
    this.colourOnlyReported.add(category);
    console.info(
      `[SuperAble] Cues in the "${category}" category have no icon, so only their colour ` +
        `tells the category apart. Give it one with ` +
        `a11y.audio.setCueStyle({ categories: { ${category}: { icon: "…" } } }).`
    );
  }
}

function sanitizeCategoryStyle(
  category: string,
  style: CueCategoryStyle | undefined
): CueCategoryStyle | undefined {
  if (style === undefined) {
    return undefined;
  }
  const result: CueCategoryStyle = {};
  if ("color" in style) {
    if (style.color === undefined || isColour(style.color)) {
      result.color = style.color;
    } else {
      warn(`categories.${category}.color must be a CSS colour, got ${String(style.color)}.`);
    }
  }
  if ("icon" in style) {
    if (style.icon === undefined || typeof style.icon === "string") {
      result.icon = style.icon?.trim() || undefined;
    } else {
      warn(`categories.${category}.icon must be a string, got ${String(style.icon)}.`);
    }
  }
  return result;
}

function isColour(value: unknown): value is string {
  if (typeof value !== "string" || value.trim() === "") {
    return false;
  }
  return typeof CSS === "undefined" || typeof CSS.supports !== "function"
    ? true
    : CSS.supports("color", value);
}

function warn(message: string): void {
  console.warn(`[SuperAble] ${message}`);
}

function isValidCue(cue: unknown): cue is AudioCueOptions {
  if (typeof cue !== "object" || cue === null) {
    return false;
  }
  const { label, position, category } = cue as Partial<AudioCueOptions>;
  return (
    typeof label === "string" &&
    label.trim() !== "" &&
    typeof category === "string" &&
    CATEGORIES.has(category) &&
    typeof position === "object" &&
    position !== null &&
    [position.x, position.y, position.z].every(Number.isFinite)
  );
}
