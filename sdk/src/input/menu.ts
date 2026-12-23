import {
  adjustSideways,
  CONTROLS,
  getStops,
  isEnabled,
  isRightToLeft,
  isVisible,
  signatureOf,
  pressControl,
} from "./controls.js";
import type { Way } from "./controls.js";
import type { DwellState } from "./types.js";

/** Gamepad inputs that work a menu, in the standard layout: D-pad, left stick, bottom button. */
const PRESS = "GamepadButton0";
const DIRECTIONS: Readonly<Record<string, "up" | "down" | "left" | "right">> = {
  GamepadButton12: "up",
  GamepadButton13: "down",
  GamepadButton14: "left",
  GamepadButton15: "right",
  "GamepadAxis1-": "up",
  "GamepadAxis1+": "down",
  "GamepadAxis0-": "left",
  "GamepadAxis0+": "right",
};
/** A direction held down moves again after this time, and then this often (ms). */
const REPEAT_AFTER_MS = 500;
const REPEAT_EVERY_MS = 150;
/** A menu that opens this soon after the player changed a value in one is the same, drawn again. */
const REDRAWN_WITHIN_MS = 1000;

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export interface MenuHost {
  /** Reads the gamepads: new presses come back through `press`. */
  poll(): void;
  /** How long one-switch scanning keeps a control lit (ms), or null while it is off. */
  getScanMs(): number | null;
  /** The player is choosing a new key: the menu must stand still. */
  isBusy(): boolean;
}

/**
 * Lets the player work an HTML menu of the game with a gamepad or a single switch. It moves the
 * keyboard focus from control to control, so the game's own focus style shows where the player
 * is, and it draws nothing. It runs only while a menu is open.
 */
export class MenuNavigator {
  private root: Element | null = null;
  private frame: number | null = null;
  /** The control in use: the one with the focus, or that had it last. */
  private current: HTMLElement | null = null;
  /** Its place among the stops, for when the game draws the menu again with new elements. */
  private index = 0;
  private since = 0;
  /** Where the next press moves the slider in use: down once it was at its top. */
  private way: Way = 1;
  /** One-switch scanning: the control lit before this one, and its `way`. */
  private before: { readonly control: HTMLElement; readonly way: Way } | null = null;
  /** The last press, if it changed a value: of what, and when. */
  private changed: {
    readonly index: number;
    readonly signature: string;
    readonly way: Way;
    readonly at: number;
  } | null = null;
  private held: { readonly code: string; repeatAt: number } | null = null;

  constructor(private readonly host: MenuHost) {}

  public isOpen(): boolean {
    return this.root !== null;
  }

  public getRoot(): Element | null {
    return this.root;
  }

  public isScanning(): boolean {
    return this.root !== null && this.host.getScanMs() !== null;
  }

  public open(root: Element | null): void {
    if (root === this.root) {
      return;
    }
    this.root = root;
    this.current = this.before = this.held = null;
    this.index = 0;
    this.way = 1;
    this.resume();
    if (root && this.frame === null) {
      this.frame = requestAnimationFrame(this.onFrame);
    } else if (!root && this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }
  }

  /** The gamepad inputs that work the menu: they do nothing else while it is open. */
  public takes(code: string): boolean {
    return this.root !== null && (code === PRESS || code in DIRECTIONS);
  }

  /** `isDown`: whether another gamepad input is pressed too. */
  public press(code: string, isDown: (code: string) => boolean): void {
    if (code === PRESS) {
      const control = this.find();
      if (control) {
        this.change(control, () => pressControl(control, this.way));
      } else {
        this.move(0);
      }
      return;
    }
    // A stick pushed down is rarely pushed straight down: up and down win.
    if (code.startsWith("GamepadAxis0") && (isDown("GamepadAxis1-") || isDown("GamepadAxis1+"))) {
      return;
    }
    this.held = { code, repeatAt: now() + REPEAT_AFTER_MS };
    this.go(code);
  }

  public release(code: string): void {
    if (this.held?.code === code) {
      this.held = null;
    }
  }

  /**
   * One-switch scanning: presses the lit control, which stays lit for one more turn. Lit is
   * what the player saw when they pressed, also if the scan has moved on since.
   */
  public pick(pressedAt: number): void {
    const seen = pressedAt < this.since ? this.before : null;
    let control = this.find();
    if (this.root && seen && this.isUsable(seen.control)) {
      control = seen.control;
      this.index = Math.max(0, getStops(this.root).indexOf(control));
      this.way = seen.way;
    }
    if (!control) {
      return;
    }
    this.focus(control);
    this.since = now();
    this.before = null;
    const lit = control;
    this.change(lit, () => pressControl(lit, this.way));
  }

  /** Does this to the control in use. `act` returns the way its value went, or 0. */
  private change(control: HTMLElement, act: () => Way | 0): boolean {
    const { index } = this;
    const signature = signatureOf(control);
    this.changed = null;
    const way = act();
    if (way !== 0) {
      this.changed = { index, signature, way, at: now() };
      // The game may have drawn its menu again already, while it heard of the change.
      this.resume();
    }
    return way !== 0;
  }

  /**
   * Some games draw or name their menu again after every change (React does, with an inline
   * `ref`): the player goes on from the same control, and a slider the same way. Another screen
   * (a question whether to keep the change) has something else in that place.
   */
  private resume(): void {
    const { root, changed } = this;
    if (root && changed && now() - changed.at < REDRAWN_WITHIN_MS) {
      const control = getStops(root)[changed.index];
      if (control && signatureOf(control) === changed.signature) {
        this.index = changed.index;
        this.way = changed.way;
      }
    }
  }

  public getScan(): DwellState | null {
    const interval = this.host.getScanMs();
    const target = interval === null ? null : this.find();
    return interval !== null && target
      ? { target, progress: Math.min(1, (now() - this.since) / interval) }
      : null;
  }

  private readonly onFrame = (): void => {
    this.frame = requestAnimationFrame(this.onFrame);
    this.host.poll();
    if (!this.root) {
      return;
    }
    if (this.host.isBusy()) {
      this.since = now();
      this.held = null;
      return;
    }
    const time = now();
    if (this.held && time >= this.held.repeatAt) {
      this.held.repeatAt = time + REPEAT_EVERY_MS;
      this.go(this.held.code);
    }
    const interval = this.host.getScanMs();
    if (interval === null) {
      return;
    }
    const lit = this.current;
    const control = this.find();
    if (!control) {
      this.move(0);
    } else if (control !== lit) {
      // Someone moved the focus (a helper, the game): the scan goes on from there.
      this.since = time;
    } else if (time - this.since >= interval) {
      this.before = { control, way: this.way };
      this.move(1);
    } else if (!this.focused()?.matches(CONTROLS)) {
      // A click next to the controls took the focus away.
      this.focus(control);
    }
  };

  private go(code: string): void {
    const direction = DIRECTIONS[code];
    const control = this.find();
    if (!direction) {
      return;
    }
    const sideways = direction === "left" || direction === "right";
    const step = direction === "down" || direction === "right" ? 1 : -1;
    if (!control) {
      this.move(0);
    } else if (!sideways) {
      this.move(step);
    } else if (!this.change(control, () => (adjustSideways(control, step) ? this.way : 0))) {
      // Along a row of buttons.
      this.move(isRightToLeft(control.parentElement ?? control) ? -step : step);
    }
  }

  /** Focus to the control that many places on; past the last one it starts over. */
  private move(by: number): void {
    if (by !== 0) {
      this.way = 1;
    }
    const stops = this.root ? getStops(this.root) : [];
    const count = stops.length;
    const current = this.find();
    let next = Math.min(this.index, count - 1) + by;
    if (current && stops.includes(current)) {
      next = stops.indexOf(current) + by;
    } else {
      // The focus is on something else in the menu (often the whole dialog, just opened), or the
      // control was hidden by its own press: on to what comes after it.
      const from = this.focused() ?? this.current;
      if (from && this.root?.contains(from)) {
        const passed = stops.filter(
          (stop) => stop.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING
        );
        next = by < 0 ? passed.length - 1 : passed.length;
      }
    }
    this.index = count > 0 ? (next + count) % count : 0;
    this.since = now();
    const stop = stops[this.index];
    if (stop) {
      this.focus(stop);
    }
  }

  /** Still there, on show and enabled: a press may have replaced one screen with another. */
  private isUsable(control: HTMLElement): boolean {
    return (this.root?.contains(control) ?? false) && isEnabled(control) && isVisible(control);
  }

  /** The control in use, or null when there is none yet (or it is gone). */
  private find(): HTMLElement | null {
    const focused = this.focused();
    if (
      focused &&
      focused !== this.current &&
      this.root?.contains(focused) &&
      focused.matches(CONTROLS)
    ) {
      this.current = focused;
      const index = Math.max(0, getStops(this.root).indexOf(focused));
      if (index !== this.index) {
        // Another control, and not the same one that the game drew again.
        this.index = index;
        this.way = 1;
      }
    }
    return this.current && this.isUsable(this.current) ? this.current : null;
  }

  /** What has the keyboard focus now; null when nothing special has. */
  private focused(): HTMLElement | null {
    const tree = this.root?.getRootNode() as Document | ShadowRoot | undefined;
    const active = tree?.activeElement;
    return active instanceof HTMLElement && active !== document.body ? active : null;
  }

  private focus(control: HTMLElement): void {
    this.current = control;
    if (this.focused() !== control) {
      // The ring must show, whatever the browser thinks the player last used.
      control.focus({ focusVisible: true } as FocusOptions);
    }
  }
}
