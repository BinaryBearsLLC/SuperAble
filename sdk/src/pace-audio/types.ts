export type AudioChannel = "master" | "sfx" | "music";

export type AudioCueCategory = "danger" | "interaction" | "environment" | "dialogue";

export interface AudioCueOptions {
  /** Short caption describing the sound, e.g. "Alarm beep" or a line of dialogue. */
  label: string;
  /** World-space position of the sound source (any `{ x, y, z }`, e.g. a `Vector3`). */
  position: { readonly x: number; readonly y: number; readonly z: number };
  /** What kind of sound it is: sets the colour of its caption arrow and radar marker. */
  category: AudioCueCategory;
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
}
