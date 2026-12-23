import type { Object3D } from "three";
import type { ConfigStore } from "../core/store.js";
import { cueDirection, upOf, wordFor, worldPosition } from "./direction.js";
import type { CueDirection, Point } from "./direction.js";
import type {
  ActiveCue,
  AudioChannel,
  AudioCueCategory,
  AudioCueOptions,
  AudioModule,
  CueDirectionWord,
} from "./types.js";

/** How long a cue stays active unless it sets `durationMs`. */
export const DEFAULT_CUE_MS = 4000;
/**
 * Without a `source`, the same sound from further apart than this (radians, as the player hears
 * it) is another one: a marker too many is better than an enemy without one.
 */
const SAME_DIRECTION = Math.PI / 6;
/** Safety cap: past it, the oldest cue makes room for the new one. */
const MAX_ACTIVE_CUES = 32;

const CATEGORIES: ReadonlySet<string> = new Set<AudioCueCategory>([
  "danger",
  "interaction",
  "environment",
  "dialogue",
]);

interface TrackedCue {
  id: number;
  /** What it says: the same for cues that differ only in where they come from. */
  text: string;
  /** Who makes it, if the game said so. */
  source: unknown;
  label: string;
  speaker: string | undefined;
  category: AudioCueCategory;
  /** Where the game said it is; null: at its source, or nowhere. */
  position: Point | null;
  ageMs: number;
  durationMs: number;
  /** How long it has had a line of text; null while another cue says the same. */
  lineMs: number | null;
  /** Its direction in one word when the game last asked. */
  word: CueDirectionWord | null;
}

/** A line of text stays at least this long, also when another cue comes to say the same. */
const SHORTEST_LINE_MS = 1000;

/**
 * Volume channels and audio cues. SuperAble draws nothing: it keeps the list of active cues
 * (what, where from, for how long) and the game draws them in its own style.
 */
export class AudioCues implements AudioModule {
  private readonly cues: TrackedCue[] = [];
  private readonly unsubscribe: () => void;
  private nextId = 1;
  /** Clock of the cues: time only runs while the game is not paused. */
  private lastTick = now();
  private paused: boolean;
  private readonly warned = new Set<string>();

  constructor(
    private readonly store: ConfigStore,
    private readonly view: { readonly camera: unknown; readonly listener: unknown }
  ) {
    this.paused = store.get().paceAudio.paused;
    this.unsubscribe = store.subscribe(({ paceAudio }) => {
      // Count the time up to this change with the pause state it had.
      this.advance();
      this.paused = paceAudio.paused;
      if (!paceAudio.captionsEnabled && !paceAudio.soundRadarEnabled) {
        this.cues.length = 0;
      }
    });
  }

  public getGain(channel: AudioChannel): number {
    const { masterVolume, sfxVolume, musicVolume, voiceVolume } = this.store.get().paceAudio;
    switch (channel) {
      case "sfx":
        return masterVolume * sfxVolume;
      case "music":
        return masterVolume * musicVolume;
      case "voice":
        return masterVolume * voiceVolume;
      default:
        return masterVolume;
    }
  }

  public emitCue(cue: AudioCueOptions): void {
    const { captionsEnabled, soundRadarEnabled } = this.store.get().paceAudio;
    // Checked first: the developer hears about a mistake with captions off, too.
    if (!this.isValid(cue) || (!captionsEnabled && !soundRadarEnabled)) {
      return;
    }
    this.advance();
    const label = cue.label.trim();
    const speaker =
      typeof cue.speaker === "string" && cue.speaker.trim() ? cue.speaker.trim() : undefined;
    const text = `${cue.category}\u0000${speaker ?? ""}\u0000${label}`;
    const { source } = cue;
    if (isObject3D(source)) {
      // Just created or moved, it may not have been drawn there yet.
      source.updateWorldMatrix(true, false);
    }
    // Copy the position: the game may keep moving (or reuse) its own vector.
    const position = cue.position
      ? { x: cue.position.x, y: cue.position.y, z: cue.position.z }
      : null;
    // An invalid duration falls back to the default instead of dropping the cue.
    const durationMs =
      typeof cue.durationMs === "number" && Number.isFinite(cue.durationMs) && cue.durationMs > 0
        ? cue.durationMs
        : DEFAULT_CUE_MS;
    // The same sound again restarts its cue instead of piling up a copy.
    const same = this.cues.find(
      (tracked) =>
        tracked.text === text &&
        tracked.source === source &&
        (source !== undefined || this.isSameWay(tracked.position, position))
    );
    if (same) {
      Object.assign(same, { position, durationMs, ageMs: 0 });
      return;
    }
    if (this.cues.length >= MAX_ACTIVE_CUES) {
      this.cues.shift();
    }
    const { category } = cue;
    this.cues.push({
      id: this.nextId++,
      text,
      source,
      label,
      speaker,
      category,
      position,
      ageMs: 0,
      durationMs,
      lineMs: null,
      word: null,
    });
  }

  public clearCues(source?: AudioCueOptions["source"]): void {
    for (let index = this.cues.length - 1; index >= 0; index--) {
      if (source === undefined || this.cues[index]!.source === source) {
        this.cues.splice(index, 1);
      }
    }
  }

  public getCues(): ReadonlyArray<ActiveCue> {
    const { captionsEnabled, soundRadarEnabled } = this.store.get().paceAudio;
    if (!captionsEnabled && !soundRadarEnabled) {
      return [];
    }
    this.advance();
    const positions = this.cues.map((tracked) => tracked.position ?? worldPosition(tracked.source));
    const directions = this.cues.map((tracked, index) => {
      const direction = this.directionOf(positions[index]!);
      tracked.word = direction && wordFor(direction.angle, tracked.word);
      return direction && Object.freeze({ angle: direction.angle, word: tracked.word! });
    });
    this.writeLines();
    return this.cues.map((tracked, index) => {
      const position = positions[index]!;
      return Object.freeze({
        id: tracked.id,
        label: tracked.label,
        speaker: tracked.speaker,
        category: tracked.category,
        position: position && Object.freeze(position),
        direction: directions[index]!,
        caption: captionsEnabled && tracked.lineMs !== null,
        radar: soundRadarEnabled && position !== null,
        ageMs: tracked.ageMs,
        durationMs: tracked.durationMs,
      });
    });
  }

  public dispose(): void {
    this.unsubscribe();
    this.cues.length = 0;
  }

  /** One line for each text and direction: of the cues that say the same, who has it longest. */
  private writeLines(): void {
    const lineOf = (tracked: TrackedCue): string => `${tracked.text}\u0000${tracked.word ?? ""}`;
    const writers = new Map<string, TrackedCue>();
    for (const tracked of this.cues) {
      const writer = writers.get(lineOf(tracked));
      if (!writer || (tracked.lineMs ?? -1) > (writer.lineMs ?? -1)) {
        writers.set(lineOf(tracked), tracked);
      }
    }
    for (const tracked of this.cues) {
      if (writers.get(lineOf(tracked)) === tracked) {
        tracked.lineMs ??= 0;
      } else if (tracked.lineMs !== null && tracked.lineMs >= SHORTEST_LINE_MS) {
        tracked.lineMs = null;
      }
    }
  }

  private directionOf(position: Point | null): CueDirection | null {
    const { camera, listener } = this.view;
    return position && cueDirection(camera, position, worldPosition(listener), upOf(listener));
  }

  private isSameWay(one: Point | null, other: Point | null): boolean {
    const [a, b] = [this.directionOf(one)?.angle, this.directionOf(other)?.angle];
    if (a === undefined || b === undefined) {
      return a === b;
    }
    const apart = Math.abs(a - b);
    return Math.min(apart, 2 * Math.PI - apart) <= SAME_DIRECTION;
  }

  private isValid(cue: unknown): cue is AudioCueOptions {
    const problem = findProblem(cue);
    if (problem && !this.warned.has(problem)) {
      this.warned.add(problem);
      console.warn(`[SuperAble] emitCue() ignored a sound: ${problem}.`);
    }
    return problem === null;
  }

  /** Moves the cue clock to now (unless paused) and drops the cues whose time is up. */
  private advance(): void {
    const time = now();
    const elapsed = Math.max(0, time - this.lastTick);
    this.lastTick = time;
    if (this.paused || elapsed === 0) {
      return;
    }
    for (let index = this.cues.length - 1; index >= 0; index--) {
      const tracked = this.cues[index]!;
      tracked.ageMs += elapsed;
      if (tracked.lineMs !== null) {
        tracked.lineMs += elapsed;
      }
      if (tracked.ageMs >= tracked.durationMs) {
        this.cues.splice(index, 1);
      }
    }
  }
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function isObject3D(value: unknown): value is Object3D {
  return (value as Partial<Object3D> | null | undefined)?.isObject3D === true;
}

/** What is wrong with a cue, in words, or null when it is fine. */
function findProblem(cue: unknown): string | null {
  const { label, position, category } = (cue ?? {}) as Partial<AudioCueOptions>;
  if (typeof label !== "string" || label.trim() === "") {
    return "it needs a label, the text of its caption";
  }
  if (!CATEGORIES.has(category as string)) {
    return `its category must be ${[...CATEGORIES].join(", ")} (it was "${String(category)}")`;
  }
  if (position && ![position.x, position.y, position.z].every(Number.isFinite)) {
    return `the position of "${label}" must be { x, y, z } with numbers`;
  }
  return null;
}
