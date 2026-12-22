import type { ConfigStore } from "../core/store.js";
import { cueDirection } from "./direction.js";
import type {
  ActiveCue,
  AudioChannel,
  AudioCueCategory,
  AudioCueOptions,
  AudioModule,
} from "./types.js";

/** How long a cue stays active unless it sets `durationMs`. */
export const DEFAULT_CUE_MS = 4000;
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
  key: string;
  label: string;
  speaker: string | undefined;
  category: AudioCueCategory;
  position: { x: number; y: number; z: number };
  ageMs: number;
  durationMs: number;
}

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

  constructor(
    private readonly store: ConfigStore,
    private readonly getCamera: () => unknown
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
    if ((!captionsEnabled && !soundRadarEnabled) || !isValidCue(cue)) {
      return;
    }
    this.advance();
    const label = cue.label.trim();
    const speaker =
      typeof cue.speaker === "string" && cue.speaker.trim() ? cue.speaker.trim() : undefined;
    // The same sound again restarts its cue instead of piling up a copy.
    const key = `${cue.category}\u0000${speaker ?? ""}\u0000${label}`;
    const previous = this.cues.findIndex((tracked) => tracked.key === key);
    if (previous !== -1) {
      this.cues.splice(previous, 1);
    } else if (this.cues.length >= MAX_ACTIVE_CUES) {
      this.cues.shift();
    }
    // Copy the position: the game may keep moving (or reuse) its own object.
    const { x, y, z } = cue.position;
    this.cues.push({
      id: this.nextId++,
      key,
      label,
      speaker,
      category: cue.category,
      position: { x, y, z },
      ageMs: 0,
      // An invalid duration falls back to the default instead of dropping the cue.
      durationMs:
        typeof cue.durationMs === "number" && Number.isFinite(cue.durationMs) && cue.durationMs > 0
          ? cue.durationMs
          : DEFAULT_CUE_MS,
    });
  }

  public getCues(): ReadonlyArray<ActiveCue> {
    const { captionsEnabled, soundRadarEnabled } = this.store.get().paceAudio;
    if (!captionsEnabled && !soundRadarEnabled) {
      return [];
    }
    this.advance();
    return this.cues.map((tracked) =>
      Object.freeze({
        id: tracked.id,
        label: tracked.label,
        speaker: tracked.speaker,
        category: tracked.category,
        position: Object.freeze({ ...tracked.position }),
        direction: freezeDirection(cueDirection(this.getCamera(), tracked.position)),
        caption: captionsEnabled,
        radar: soundRadarEnabled,
        ageMs: tracked.ageMs,
        durationMs: tracked.durationMs,
      })
    );
  }

  public dispose(): void {
    this.unsubscribe();
    this.cues.length = 0;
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
      if (tracked.ageMs >= tracked.durationMs) {
        this.cues.splice(index, 1);
      }
    }
  }
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function freezeDirection(direction: ActiveCue["direction"]): ActiveCue["direction"] {
  return direction ? Object.freeze({ angle: direction.angle, word: direction.word }) : null;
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
