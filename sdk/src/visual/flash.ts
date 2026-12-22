/**
 * Flash limiter (photosensitivity): the rules. The screen is split into large regions, and in
 * each one the average brightness may go up only so often and so fast:
 *
 * - A rise that follows a fall costs FLASH_COST, paid from a small budget that fills up again
 *   slowly; once paid, the rise may go on. A door that opens or a lamp that comes into view
 *   pays once; a strobe runs out of budget. Small ripples on a lit picture are free.
 * - No region gets brighter faster than RISE_SPEED, which leaves room for bright things that
 *   move into it; the screen as a whole no faster than SCREEN_RISE_SPEED, so that a single
 *   white flash comes out as a mild one.
 * - Going darker is never held back, and nothing is ever made brighter than the game drew it.
 *
 * Why these numbers: a flash is a rise and a fall in relative luminance of 10% or more
 * (WCAG 2.3.1). Each such rise costs 0.1, and in any one second a region can spend at most
 * FLASH_BUDGET + FLASH_REFILL = 0.375: the region's average cannot flash more than three times.
 *
 * Two levels are kept apart, each with its own budget: brightness, and saturated red, which
 * counts as a flash at a smaller change (WCAG's red flash threshold).
 */
export const FLASH_COST = 0.1;
/**
 * Ripples are ups and downs of a tenth of the brightness at most, and never above 0.04: a
 * pattern that scrolls, grass in the wind. On a dark picture hardly anything is a ripple.
 */
export const RIPPLE_SHARE = 0.1;
export const RIPPLE_MAX = 0.04;
/** The part of a flash that is more than a ripple: coming up this far costs FLASH_COST. */
export const FLASH_BODY = FLASH_COST - RIPPLE_MAX;
export const FLASH_BUDGET = 0.25;
/** Budget regained per second. */
export const FLASH_REFILL = 0.125;
/** Fastest rise per second of a region: from black to white takes a fifth of a second. */
export const RISE_SPEED = 5;
/** Fastest rise per second of the whole screen's average: about what the eye adapts to. */
export const SCREEN_RISE_SPEED = 1.5;
/** A frame that took longer than this (seconds) lets no more light in than this one would. */
export const LONGEST_FRAME = 0.05;
/**
 * How much saturated red (R − G − B in linear light) counts: WCAG calls a change of 20/320 a
 * red flash, which this turns into 0.1.
 */
export const RED_WEIGHT = 1.6;

/** The screen is split into at most this many regions. */
export const FLASH_COLUMNS = 16;
export const FLASH_ROWS = 9;
/**
 * A region that is held back stays a little so for its neighbours too, so that no hard border
 * shows; how fast that wears off, per second. Slower than a strobe, or what moves next to one
 * would start to flicker with it.
 */
export const SHARE_RECOVERY = 4;

export interface FlashState {
  /** The level shown at the last frame. */
  readonly shown: number;
  /** What the region may still spend on rises. */
  readonly budget: number;
  /** How far up the level is in its ripple: up to the ripple's size, rises are free. */
  readonly ripple: number;
  /** How far the level, without its ripples, has fallen and not come up again (to FLASH_BODY). */
  readonly fallen: number;
}

export function startFlashState(level: number): FlashState {
  return { shown: level, budget: FLASH_BUDGET, ripple: 0, fallen: FLASH_BODY };
}

const rippleSize = (state: FlashState): number => Math.min(RIPPLE_MAX, RIPPLE_SHARE * state.shown);

const budgetNow = (state: FlashState, seconds: number): number =>
  Math.min(FLASH_BUDGET, state.budget + FLASH_REFILL * seconds);

/** The highest level one region may show now, given the level the game drew. */
export function allowedLevel(state: FlashState, drawn: number, seconds: number): number {
  const wanted = drawn - state.shown;
  if (wanted <= 0) {
    return drawn;
  }
  const free = Math.max(0, rippleSize(state) - state.ripple);
  const paid = Math.min(Math.max(0, wanted - free), state.fallen);
  const payable = (budgetNow(state, seconds) * FLASH_BODY) / FLASH_COST;
  const affordable = payable >= paid ? wanted : free + payable;
  return state.shown + Math.min(affordable, RISE_SPEED * Math.min(seconds, LONGEST_FRAME));
}

/** The region's state after `shown` was put on the screen. */
export function nextFlashState(state: FlashState, shown: number, seconds: number): FlashState {
  const change = shown - state.shown;
  const size = rippleSize(state);
  const position = Math.min(state.ripple, size) + change;
  const ripple = Math.min(size, Math.max(0, position));
  // What goes beyond the ripple moves the level itself.
  const fallen = Math.min(FLASH_BODY, Math.max(0, state.fallen - (position - ripple)));
  const cost = (Math.max(0, state.fallen - fallen) * FLASH_COST) / FLASH_BODY;
  return { shown, budget: Math.max(0, budgetNow(state, seconds) - cost), ripple, fallen };
}

/**
 * One region, one frame, one level: what is shown of `drawn`. The shader does the same with
 * `allowedLevel` and `nextFlashState`; this version is for tests.
 */
export function limitFlash(state: FlashState | null, drawn: number, seconds: number): FlashState {
  return state
    ? nextFlashState(state, allowedLevel(state, drawn, seconds), seconds)
    : startFlashState(drawn);
}
