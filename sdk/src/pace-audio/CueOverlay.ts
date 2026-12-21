import type { ConfigStore } from "../core/store.js";
import { cueDirection } from "./direction.js";
import type { CueDirection } from "./direction.js";
import type { AudioCueOptions } from "./types.js";

/** How long a caption stays on screen. */
export const CAPTION_MS = 4000;
/** How long a radar marker stays on screen. */
export const RADAR_MS = 3000;
/** The last part of a cue's life, during which it fades out. */
const FADE_MS = 600;
/** Captions on screen at once (the oldest goes first). */
const MAX_CAPTIONS = 3;

const ARROWS: Record<CueDirection["word"], string> = {
  ahead: "↑",
  behind: "↓",
  left: "←",
  right: "→",
};

interface ShownCue {
  cue: AudioCueOptions;
  key: string;
  since: number;
  caption: { el: HTMLLIElement; arrow: HTMLSpanElement; where: HTMLSpanElement } | null;
  marker: HTMLDivElement | null;
}

/**
 * Draws emitted audio cues inside the SDK's Shadow DOM: captions at the bottom centre and
 * markers on a ring around the screen centre that point at each sound's source. Markers
 * follow the camera every frame while they are visible; nothing runs when no cue is shown.
 */
export class CueOverlay {
  private readonly captionList: HTMLUListElement;
  private readonly radar: HTMLDivElement;
  private readonly cues: ShownCue[] = [];
  private readonly unsubscribe: () => void;
  private frame = 0;

  constructor(
    private readonly layer: HTMLElement,
    private readonly camera: unknown,
    store: ConfigStore
  ) {
    this.layer.setAttribute("aria-hidden", "true");
    this.radar = document.createElement("div");
    this.radar.className = "sa-radar";
    this.captionList = document.createElement("ul");
    this.captionList.className = "sa-captions";
    this.layer.append(this.radar, this.captionList);

    // Turning a feature off removes what it is showing right away.
    this.unsubscribe = store.subscribe(({ paceAudio }) => {
      for (const shown of [...this.cues]) {
        if (shown.caption && !paceAudio.captionsEnabled) {
          shown.caption.el.remove();
          shown.caption = null;
        }
        if (shown.marker && !paceAudio.soundRadarEnabled) {
          shown.marker.remove();
          shown.marker = null;
        }
        this.dropIfEmpty(shown);
      }
    });
  }

  public show(cue: AudioCueOptions, captions: boolean, radar: boolean): void {
    if (!captions && !radar) {
      return;
    }
    // The same sound again replaces its previous caption and marker instead of piling up.
    const key = `${cue.category}:${cue.label}`;
    const previous = this.cues.find((shown) => shown.key === key);
    if (previous) {
      this.remove(previous);
    }

    const shown: ShownCue = { cue, key, since: performance.now(), caption: null, marker: null };
    if (captions) {
      shown.caption = this.createCaption(cue);
      const captionsShown = this.cues.filter((other) => other.caption);
      if (captionsShown.length >= MAX_CAPTIONS) {
        const oldest = captionsShown[0]!;
        oldest.caption?.el.remove();
        oldest.caption = null;
        this.dropIfEmpty(oldest);
      }
    }
    if (radar) {
      shown.marker = this.createMarker(cue);
    }
    this.cues.push(shown);
    this.update(shown, shown.since);
    this.schedule();
  }

  public dispose(): void {
    cancelAnimationFrame(this.frame);
    this.unsubscribe();
    this.cues.length = 0;
    this.layer.replaceChildren();
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    for (const shown of [...this.cues]) {
      this.update(shown, now);
    }
    this.schedule();
  };

  private schedule(): void {
    if (this.frame === 0 && this.cues.length > 0) {
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  private update(shown: ShownCue, now: number): void {
    const age = now - shown.since;
    if (shown.caption && age >= CAPTION_MS) {
      shown.caption.el.remove();
      shown.caption = null;
    }
    if (shown.marker && age >= RADAR_MS) {
      shown.marker.remove();
      shown.marker = null;
    }
    if (this.dropIfEmpty(shown)) {
      return;
    }

    const direction = cueDirection(this.camera, shown.cue.position);
    if (shown.caption) {
      shown.caption.el.style.opacity = String(fade(age, CAPTION_MS));
      shown.caption.arrow.textContent = direction ? ARROWS[direction.word] : "";
      shown.caption.where.textContent = direction ? direction.word : "";
    }
    if (shown.marker) {
      shown.marker.hidden = direction === null;
      if (direction) {
        const radius = Math.min(window.innerWidth, window.innerHeight) * 0.3;
        const x = window.innerWidth / 2 + Math.sin(direction.angle) * radius;
        const y = window.innerHeight / 2 - Math.cos(direction.angle) * radius;
        shown.marker.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
        shown.marker.style.setProperty("--sa-angle", `${direction.angle.toFixed(3)}rad`);
        shown.marker.style.opacity = String(fade(age, RADAR_MS));
      }
    }
  }

  private createCaption(cue: AudioCueOptions): NonNullable<ShownCue["caption"]> {
    const el = document.createElement("li");
    el.className = `sa-caption sa-cue-${cue.category}`;
    const arrow = document.createElement("span");
    arrow.className = "sa-caption-arrow";
    const label = document.createElement("span");
    label.className = "sa-caption-label";
    label.textContent = cue.label;
    const where = document.createElement("span");
    where.className = "sa-caption-where";
    el.append(arrow, label, where);
    this.captionList.appendChild(el);
    return { el, arrow, where };
  }

  private createMarker(cue: AudioCueOptions): HTMLDivElement {
    const marker = document.createElement("div");
    marker.className = `sa-marker sa-cue-${cue.category}`;
    const pointer = document.createElement("span");
    pointer.className = "sa-marker-pointer";
    const label = document.createElement("span");
    label.className = "sa-marker-label";
    label.textContent = cue.label;
    marker.append(pointer, label);
    this.radar.appendChild(marker);
    return marker;
  }

  private remove(shown: ShownCue): void {
    shown.caption?.el.remove();
    shown.marker?.remove();
    shown.caption = null;
    shown.marker = null;
    this.dropIfEmpty(shown);
  }

  /** Forgets a cue once nothing of it is on screen. Returns true if it was dropped. */
  private dropIfEmpty(shown: ShownCue): boolean {
    if (shown.caption || shown.marker) {
      return false;
    }
    const index = this.cues.indexOf(shown);
    if (index !== -1) {
      this.cues.splice(index, 1);
    }
    return true;
  }
}

/** Full opacity, then a linear fade over the last FADE_MS of the cue's life. */
function fade(age: number, lifetime: number): number {
  return Math.max(0, Math.min(1, (lifetime - age) / FADE_MS));
}
