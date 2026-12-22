import { adjust, CONTROLS, isEnabled, isSlider, isTextField, setSliderAt } from "./controls.js";
import { findScroll } from "./scroll.js";
import type { Scroll } from "./scroll.js";
import type { DwellState } from "./types.js";

/** Share of the canvas, on each side, where the pointer turns the camera. */
const EDGE_BAND = 0.2;

/** A list moves on by no more than this in one step, also after a slow frame. */
const MAX_SCROLL_STEP_MS = 100;
/** A list that has not moved for this long is at its end, whatever its numbers say. */
const STUCK_MS = 1000;

/** On a slider, a pointer that moves less than this share of its width is resting. */
const REST_SHARE = 0.05;
const REST_PIXELS = 16;

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** The innermost element at this place, also inside a game UI built in a shadow tree. */
function elementAt(x: number, y: number): Element | null {
  let element = document.elementFromPoint(x, y);
  while (element?.shadowRoot) {
    const inner = element.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === element) {
      break;
    }
    element = inner;
  }
  return element;
}

/** The control under the pointer, or null. A control inside a label counts as its label. */
function findControl(target: EventTarget | null): HTMLElement | null {
  if (typeof HTMLElement === "undefined" || !(target instanceof Element)) {
    return null;
  }
  const direct = target.closest<HTMLElement>(CONTROLS);
  const label = (direct ?? target).closest("label");
  const own = direct ?? label?.control ?? null;
  // A slider and a list answer to where the pointer is, not to a click on their name.
  const control =
    own && (isSlider(own) || own instanceof HTMLSelectElement) ? direct : (label ?? direct);
  return control instanceof HTMLElement && isEnabled(control) && (!own || isEnabled(own))
    ? control
    : null;
}

/**
 * Eye-gaze mode (eye trackers and head mice drive the system pointer): turns the camera from
 * the edges of the game canvas instead of locking the pointer, scrolls a list from its top and
 * bottom, and clicks the control the pointer rests on. It listens to the pointer only between `start()` and `stop()`.
 */
export class GazePointer {
  private running = false;
  private x = 0;
  private y = 0;
  /** The pointer is on the game canvas itself, not on a button drawn over it. */
  private overArea = false;
  private target: HTMLElement | null = null;
  private startedAt = 0;
  /** Where the pointer came to rest, to tell a new place on a slider from a trembling pointer. */
  private restX = 0;
  /** The current target was clicked: it needs the pointer to leave before the next click. */
  private clicked = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The next step of a list that is scrolling. */
  private scrollFrame = 0;
  private scrolledAt = 0;
  /** Pixels still to go: browsers round the position of a list, or hold it at a snap point. */
  private scrollRest = 0;
  /** When the list last moved. */
  private movedAt = 0;
  /** A list that does not move any further in this direction, while the pointer rests there. */
  private stuck: { readonly list: Element; readonly isDown: boolean } | null = null;

  constructor(
    private readonly getArea: () => Element | null,
    private readonly getDwellMs: () => number,
    private readonly isMenuOpen: () => boolean
  ) {}

  public start(): void {
    if (this.running || typeof window === "undefined") {
      return;
    }
    this.running = true;
    window.addEventListener("pointermove", this.onMove, { capture: true, passive: true });
    window.addEventListener("pointerdown", this.onDown, { capture: true, passive: true });
    window.addEventListener("blur", this.onBlur);
    document.documentElement.addEventListener("pointerleave", this.onLeave);
  }

  public stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    window.removeEventListener("pointermove", this.onMove, { capture: true });
    window.removeEventListener("pointerdown", this.onDown, { capture: true });
    window.removeEventListener("blur", this.onBlur);
    document.documentElement.removeEventListener("pointerleave", this.onLeave);
    this.onLeave();
  }

  public getEdgeLook(sensitivity: number): { readonly x: number; readonly y: number } {
    const area = this.running && this.overArea ? this.getArea() : null;
    const rect = area?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return { x: 0, y: 0 };
    }
    const edge = (position: number): number => {
      const pull =
        position < EDGE_BAND
          ? (position - EDGE_BAND) / EDGE_BAND
          : position > 1 - EDGE_BAND
            ? (position - (1 - EDGE_BAND)) / EDGE_BAND
            : 0;
      return Math.max(-1, Math.min(1, pull)) * sensitivity;
    };
    return {
      x: edge((this.x - rect.left) / rect.width),
      // Screen coordinates grow downwards; looking up is positive.
      y: -edge((this.y - rect.top) / rect.height) || 0,
    };
  }

  public getDwell(): DwellState | null {
    if (!this.target || this.timer === null) {
      return null;
    }
    const progress = Math.min(1, (now() - this.startedAt) / this.getDwellMs());
    return { target: this.target, progress };
  }

  /** `isPaused`: the list under the pointer scrolls, so the control is not clicked for now. */
  private setTarget(target: HTMLElement | null, isPaused = false): void {
    if (target !== this.target || this.hasMovedAlong(target)) {
      this.clicked = false;
    } else if (this.clicked || (this.timer === null) === isPaused) {
      // A control that was clicked stays clicked, also when a trembling pointer scrolls a little.
      return;
    }
    this.restX = this.x;
    this.clearTimer();
    this.target = target;
    if (target && !isPaused) {
      this.startedAt = now();
      this.timer = setTimeout(this.click, this.getDwellMs());
    }
  }

  /** The pointer went to another place on the same slider. */
  private hasMovedAlong(target: HTMLElement | null): boolean {
    return (
      target !== null &&
      isSlider(target) &&
      Math.abs(this.x - this.restX) > Math.max(REST_PIXELS, target.clientWidth * REST_SHARE)
    );
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private readonly click = (): void => {
    this.timer = null;
    const target = this.target;
    if (!target || this.clicked) {
      return;
    }
    this.clicked = true;
    if (!target.isConnected) {
      return;
    }
    if (isSlider(target)) {
      setSliderAt(target, this.x);
    } else if (isTextField(target)) {
      target.focus();
    } else if (!(target instanceof HTMLSelectElement) || !adjust(target, 1, true)) {
      target.click();
    }
  };

  private readonly onMove = (event: PointerEvent): void => {
    this.x = event.clientX;
    this.y = event.clientY;
    // The real element under the pointer, also inside a game UI built in a shadow tree.
    const target = event.composedPath()[0] ?? event.target;
    this.restOn(target instanceof Element ? target : null);
  };

  /**
   * Near the top or bottom of a list that has more to show, the list scrolls and nothing is
   * clicked: the player follows a control to the middle. Everywhere else the dwell runs.
   */
  private restOn(target: Element | null): Scroll | null {
    this.overArea = target !== null && target === this.getArea();
    const control = findControl(target);
    let scroll = target && !this.overArea ? this.findScroll(target, control !== null) : null;
    const { stuck } = this;
    if (stuck && stuck.list === scroll?.list && stuck.isDown === scroll.speed > 0) {
      scroll = null;
    } else {
      this.stuck = null;
    }
    this.setTarget(control, scroll !== null);
    if (!scroll) {
      this.stopScrolling();
    } else if (this.scrollFrame === 0) {
      this.scrolledAt = this.movedAt = now();
      this.scrollFrame = requestAnimationFrame(this.scroll);
    }
    return scroll;
  }

  /**
   * While playing, the page stays put under the game's own buttons over the canvas: the game
   * must not leave the screen. A menu may be longer than the screen, though.
   */
  private findScroll(target: Element, isOnControl: boolean): Scroll | null {
    const box = this.isMenuOpen() ? undefined : this.getArea()?.getBoundingClientRect();
    const isOverGame =
      box !== undefined &&
      this.x >= box.left &&
      this.x <= box.right &&
      this.y >= box.top &&
      this.y <= box.bottom;
    return findScroll(target, this.y, isOnControl, isOverGame);
  }

  private readonly scroll = (): void => {
    // What is under the pointer now: the list moved, or the game changed the page.
    const scroll = this.restOn(elementAt(this.x, this.y));
    if (!scroll) {
      return;
    }
    const { list, speed } = scroll;
    const time = now();
    const seconds = Math.min(time - this.scrolledAt, MAX_SCROLL_STEP_MS) / 1000;
    this.scrollRest += speed * seconds;
    const before = list.scrollTop;
    // Not the smooth scrolling a style sheet may ask for: it would start again in every frame.
    list.scrollBy({ top: this.scrollRest, behavior: "instant" });
    const moved = list.scrollTop - before;
    this.scrollRest -= moved;
    this.scrolledAt = time;
    if (moved !== 0) {
      this.movedAt = time;
    } else if (time - this.movedAt > STUCK_MS) {
      this.stuck = { list, isDown: speed > 0 };
    }
    this.scrollFrame = requestAnimationFrame(this.scroll);
  };

  private stopScrolling(): void {
    cancelAnimationFrame(this.scrollFrame);
    this.scrollFrame = 0;
    this.scrollRest = 0;
  }

  /** The player clicked by other means: the dwell must not click a second time. */
  private readonly onDown = (): void => {
    this.clearTimer();
    this.clicked = true;
  };

  /**
   * Another window took over (the eye tracker's own, for one): nothing is clicked meanwhile.
   * The pointer may still be on a control that was clicked, which must not be clicked again.
   */
  private readonly onBlur = (): void => {
    this.overArea = false;
    this.stopScrolling();
    if (!this.clicked) {
      this.setTarget(null);
    }
  };

  /** The pointer left the page: nothing is under it any more. */
  private readonly onLeave = (): void => {
    this.overArea = false;
    this.stopScrolling();
    this.setTarget(null);
  };
}
