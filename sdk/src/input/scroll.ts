import { isVisible } from "./controls.js";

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

/** Whether scrolling the list moves this element. */
function isMovedBy(list: Element, element: Element): boolean {
  let at: Element | null = element;
  while (at && at !== list && getComputedStyle(at).position !== "fixed") {
    at = parentOf(at);
  }
  return at === list && element !== list;
}

interface Extent {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * What the element takes up on the screen, with what sticks out of it: a wrapper without a size
 * around a panel over the canvas, a centred panel that is taller than its overlay. What a list
 * in it scrolls or hides does not count. Null when there is nothing to see.
 */
function extentOf(element: Element): Extent | null {
  const boxes: Extent[] = [];
  const add = (part: Element): void => {
    const box = part.getBoundingClientRect();
    if (box.width > 0 && box.height > 0 && isVisible(part)) {
      boxes.push(box);
    }
    const isOpen = part === document.body || getComputedStyle(part).overflowY === "visible";
    if (!isOpen || part.matches("canvas, select, svg")) {
      return;
    }
    for (const child of [...(part.shadowRoot?.children ?? []), ...part.children]) {
      if (getComputedStyle(child).position !== "fixed") {
        add(child);
      }
    }
  };
  add(element);
  return boxes.length === 0
    ? null
    : {
        left: Math.min(...boxes.map(({ left }) => left)),
        top: Math.min(...boxes.map(({ top }) => top)),
        right: Math.max(...boxes.map(({ right }) => right)),
        bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
      };
}

/**
 * How far the list may go before what the player is using (the game, or its open menu) begins to
 * leave the screen: only as far as a part of it is still outside. Anywhere else, no limit.
 */
function roomFor(
  used: ReadonlyArray<Element | null>,
  list: Element,
  isDown: boolean,
  { x, y }: Place
): number {
  for (const element of used) {
    const extent = element && isMovedBy(list, element) ? extentOf(element) : null;
    if (extent && x >= extent.left && x <= extent.right && y >= extent.top && y <= extent.bottom) {
      const { top, bottom } = onScreen(list);
      return isDown ? extent.bottom - bottom : top - extent.top;
    }
  }
  return Infinity;
}

/** A place in the window. */
interface Place {
  readonly x: number;
  readonly y: number;
}

/** What the player may be using: the game's canvas, and its menu while one is open. */
export interface Used {
  readonly area: Element | null;
  readonly menu: Element | null;
}

/** What the pointer scrolls when it rests at this place of this element, or null. */
export function findScroll(
  target: Element,
  place: Place,
  isOnControl: boolean,
  { area, menu }: Used
): Scroll | null {
  const used = target === area ? [area] : [menu, area];
  for (let element: Element | null = target; element; element = parentOf(element)) {
    const speed = speedAt(element, place.y);
    const isDown = speed > 0;
    if (speed !== 0 && canScroll(element, isDown)) {
      const room = roomFor(used, element, isDown, place);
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
