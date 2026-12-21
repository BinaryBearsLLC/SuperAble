export const DEFAULT_MENU_SHORTCUT = "Alt+KeyA";

export interface KeyShortcut {
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  /** Human-readable form, e.g. "Alt+A" (also valid for `aria-keyshortcuts`). */
  label: string;
}

const MODIFIER_ALIASES: Record<string, "altKey" | "ctrlKey" | "shiftKey" | "metaKey"> = {
  alt: "altKey",
  option: "altKey",
  ctrl: "ctrlKey",
  control: "ctrlKey",
  shift: "shiftKey",
  meta: "metaKey",
  cmd: "metaKey",
};

export function parseShortcut(spec: string | false | undefined): KeyShortcut | null {
  if (spec === false || spec === undefined) {
    return null;
  }
  const parts = spec
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  const code = parts.pop();
  if (!code) {
    console.warn(`[SuperAble] Invalid menuShortcut "${spec}": the shortcut is disabled.`);
    return null;
  }
  const shortcut: KeyShortcut = {
    code,
    altKey: false,
    ctrlKey: false,
    shiftKey: false,
    metaKey: false,
    label: "",
  };
  for (const part of parts) {
    const modifier = MODIFIER_ALIASES[part.toLowerCase()];
    if (!modifier) {
      console.warn(`[SuperAble] Invalid menuShortcut "${spec}": the shortcut is disabled.`);
      return null;
    }
    shortcut[modifier] = true;
  }
  const labels: string[] = [];
  if (shortcut.ctrlKey) labels.push("Control");
  if (shortcut.altKey) labels.push("Alt");
  if (shortcut.shiftKey) labels.push("Shift");
  if (shortcut.metaKey) labels.push("Meta");
  labels.push(code.replace(/^(Key|Digit)/, ""));
  shortcut.label = labels.join("+");
  return shortcut;
}

export function matchesShortcut(event: KeyboardEvent, shortcut: KeyShortcut): boolean {
  return (
    event.code === shortcut.code &&
    event.altKey === shortcut.altKey &&
    event.ctrlKey === shortcut.ctrlKey &&
    event.shiftKey === shortcut.shiftKey &&
    event.metaKey === shortcut.metaKey
  );
}
