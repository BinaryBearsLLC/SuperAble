import type { ActiveCue, AudioCueCategory, CueDirectionWord, SuperAble } from "superable";

/**
 * How this game draws sound cues. SuperAble only says which cues are active, where they come
 * from and what the player wants shown; the look below (icons, colours, layout, fading) is
 * this game's choice. Every category has an icon, so none is told apart by colour alone.
 */
const LOOK: Record<AudioCueCategory, { icon: string; color: string }> = {
  danger: { icon: "⚠", color: "#ff6b6b" },
  interaction: { icon: "✋", color: "#ffd23f" },
  environment: { icon: "♪", color: "#7cc4ff" },
  dialogue: { icon: "💬", color: "#ffffff" },
};

const ARROWS: Record<CueDirectionWord, string> = {
  ahead: "↑",
  behind: "↓",
  left: "←",
  right: "→",
};

/** This game shows at most 3 captions at once (the newest), fewer when large text fills the screen. */
const MAX_CAPTIONS = 3;
/** The captions grow up from the bottom, as far as this share of the screen's height. */
const CAPTIONS_FROM = 0.62;
/** Space between two captions, and between them and a marker (CSS pixels). */
const GAP = 6;
/** Cues fade out during their last 600 ms. */
const FADE_MS = 600;

interface CueElements {
  caption: { item: HTMLLIElement; arrow: HTMLSpanElement; where: HTMLSpanElement } | null;
  marker: HTMLDivElement | null;
}

function span(className: string, text = ""): HTMLSpanElement {
  const node = document.createElement("span");
  node.className = className;
  node.textContent = text;
  return node;
}

function createCaption(cue: ActiveCue): NonNullable<CueElements["caption"]> {
  const item = document.createElement("li");
  item.className = "caption";
  item.style.setProperty("--cue-color", LOOK[cue.category].color);
  item.appendChild(span("cue-icon", LOOK[cue.category].icon));
  if (cue.speaker) {
    item.appendChild(span("caption-speaker", `${cue.speaker}:`));
  }
  const arrow = span("caption-arrow");
  const where = span("caption-where");
  item.append(span("caption-label", cue.label), arrow, where);
  return { item, arrow, where };
}

function createMarker(cue: ActiveCue): HTMLDivElement {
  const marker = document.createElement("div");
  marker.className = "marker";
  marker.style.setProperty("--cue-color", LOOK[cue.category].color);
  const label = span("marker-label");
  label.append(span("cue-icon", LOOK[cue.category].icon), cue.label);
  marker.append(span("marker-pointer"), label);
  return marker;
}

/** How many captions fit under the middle of the screen, at the player's text size. */
function countThatFit(captions: HTMLElement): number {
  const line = captions.firstElementChild?.getBoundingClientRect().height;
  const room = captions.getBoundingClientRect().bottom - window.innerHeight * CAPTIONS_FROM;
  return line ? Math.min(MAX_CAPTIONS, Math.max(1, Math.floor(room / (line + GAP)))) : MAX_CAPTIONS;
}

/** Returns the function the game loop calls every frame to draw the active cues. */
export function createCueView(a11y: SuperAble): () => void {
  const captions = document.getElementById("captions");
  const radar = document.getElementById("radar");
  const shown = new Map<number, CueElements>();
  if (!captions || !radar) {
    throw new Error("[Demo] Missing #captions or #radar in index.html");
  }

  return () => {
    const cues = a11y.audio.getCues();
    const captioned = new Set(
      cues
        .filter((cue) => cue.caption)
        .slice(-countThatFit(captions))
        .map((cue) => cue.id)
    );

    for (const cue of cues) {
      let view = shown.get(cue.id);
      if (!view) {
        view = { caption: null, marker: null };
        shown.set(cue.id, view);
      }
      const opacity = String(Math.min(1, (cue.durationMs - cue.ageMs) / FADE_MS));

      if (captioned.has(cue.id)) {
        view.caption ??= createCaption(cue);
        if (!view.caption.item.isConnected) {
          captions.appendChild(view.caption.item);
        }
        view.caption.arrow.textContent = cue.direction ? ARROWS[cue.direction.word] : "";
        view.caption.where.textContent = cue.direction?.word ?? "";
        view.caption.item.style.opacity = opacity;
      } else if (view.caption) {
        view.caption.item.remove();
        view.caption = null;
      }

      if (cue.radar && cue.direction) {
        view.marker ??= createMarker(cue);
        if (!view.marker.isConnected) {
          radar.appendChild(view.marker);
        }
        const radius = Math.min(window.innerWidth, window.innerHeight) * 0.3;
        const x = window.innerWidth / 2 + Math.sin(cue.direction.angle) * radius;
        // The markers for what is behind stay above the captions, which would cover them.
        const lowest = captions.getBoundingClientRect().top - view.marker.offsetHeight / 2 - GAP;
        const y = Math.min(window.innerHeight / 2 - Math.cos(cue.direction.angle) * radius, lowest);
        view.marker.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
        view.marker.style.setProperty("--cue-angle", `${cue.direction.angle.toFixed(3)}rad`);
        view.marker.style.opacity = opacity;
      } else if (view.marker) {
        view.marker.remove();
        view.marker = null;
      }
    }

    // Cues that ended (or were turned off): take them off the screen.
    const active = new Set(cues.map((cue) => cue.id));
    for (const [id, view] of shown) {
      if (!active.has(id)) {
        view.caption?.item.remove();
        view.marker?.remove();
        shown.delete(id);
      }
    }
  };
}
