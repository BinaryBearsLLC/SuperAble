/**
 * Mouse buttons as binding codes, next to `KeyboardEvent.code` values: `MouseButton<index>`,
 * with the numbers of `MouseEvent.button` (0 left, 1 middle, 2 right, 3 back, 4 forward).
 */

/** The bit of each button in `MouseEvent.buttons`, by button number: right comes before middle. */
const BITS: ReadonlyArray<number> = [1, 4, 2, 8, 16];
const NAMES: ReadonlyArray<string> = [
  "Left mouse button",
  "Middle mouse button",
  "Right mouse button",
  "Mouse back button",
  "Mouse forward button",
];

export function isMouseCode(code: string): boolean {
  return /^MouseButton[0-4]$/.test(code);
}

/** The codes of the buttons that are down, from `MouseEvent.buttons`. */
export function readMouseButtons(buttons: number): string[] {
  return BITS.flatMap((bit, index) => (buttons & bit ? [`MouseButton${index}`] : []));
}

/** A name to show for a mouse code, or null when the code is not a mouse button. */
export function describeMouseCode(code: string): string | null {
  return isMouseCode(code) ? (NAMES[Number(code.slice(-1))] ?? null) : null;
}
