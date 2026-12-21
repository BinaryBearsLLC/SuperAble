import type { ConfigStore } from "../core/store.js";
import type { PaceModule } from "./types.js";

/** Slow motion and global pause, read from the player's settings. */
export class Pace implements PaceModule {
  constructor(private readonly store: ConfigStore) {}

  public getDelta(rawDelta: number): number {
    const { paused, gameSpeed } = this.store.get().paceAudio;
    if (paused || !Number.isFinite(rawDelta) || rawDelta <= 0) {
      return 0;
    }
    return rawDelta * gameSpeed;
  }

  public isPaused(): boolean {
    return this.store.get().paceAudio.paused;
  }

  public togglePause(): boolean {
    const paused = !this.isPaused();
    this.store.update({ paceAudio: { paused } });
    return paused;
  }
}
