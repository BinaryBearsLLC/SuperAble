/**
 * Gamepad inputs as binding codes, next to `KeyboardEvent.code` values:
 * `GamepadButton<index>` for a button and `GamepadAxis<index>+` / `GamepadAxis<index>-` for
 * one direction of a stick axis (indices of the W3C Gamepad API). Every connected gamepad
 * counts, so a second controller can help the first (co-pilot).
 */

export interface GamepadLike {
  readonly buttons: ReadonlyArray<{ readonly pressed: boolean; readonly value: number }>;
  readonly axes: ReadonlyArray<number>;
  readonly mapping?: string;
  readonly connected?: boolean;
}

type GamepadSource =
  | { readonly kind: "button"; readonly index: number }
  | { readonly kind: "axis"; readonly index: number; readonly sign: 1 | -1 };

/**
 * A stick direction (or head movement) counts as pressed from the first value, and as released
 * below the second one.
 */
export const PRESS_AT = 0.5;
export const RELEASE_AT = 0.35;

export function isGamepadCode(code: string): boolean {
  return code.startsWith("Gamepad");
}

export function parseGamepadCode(code: string): GamepadSource | null {
  const button = /^GamepadButton(\d+)$/.exec(code);
  if (button) {
    return { kind: "button", index: Number(button[1]) };
  }
  const axis = /^GamepadAxis(\d+)([+-])$/.exec(code);
  if (axis) {
    return { kind: "axis", index: Number(axis[1]), sign: axis[2] === "+" ? 1 : -1 };
  }
  return null;
}

/** The connected gamepads (none where the Gamepad API is missing or blocked). */
export function getGamepads(): GamepadLike[] {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
    return [];
  }
  try {
    const pads: GamepadLike[] = [];
    for (const pad of navigator.getGamepads()) {
      if (pad && pad.connected !== false) {
        pads.push(pad);
      }
    }
    return pads;
  } catch {
    // Blocked by a permissions policy: play on without gamepads.
    return [];
  }
}

const finite = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

/**
 * One direction of a stick, from 0 to 1. The dead zone is radial (measured on the stick as a
 * whole, so a diagonal is treated like a straight push) and the rest of the travel is
 * stretched back to the full range.
 */
function readAxis(pad: GamepadLike, index: number, sign: 1 | -1, deadzone: number): number {
  const value = finite(pad.axes[index]);
  // Axes come in pairs, one stick each: 0-1, 2-3...
  const other = finite(pad.axes[index % 2 === 0 ? index + 1 : index - 1]);
  const length = Math.hypot(value, other);
  if (length <= deadzone || length === 0) {
    return 0;
  }
  const scaled = Math.min(1, (length - deadzone) / (1 - deadzone));
  return Math.max(0, (value / length) * scaled * sign);
}

/** A button from 0 to 1 (analog triggers report how far they are pressed). */
function readButton(pad: GamepadLike, index: number, deadzone: number): number {
  const button = pad.buttons[index];
  if (!button) {
    return 0;
  }
  const value = Math.max(finite(button.value), button.pressed ? 1 : 0);
  return value <= deadzone ? 0 : Math.min(1, (value - deadzone) / (1 - deadzone));
}

/** Value of one gamepad input from 0 to 1: the strongest among the connected gamepads. */
export function readGamepadValue(
  code: string,
  pads: ReadonlyArray<GamepadLike>,
  deadzone: number
): number {
  const source = parseGamepadCode(code);
  if (!source) {
    return 0;
  }
  let value = 0;
  for (const pad of pads) {
    value = Math.max(
      value,
      source.kind === "button"
        ? readButton(pad, source.index, deadzone)
        : readAxis(pad, source.index, source.sign, deadzone)
    );
  }
  return value;
}

/**
 * The codes of every gamepad input that is pressed now. `before` is the previous answer: a
 * stick direction already pressed stays so until it clearly returns (tremor near the limit
 * must not press it again and again).
 */
export function readPressed(
  pads: ReadonlyArray<GamepadLike>,
  deadzone: number,
  before: ReadonlySet<string>
): Set<string> {
  const pressed = new Set<string>();
  for (const pad of pads) {
    pad.buttons.forEach((button, index) => {
      if (button.pressed) {
        pressed.add(`GamepadButton${index}`);
      }
    });
    pad.axes.forEach((_, index) => {
      for (const sign of [1, -1] as const) {
        const code = `GamepadAxis${index}${sign === 1 ? "+" : "-"}`;
        if (readAxis(pad, index, sign, deadzone) >= (before.has(code) ? RELEASE_AT : PRESS_AT)) {
          pressed.add(code);
        }
      }
    });
  }
  return pressed;
}

/** Names of the W3C "standard" gamepad layout (the one Xbox and PlayStation pads report). */
const BUTTON_NAMES: ReadonlyArray<string> = [
  "Gamepad bottom button",
  "Gamepad right button",
  "Gamepad left button",
  "Gamepad top button",
  "Left bumper",
  "Right bumper",
  "Left trigger",
  "Right trigger",
  "Gamepad Select",
  "Gamepad Start",
  "Left stick press",
  "Right stick press",
  "D-pad up",
  "D-pad down",
  "D-pad left",
  "D-pad right",
  "Gamepad Home",
];
const AXIS_NAMES: ReadonlyArray<readonly [string, string]> = [
  ["Left stick left", "Left stick right"],
  ["Left stick up", "Left stick down"],
  ["Right stick left", "Right stick right"],
  ["Right stick up", "Right stick down"],
];

/** A name to show for a gamepad code, or null when the code is not a gamepad input. */
export function describeGamepadCode(code: string): string | null {
  const source = parseGamepadCode(code);
  if (!source) {
    return null;
  }
  if (source.kind === "button") {
    return BUTTON_NAMES[source.index] ?? `Gamepad button ${source.index + 1}`;
  }
  const names = AXIS_NAMES[source.index];
  if (names) {
    return names[source.sign === 1 ? 1 : 0];
  }
  return `Gamepad axis ${source.index + 1} ${source.sign === 1 ? "+" : "-"}`;
}
