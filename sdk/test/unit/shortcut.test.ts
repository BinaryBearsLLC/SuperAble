import { describe, expect, it, vi } from "vitest";
import { matchesShortcut, parseShortcut } from "../../src/ui/shortcut.js";

describe("parseShortcut", () => {
  it("parses modifiers and a KeyboardEvent.code", () => {
    expect(parseShortcut("Alt+KeyA")).toMatchObject({
      code: "KeyA",
      altKey: true,
      ctrlKey: false,
      shiftKey: false,
      metaKey: false,
      label: "Alt+A",
    });
    expect(parseShortcut("shift + ctrl + Digit1")?.label).toBe("Control+Shift+1");
    expect(parseShortcut("F2")?.label).toBe("F2");
  });

  it("returns null when disabled", () => {
    expect(parseShortcut(false)).toBeNull();
    expect(parseShortcut(undefined)).toBeNull();
  });

  it("warns and returns null for an invalid shortcut", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(parseShortcut("Hyper+KeyA")).toBeNull();
    expect(parseShortcut("")).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe("matchesShortcut", () => {
  const shortcut = parseShortcut("Alt+KeyA")!;

  it("matches the exact key and modifiers", () => {
    expect(
      matchesShortcut(new KeyboardEvent("keydown", { code: "KeyA", altKey: true }), shortcut)
    ).toBe(true);
  });

  it("does not match with missing or extra modifiers", () => {
    expect(matchesShortcut(new KeyboardEvent("keydown", { code: "KeyA" }), shortcut)).toBe(false);
    expect(
      matchesShortcut(
        new KeyboardEvent("keydown", { code: "KeyA", altKey: true, shiftKey: true }),
        shortcut
      )
    ).toBe(false);
  });
});
