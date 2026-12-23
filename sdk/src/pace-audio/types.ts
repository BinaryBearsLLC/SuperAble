/** Volume channels: everything, sound effects, music, and voices/dialogue. */
export type AudioChannel = "master" | "sfx" | "music" | "voice";

export type AudioCueCategory = "danger" | "interaction" | "environment" | "dialogue";

export type CueDirectionWord = "ahead" | "behind" | "left" | "right";

export interface AudioCueOptions {
  /** Short caption describing the sound, e.g. "Alarm beep" or a line of dialogue. */
  label: string;
  /**
   * World-space position of the sound (any `{ x, y, z }`, e.g. a `Vector3`), as it is now. A
   * sound without a place (music, a narrator, the player's own gun) has neither `position` nor
   * a Three.js object as `source`: it gets a caption and no radar marker.
   */
  position?: { readonly x: number; readonly y: number; readonly z: number } | undefined;
  /**
   * Who or what makes the sound: a Three.js object, or any id or object that stays the same.
   * The same sound from different sources gives one cue each. A Three.js object also gives the
   * position, if there is none, and the cue follows it as it moves.
   */
  source?: object | string | number | undefined;
  /** What kind of sound it is. The game decides how each category looks. */
  category: AudioCueCategory;
  /**
   * Who is speaking (e.g. "Mara"). Your game decides when to set it, for example only when
   * the speaker changes. Leave it out for sounds that are not speech.
   */
  speaker?: string | undefined;
  /**
   * How long the cue stays active, in milliseconds (default 4000). Set it from the length of
   * the line or of the sound. The time does not run while the game is paused
   * (`pace.setPaused`); slow motion does not change it, because reading takes the same time.
   */
  durationMs?: number | undefined;
}

/** A sound to show right now. Draw it any way that fits your game. */
export interface ActiveCue {
  /**
   * Stable while the cue is active, also when its sound repeats: use it as a key to reuse what
   * you draw.
   */
  readonly id: number;
  readonly label: string;
  readonly speaker: string | undefined;
  readonly category: AudioCueCategory;
  /** World-space position of the source, or `null` for a sound without a place. */
  readonly position: { readonly x: number; readonly y: number; readonly z: number } | null;
  /**
   * Where the sound is compared with where the camera looks, over the ground (height does not
   * count), or `null` if it has no place or is on the player. `angle` is in radians: 0 ahead, +π/2 right, ±π behind, -π/2 left. `word` is
   * the same direction in one word, for captions. Measured from the camera, or from the
   * character if the game set `a11y.listener`.
   */
  readonly direction: { readonly angle: number; readonly word: CueDirectionWord } | null;
  /**
   * The player wants captions: show this cue as text, with the word of its direction. When
   * several sources make the same sound in the same direction (three enemies walking ahead),
   * only one of the cues has it, so the line is there once.
   */
  readonly caption: boolean;
  /** The player wants the sound radar, and the sound has a place: show where it comes from. */
  readonly radar: boolean;
  /** Time the cue has been active (not counting pauses), in milliseconds. */
  readonly ageMs: number;
  /** Total time the cue stays active, in milliseconds. */
  readonly durationMs: number;
}

export interface PaceModule {
  /** Scales a raw frame delta by the player's game speed (0.25–1.0); returns 0 while paused. */
  getDelta(rawDelta: number): number;
  /**
   * The player's game speed as a number (0.25 to 1), or 0 while paused: for what takes a speed
   * and not a time, such as a tween library's `timeScale` or a sound's `playbackRate`.
   */
  getSpeed(): number;
  /** True while the game is paused (set by the player through your menu, or `togglePause`). */
  isPaused(): boolean;
  /** Pauses or resumes the game. Returns the new paused state. */
  togglePause(): boolean;
  /**
   * Tells SuperAble that the game is paused or not. A game with a pause of its own calls it
   * whenever that changes, so that captions wait too.
   */
  setPaused(paused: boolean): void;
}

export interface AudioModule {
  /**
   * Reports a sound the game just played. While the player has captions or the sound radar
   * on, it becomes an active cue (see `getCues`); otherwise it is ignored. When the sound is
   * already there (same label, speaker and category, from the same `source`; without one, from
   * about the same direction), its cue starts again at the new place.
   */
  emitCue(cue: AudioCueOptions): void;
  /**
   * Forgets the active cues: when the player restarts, or leaves a level. With a `source`, only
   * the cues of that one: the enemy died before the attack it announced, or goes back to a pool.
   */
  clearCues(source?: AudioCueOptions["source"]): void;
  /**
   * The cues to show right now, in the order their sounds began (at most 32). Call it every
   * frame and draw them your way: captions from `label`/`speaker`, radar markers from `direction`. Empty when the player has
   * both captions and the sound radar off.
   */
  getCues(): ReadonlyArray<ActiveCue>;
  /**
   * Effective volume (0.0–1.0) for a channel: `master` alone, or `master × sfx`,
   * `master × music`, `master × voice`.
   */
  getGain(channel: AudioChannel): number;
}
