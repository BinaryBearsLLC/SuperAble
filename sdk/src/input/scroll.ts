/**
 * Lists that scroll, for players whose pointer cannot turn a wheel or drag a scroll bar (eye
 * trackers, head mice): a pointer that rests near the top or the bottom of one scrolls it.
 */

/** Share of the list's height, at its top and at its bottom, where the pointer scrolls it. */
const BAND = 0.2;
const MAX_BAND_PIXELS = 120;
/** Pixels per second, from the inner side of the band to the edge of the list. */
const MIN_SPEED = 60;
const MAX_SPEED = 360;

export interface Scroll {
  readonly list: Element;
  /** Pixels per second, negative upwards. */
  readonly speed: number;
}

/** The parent, also from inside a shadow tree to the element that holds it. */
function parentOf(element: Element): Element | null {
  const root = element.getRootNode();
  return element.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
}

function isPage(element: Element): boolean {
  return element === document.scrollingElement;
}

function canScroll(element: Element, down: boolean): boolean {
  const left = element.scrollHeight - element.clientHeight;
  if (left < 1 || (down ? element.scrollTop > left - 1 : element.scrollTop < 1)) {
    return false;
  }
  const { overflowY } = getComputedStyle(element);
  return isPage(element)
    ? overflowY !== "hidden" && overflowY !== "clip"
    : overflowY === "auto" || overflowY === "scroll";
}

/** How fast a pointer at this height scrolls the element, 0 between its two bands. */
function speedAt(element: Element, y: number): number {
  const box = element.getBoundingClientRect();
  const page = isPage(element);
  // Only the part of the list that is on the screen counts.
  const top = page ? 0 : Math.max(0, box.top);
  const bottom = page ? window.innerHeight : Math.min(window.innerHeight, box.bottom);
  const band = Math.min((bottom - top) * BAND, MAX_BAND_PIXELS);
  const depth = Math.max(top + band - y, y - (bottom - band)) / band;
  if (!(depth > 0)) {
    return 0;
  }
  const speed = MIN_SPEED + (MAX_SPEED - MIN_SPEED) * Math.min(1, depth);
  return y < (top + bottom) / 2 ? -speed : speed;
}

/** What the pointer scrolls when it rests on this element at this height, or null. */
export function findScroll(target: Element, y: number, isOnControl: boolean): Scroll | null {
  for (let element: Element | null = target; element; element = parentOf(element)) {
    const speed = speedAt(element, y);
    if (speed !== 0 && canScroll(element, speed > 0)) {
      return { list: element, speed };
    }
    // A "Close" button that stays at the bottom while the list moves: no scrolling would bring it
    // away from the edge, so it is there to be clicked.
    const { position } = getComputedStyle(element);
    if (position === "fixed" || (position === "sticky" && isOnControl)) {
      return null;
    }
  }
  return null;
}
