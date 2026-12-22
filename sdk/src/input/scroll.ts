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
  return (
    element.assignedSlot ?? element.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
  );
}

function isPage(element: Element): boolean {
  return element === document.scrollingElement;
}

/** Browsers give the overflow of the body to the page, unless `<html>` has one of its own. */
function isBodyOverflowOfPage(): boolean {
  return getComputedStyle(document.documentElement).overflowY === "visible";
}

function canScroll(element: Element, down: boolean): boolean {
  const left = element.scrollHeight - element.clientHeight;
  if (left < 1 || (down ? element.scrollTop > left - 1 : element.scrollTop < 1)) {
    return false;
  }
  if (isPage(element)) {
    const owner = isBodyOverflowOfPage() ? document.body : document.documentElement;
    return !/hidden|clip/.test(getComputedStyle(owner).overflowY);
  }
  if (element === document.body && isBodyOverflowOfPage()) {
    return false;
  }
  return /auto|scroll/.test(getComputedStyle(element).overflowY);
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

/**
 * What the pointer scrolls when it rests on this element at this height, or null. With
 * `isPageFixed`, never the page itself.
 */
export function findScroll(
  target: Element,
  y: number,
  isOnControl: boolean,
  isPageFixed: boolean
): Scroll | null {
  for (let element: Element | null = target; element; element = parentOf(element)) {
    const speed = isPageFixed && isPage(element) ? 0 : speedAt(element, y);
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
