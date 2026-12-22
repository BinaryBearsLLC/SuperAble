import { describeGamepadCode, parseGamepadCode } from "./gamepad.js";
import { describeMouseCode, isMouseCode } from "./mouse.js";
import { describeHeadCode, isHeadCode } from "./webcam/head-tracker.js";

/** What each physical key types on the player's layout (Keyboard Map API: Chrome and Edge). */
export interface KeyboardLayout {
  get(code: string): string | undefined;
}

const NAMES: Readonly<Record<string, string>> = {
  Space: "Space",
  Enter: "Enter",
  NumpadEnter: "Numpad Enter",
  Escape: "Esc",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "Page Up",
  PageDown: "Page Down",
  CapsLock: "Caps Lock",
  ShiftLeft: "Left Shift",
  ShiftRight: "Right Shift",
  ControlLeft: "Left Ctrl",
  ControlRight: "Right Ctrl",
  AltLeft: "Left Alt",
  AltRight: "Right Alt",
  MetaLeft: "Left Meta",
  MetaRight: "Right Meta",
  ArrowUp: "Up arrow",
  ArrowDown: "Down arrow",
  ArrowLeft: "Left arrow",
  ArrowRight: "Right arrow",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  Comma: ",",
  Period: ".",
  Slash: "/",
};

/** `KeyboardEvent.code` values without a name of their own above. */
const OTHER_CODES =
  /^(Key[A-Z]|Digit\d|F([1-9]|1\d|2[0-4])|Numpad([0-9]|[A-Z][A-Za-z]+)|Intl[A-Z][A-Za-z]+|Lang[1-5]|(Audio|Browser|Launch|Media)[A-Z][A-Za-z0-9]+|NumLock|ScrollLock|PrintScreen|Pause|ContextMenu|Convert|NonConvert|KanaMode|Fn|FnLock|Help|Power|Sleep|WakeUp|Eject|Undo|Cut|Copy|Paste|Select|Again|Find|Open|Props)$/;

/** False for what no keyboard, mouse, gamepad or head movement ever sends ("w", "Mouse1"). */
export function isKnownCode(code: string): boolean {
  return (
    Object.hasOwn(NAMES, code) ||
    OTHER_CODES.test(code) ||
    isMouseCode(code) ||
    parseGamepadCode(code) !== null ||
    isHeadCode(code)
  );
}

/**
 * A name to show for a key, mouse button, gamepad input or head movement; letters follow the keyboard
 * layout when it is known.
 */
export function describeKey(code: string, layout: KeyboardLayout | null): string {
  const device = describeGamepadCode(code) ?? describeHeadCode(code) ?? describeMouseCode(code);
  if (device !== null) {
    return device;
  }
  const typed = layout?.get(code);
  if (typed && typed.trim() !== "") {
    const upper = typed.toUpperCase();
    // The German "ß" would become "SS", which is on no key.
    return typed.length === 1 && upper.length === 1 ? upper : typed;
  }
  const named = NAMES[code];
  if (named) {
    return named;
  }
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) {
    return letter[1]!;
  }
  const digit = /^Digit(\d)$/.exec(code);
  if (digit) {
    return digit[1]!;
  }
  const numpad = /^Numpad(.+)$/.exec(code);
  if (numpad) {
    return `Numpad ${numpad[1]!}`;
  }
  // "AudioVolumeUp" -> "Audio Volume Up"; unknown codes stay readable.
  return code.replace(/([a-z])([A-Z0-9])/g, "$1 $2");
}
