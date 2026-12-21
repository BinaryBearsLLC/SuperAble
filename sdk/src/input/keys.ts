import { describeGamepadCode } from "./gamepad.js";
import { describeHeadCode } from "./webcam/head-tracker.js";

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

/**
 * A name to show for a key, gamepad input or head movement; letters follow the keyboard
 * layout when it is known.
 */
export function describeKey(code: string, layout: KeyboardLayout | null): string {
  const device = describeGamepadCode(code) ?? describeHeadCode(code);
  if (device !== null) {
    return device;
  }
  const typed = layout?.get(code);
  if (typed && typed.trim() !== "") {
    return typed.length === 1 ? typed.toUpperCase() : typed;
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
