import type { ConfigStore } from "../core/store.js";
import type { CueOverlay } from "./CueOverlay.js";
import type { AudioChannel, AudioCueCategory, AudioCueOptions, AudioModule } from "./types.js";

const CATEGORIES: ReadonlySet<AudioCueCategory> = new Set([
  "danger",
  "interaction",
  "environment",
  "dialogue",
]);

/** Volume channels and audio cues (captions + sound radar). */
export class AudioCues implements AudioModule {
  constructor(
    private readonly store: ConfigStore,
    private readonly overlay: CueOverlay | null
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
    const { captionsEnabled, soundRadarEnabled } = this.store.get().paceAudio;
    if (!this.overlay || (!captionsEnabled && !soundRadarEnabled) || !isValidCue(cue)) {
      return;
    }
    // Copy what is shown: the game may keep moving (or reuse) its own position object.
    const { x, y, z } = cue.position;
    this.overlay.show(
      { label: cue.label.trim(), category: cue.category, position: { x, y, z } },
      captionsEnabled,
      soundRadarEnabled
    );
  }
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
