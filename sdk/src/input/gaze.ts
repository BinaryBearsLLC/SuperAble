import type { DwellState } from "./types.js";

/** Share of the canvas, on each side, where the pointer turns the camera. */
const EDGE_BAND = 0.2;

/** What a resting pointer may click: real controls, by element or ARIA role. */
const CONTROLS =
  'button, a[href], summary, select, textarea, input:not([type="hidden"]):not([type="range"]), ' +
  '[role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], ' +
  '[role="menuitem"], [role="link"], [role="option"]';
/** Controls a click does nothing useful on: they get focus instead. */
const FOCUS_ONLY =
  'select, textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="button"])' +
  ':not([type="submit"]):not([type="reset"])';

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** The control under the pointer, or null. A control inside a label counts as its label. */
function findControl(target: EventTarget | null): HTMLElement | null {
  if (typeof HTMLElement === "undefined" || !(target instanceof Element)) {
    return null;
  }
  const control = target.closest(CONTROLS) ?? target.closest("label");
  if (!(control instanceof HTMLElement)) {
    return null;
  }
  if (control.matches(":disabled") || control.closest('[aria-disabled="true"]')) {
    return null;
  }
  const label = control.closest("label");
  return label ?? control;
}

/**
 * Eye-gaze mode (eye trackers and head mice drive the system pointer): turns the camera from
 * the edges of the game canvas instead of locking the pointer, and clicks the control the
 * pointer rests on. It listens to the pointer only between `start()` and `stop()`.
 */
export class GazePointer {
  private running = false;
  private x = 0;
  private y = 0;
  /** The pointer is on the game canvas itself, not on a button drawn over it. */
  private overArea = false;
  private target: HTMLElement | null = null;
  private startedAt = 0;
  /** The current target was clicked: it needs the pointer to leave before the next click. */
  private clicked = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly getArea: () => Element | null,
    private readonly getDwellMs: () => number
  ) {}

  public start(): void {
    if (this.running || typeof window === "undefined") {
      return;
    }
    this.running = true;
    window.addEventListener("pointermove", this.onMove, { capture: true, passive: true });
    window.addEventListener("pointerdown", this.onDown, { capture: true, passive: true });
    window.addEventListener("blur", this.onLeave);
    document.documentElement.addEventListener("pointerleave", this.onLeave);
  }

  public stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    window.removeEventListener("pointermove", this.onMove, { capture: true });
    window.removeEventListener("pointerdown", this.onDown, { capture: true });
    window.removeEventListener("blur", this.onLeave);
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
      return Math.max(-1, Math.min(1, pull * sensitivity));
    };
    return {
      x: edge((this.x - rect.left) / rect.width),
      // Screen coordinates grow downwards; looking up is positive.
      y: -edge((this.y - rect.top) / rect.height) || 0,
    };
  }

  public getDwell(): DwellState | null {
    if (!this.target || this.clicked) {
      return null;
    }
    const progress = Math.min(1, (now() - this.startedAt) / this.getDwellMs());
    return { target: this.target, progress };
  }

  private setTarget(target: HTMLElement | null): void {
    if (target === this.target) {
      return;
    }
    this.clearTimer();
    this.target = target;
    this.clicked = false;
    if (target) {
      this.startedAt = now();
      this.timer = setTimeout(this.click, this.getDwellMs());
    }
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
    if (target.matches(FOCUS_ONLY)) {
      target.focus();
    } else {
      target.click();
    }
  };

  private readonly onMove = (event: PointerEvent): void => {
    this.x = event.clientX;
    this.y = event.clientY;
    // The real element under the pointer, also inside a game UI built in a shadow tree.
    const target = event.composedPath()[0] ?? event.target;
    this.overArea = target !== null && target === this.getArea();
    this.setTarget(findControl(target));
  };

  /** The player clicked by other means: the dwell must not click a second time. */
  private readonly onDown = (): void => {
    this.clearTimer();
    this.clicked = true;
  };

  /** The pointer left the page: nothing is under it any more. */
  private readonly onLeave = (): void => {
    this.overArea = false;
    this.setTarget(null);
  };
}
