import type { ConfigStore } from "../core/store.js";
import type { PaceModule } from "./types.js";

/** Slow motion and global pause, read from the player's settings. */
export class Pace implements PaceModule {
  constructor(private readonly store: ConfigStore) {}

  public getDelta(rawDelta: number): number {
    return Number.isFinite(rawDelta) && rawDelta > 0 ? rawDelta * this.getSpeed() : 0;
  }

  public getSpeed(): number {
    const { paused, gameSpeed } = this.store.get().paceAudio;
    return paused ? 0 : gameSpeed;
  }

  public isPaused(): boolean {
    return this.store.get().paceAudio.paused;
  }

  public setPaused(paused: boolean): void {
    if (paused !== this.isPaused()) {
      this.store.update({ paceAudio: { paused } });
    }
  }

  public togglePause(): boolean {
    this.setPaused(!this.isPaused());
    return this.isPaused();
  }
}
