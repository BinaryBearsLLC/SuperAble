export type AudioChannel = "master" | "sfx" | "music";

export type AudioCueCategory = "danger" | "interaction" | "environment" | "dialogue";

export interface AudioCueOptions {
  /** Short caption describing the sound, e.g. "Alarm beep" or a line of dialogue. */
  label: string;
  /** World-space position of the sound source (any `{ x, y, z }`, e.g. a `Vector3`). */
  position: { readonly x: number; readonly y: number; readonly z: number };
  /** What kind of sound it is: sets the colour and icon of its caption and radar marker. */
  category: AudioCueCategory;
  /**
   * Who is speaking, shown before the label (e.g. "Mara"). Your game decides when: for
   * example only when the speaker changes. Leave it out for sounds that are not speech.
   */
  speaker?: string | undefined;
  /**
   * How long the caption and the radar marker stay on screen, in milliseconds (default:
   * 4000 for the caption, 3000 for the marker). Set it from the length of the line or of the
   * sound. The time does not run while the game is paused.
   */
  durationMs?: number | undefined;
}

/** How the cues of one category look. */
export interface CueCategoryStyle {
  /** Any CSS colour, for the icon, the caption arrow and the radar ring. */
  color?: string | undefined;
  /**
   * A short symbol or emoji shown on every cue of the category (e.g. "⚠"), so the category
   * is not told apart by colour alone. No icon by default.
   */
  icon?: string | undefined;
}

/** How captions and radar markers look. Every field is optional; see `AudioModule.setCueStyle`. */
export interface CueStyle {
  /** Caption text size in CSS pixels at 100% menu size (default 19). The menu size scales it. */
  captionTextSize?: number | undefined;
  /** Caption background: any CSS colour; its alpha is the opacity (default `rgba(12, 13, 16, 0.88)`). */
  captionBackground?: string | undefined;
  /** Colour and icon per category. Defaults: danger red, interaction yellow, environment blue, dialogue white. */
  categories?: { [Category in AudioCueCategory]?: CueCategoryStyle | undefined } | undefined;
}

export interface PaceModule {
  /** Scales a raw frame delta by the player's game speed (0.25–1.0); returns 0 while paused. */
  getDelta(rawDelta: number): number;
  /** True while the player has paused the game from the accessibility menu (or via `togglePause`). */
  isPaused(): boolean;
  /** Pauses or resumes the game. Returns the new paused state. */
  togglePause(): boolean;
}

export interface AudioModule {
  /**
   * Reports a sound the game just played. When the player turned them on, SuperAble shows
   * it as a caption and as a marker on the sound radar pointing towards its source.
   */
  emitCue(cue: AudioCueOptions): void;
  /** Effective volume (0.0–1.0) for a channel: `master` alone, or `master × sfx` / `master × music`. */
  getGain(channel: AudioChannel): number;
  /**
   * Changes how cues look, to fit your game. Each call is merged into the current style: a
   * field you leave out keeps its value, a field set to `undefined` goes back to its default.
   * Invalid values are ignored with a console warning.
   */
  setCueStyle(style: CueStyle): void;
}
