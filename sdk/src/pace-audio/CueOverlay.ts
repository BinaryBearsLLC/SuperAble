import type { ConfigStore } from "../core/store.js";
import { cueDirection } from "./direction.js";
import type { CueDirection } from "./direction.js";
import type { AudioCueCategory, AudioCueOptions, CueStyle } from "./types.js";

/** How long a caption stays on screen unless the cue sets `durationMs`. */
export const CAPTION_MS = 4000;
/** How long a radar marker stays on screen unless the cue sets `durationMs`. */
export const RADAR_MS = 3000;
/** The last part of a cue's life, during which it fades out. */
const FADE_MS = 600;
/** Captions on screen at once (the oldest goes first). */
const MAX_CAPTIONS = 3;

export const CUE_CATEGORIES: ReadonlyArray<AudioCueCategory> = [
  "danger",
  "interaction",
  "environment",
  "dialogue",
];

const ARROWS: Record<CueDirection["word"], string> = {
  ahead: "↑",
  behind: "↓",
  left: "←",
  right: "→",
};

interface ShownCue {
  cue: AudioCueOptions;
  key: string;
  /** Time the cue has been on screen while the game was not paused. */
  age: number;
  /** Timestamp of the last update, to measure the next step of `age`. */
  last: number;
  captionMs: number;
  markerMs: number;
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
  private readonly icons = new Map<AudioCueCategory, string>();
  private readonly unsubscribe: () => void;
  private frame = 0;

  constructor(
    private readonly layer: HTMLElement,
    private readonly camera: unknown,
    private readonly store: ConfigStore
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
    const key = `${cue.category}:${cue.speaker ?? ""}:${cue.label}`;
    const previous = this.cues.find((shown) => shown.key === key);
    if (previous) {
      this.remove(previous);
    }

    const now = performance.now();
    const shown: ShownCue = {
      cue,
      key,
      age: 0,
      last: now,
      captionMs: cue.durationMs ?? CAPTION_MS,
      markerMs: cue.durationMs ?? RADAR_MS,
      caption: null,
      marker: null,
    };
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
    this.update(shown, now);
    this.schedule();
  }

  /** Applies an already validated style patch (`undefined` = back to the default). */
  public setStyle(style: CueStyle): void {
    if ("captionTextSize" in style) {
      this.setVar("--sa-caption-size", style.captionTextSize?.toString());
    }
    if ("captionBackground" in style) {
      this.setVar("--sa-caption-bg", style.captionBackground);
    }
    for (const category of CUE_CATEGORIES) {
      const categoryStyle = style.categories?.[category];
      if (!style.categories || !(category in style.categories)) {
        continue;
      }
      if (!categoryStyle || "color" in categoryStyle) {
        this.setVar(`--sa-cue-${category}`, categoryStyle?.color);
      }
      if (!categoryStyle || "icon" in categoryStyle) {
        if (categoryStyle?.icon) {
          this.icons.set(category, categoryStyle.icon);
        } else {
          this.icons.delete(category);
        }
      }
    }
  }

  public hasIcon(category: AudioCueCategory): boolean {
    return this.icons.has(category);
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
    // A paused game stops the clock: captions wait for the player.
    if (!this.store.get().paceAudio.paused) {
      shown.age += Math.max(0, now - shown.last);
    }
    shown.last = now;
    const { age } = shown;

    if (shown.caption && age >= shown.captionMs) {
      shown.caption.el.remove();
      shown.caption = null;
    }
    if (shown.marker && age >= shown.markerMs) {
      shown.marker.remove();
      shown.marker = null;
    }
    if (this.dropIfEmpty(shown)) {
      return;
    }

    const direction = cueDirection(this.camera, shown.cue.position);
    if (shown.caption) {
      shown.caption.el.style.opacity = String(fade(age, shown.captionMs));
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
        shown.marker.style.opacity = String(fade(age, shown.markerMs));
      }
    }
  }

  private createCaption(cue: AudioCueOptions): NonNullable<ShownCue["caption"]> {
    const el = document.createElement("li");
    el.className = `sa-caption sa-cue-${cue.category}`;
    this.appendIcon(el, cue.category);
    if (cue.speaker) {
      el.appendChild(span("sa-caption-speaker", cue.speaker));
    }
    const arrow = span("sa-caption-arrow");
    const where = span("sa-caption-where");
    el.append(span("sa-caption-label", cue.label), arrow, where);
    this.captionList.appendChild(el);
    return { el, arrow, where };
  }

  private createMarker(cue: AudioCueOptions): HTMLDivElement {
    const marker = document.createElement("div");
    marker.className = `sa-marker sa-cue-${cue.category}`;
    const label = span("sa-marker-label");
    this.appendIcon(label, cue.category);
    label.append(cue.label);
    marker.append(span("sa-marker-pointer"), label);
    this.radar.appendChild(marker);
    return marker;
  }

  private appendIcon(parent: HTMLElement, category: AudioCueCategory): void {
    const icon = this.icons.get(category);
    if (icon) {
      parent.appendChild(span("sa-cue-icon", icon));
    }
  }

  private setVar(name: string, value: string | undefined): void {
    if (value === undefined) {
      this.layer.style.removeProperty(name);
    } else {
      this.layer.style.setProperty(name, value);
    }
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

function span(className: string, text?: string): HTMLSpanElement {
  const node = document.createElement("span");
  node.className = className;
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

/** Full opacity, then a linear fade over the end of the cue's life. */
function fade(age: number, lifetime: number): number {
  const fadeMs = Math.min(FADE_MS, lifetime / 2);
  return Math.max(0, Math.min(1, (lifetime - age) / fadeMs));
}
