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
  /** It must not go further than this many pixels. */
  readonly room: number;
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

/** From where to where the list is on the screen (only that part of it counts). */
function onScreen(list: Element): { readonly top: number; readonly bottom: number } {
  const box = list.getBoundingClientRect();
  return isPage(list)
    ? { top: 0, bottom: window.innerHeight }
    : { top: Math.max(0, box.top), bottom: Math.min(window.innerHeight, box.bottom) };
}

/** How fast a pointer at this height scrolls the list, 0 between its two bands. */
function speedAt(list: Element, y: number): number {
  const { top, bottom } = onScreen(list);
  const band = Math.min((bottom - top) * BAND, MAX_BAND_PIXELS);
  const depth = Math.max(top + band - y, y - (bottom - band)) / band;
  if (!(depth > 0)) {
    return 0;
  }
  const speed = MIN_SPEED + (MAX_SPEED - MIN_SPEED) * Math.min(1, depth);
  return y < (top + bottom) / 2 ? -speed : speed;
}

function isInside(element: Element, outer: Element): boolean {
  let at: Element | null = element;
  while (at && at !== outer) {
    at = parentOf(at);
  }
  return at !== null;
}

/** Whether scrolling the list moves this element. */
function isMovedBy(list: Element, element: Element): boolean {
  let at: Element | null = element;
  while (at && at !== list && getComputedStyle(at).position !== "fixed") {
    at = parentOf(at);
  }
  return at === list && element !== list;
}

/** Where the element ends, with what sticks out of it. */
function bottomOf(element: Element): number {
  const box = element.getBoundingClientRect();
  const isOpen = element === document.body || getComputedStyle(element).overflowY === "visible";
  return isOpen ? Math.max(box.bottom, box.top + element.scrollHeight) : box.bottom;
}

/**
 * How far the list may go before what the player is using (the game, or its open menu) begins to
 * leave the screen: only as far as a part of it is still outside.
 */
function roomFor(used: Element, list: Element, isDown: boolean): number {
  const { top, bottom } = onScreen(list);
  return isDown ? bottomOf(used) - bottom : top - used.getBoundingClientRect().top;
}

/** What the player may be using: the game's canvas, and its menu while one is open. */
export interface Used {
  readonly area: Element | null;
  readonly menu: Element | null;
}

/** What the pointer scrolls when it rests at this place of this element, or null. */
export function findScroll(
  target: Element,
  { x, y }: { readonly x: number; readonly y: number },
  isOnControl: boolean,
  { area, menu }: Used
): Scroll | null {
  const used = menu && target !== area && isInside(target, menu) ? menu : area;
  const box = used?.getBoundingClientRect();
  const isOver =
    box !== undefined && x >= box.left && x <= box.right && y >= box.top && y <= bottomOf(used!);
  for (let element: Element | null = target; element; element = parentOf(element)) {
    const speed = speedAt(element, y);
    const isDown = speed > 0;
    if (speed !== 0 && canScroll(element, isDown)) {
      const room =
        used && isOver && isMovedBy(element, used) ? roomFor(used, element, isDown) : Infinity;
      if (room >= 1) {
        return { list: element, speed, room };
      }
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
