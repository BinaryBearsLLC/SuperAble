/** Volume channels: everything, sound effects, music, and voices/dialogue. */
export type AudioChannel = "master" | "sfx" | "music" | "voice";

export type AudioCueCategory = "danger" | "interaction" | "environment" | "dialogue";

export type CueDirectionWord = "ahead" | "behind" | "left" | "right";

export interface AudioCueOptions {
  /** Short caption describing the sound, e.g. "Alarm beep" or a line of dialogue. */
  label: string;
  /** World-space position of the sound source (any `{ x, y, z }`, e.g. a `Vector3`). */
  position: { readonly x: number; readonly y: number; readonly z: number };
  /** What kind of sound it is. The game decides how each category looks. */
  category: AudioCueCategory;
  /**
   * Who is speaking (e.g. "Mara"). Your game decides when to set it, for example only when
   * the speaker changes. Leave it out for sounds that are not speech.
   */
  speaker?: string | undefined;
  /**
   * How long the cue stays active, in milliseconds (default 4000). Set it from the length of
   * the line or of the sound. The time does not run while the game is paused.
   */
  durationMs?: number | undefined;
}

/** A sound to show right now. Draw it any way that fits your game. */
export interface ActiveCue {
  /** Stable while the cue is active: use it as a key to reuse what you draw. */
  readonly id: number;
  readonly label: string;
  readonly speaker: string | undefined;
  readonly category: AudioCueCategory;
  /** World-space position of the source, as emitted. */
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  /**
   * Where the sound is compared with where the camera looks, or `null` if the sound is on the
   * camera itself. `angle` is in radians around the view axis: 0 ahead, +π/2 right, ±π
   * behind, -π/2 left. `word` is the same direction in one word, for captions.
   */
  readonly direction: { readonly angle: number; readonly word: CueDirectionWord } | null;
  /** The player wants captions: show this cue as text. */
  readonly caption: boolean;
  /** The player wants the sound radar: show where this cue comes from. */
  readonly radar: boolean;
  /** Time the cue has been active (not counting pauses), in milliseconds. */
  readonly ageMs: number;
  /** Total time the cue stays active, in milliseconds. */
  readonly durationMs: number;
}

export interface PaceModule {
  /** Scales a raw frame delta by the player's game speed (0.25–1.0); returns 0 while paused. */
  getDelta(rawDelta: number): number;
  /** True while the game is paused (set by the player through your menu, or `togglePause`). */
  isPaused(): boolean;
  /** Pauses or resumes the game. Returns the new paused state. */
  togglePause(): boolean;
}

export interface AudioModule {
  /**
   * Reports a sound the game just played. While the player has captions or the sound radar
   * on, it becomes an active cue (see `getCues`); otherwise it is ignored.
   */
  emitCue(cue: AudioCueOptions): void;
  /**
   * The cues to show right now, oldest first. Call it every frame and draw them your way:
   * captions from `label`/`speaker`, radar markers from `direction`. Empty when the player has
   * both captions and the sound radar off.
   */
  getCues(): ReadonlyArray<ActiveCue>;
  /**
   * Effective volume (0.0–1.0) for a channel: `master` alone, or `master × sfx`,
   * `master × music`, `master × voice`.
   */
  getGain(channel: AudioChannel): number;
}
