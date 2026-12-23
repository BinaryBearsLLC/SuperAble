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

interface Extent {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * What the player sees of an element (the game, or its menu) where the pointer is on this part of
 * it, as far up as the list that scrolls it. The part counts as well: a panel may be taller than
 * the overlay it is in, or be over the canvas while the wrapper around it has no size. So do rows
 * that go on below their box. What is placed elsewhere on purpose does not: labels for screen
 * readers, a screen that waits outside the window.
 */
function extentOf(element: Element, part: Element, list: Element): Extent | null {
  let extent: Extent | null = null;
  let isPart = true;
  let last: Element | null = null;
  const add = (box: Extent): void => {
    if (box.right > box.left && box.bottom > box.top) {
      extent = extent ? combine(extent, box, Math.min, Math.max) : box;
    }
  };
  for (let at: Element | null = part; at && at !== list; at = parentOf(at)) {
    const box = at.getBoundingClientRect();
    // It hides what sticks out of it, or scrolls it. One without a size only holds what is placed
    // somewhere else.
    const hides = at !== document.body && getComputedStyle(at).overflowY !== "visible";
    const clips = hides && box.width > 0 && box.height > 0;
    if (!isPart) {
      extent = clips && extent ? combine(extent, box, Math.max, Math.min) : extent;
    } else if (clips) {
      extent = null;
      add(box);
    } else {
      add(box);
      if (!hides) {
        addRows(at, last, add);
      }
    }
    isPart &&= at !== element;
    last = at;
  }
  return extent;
}

/** The boxes of everything in the normal flow of an element, except this child of it. */
function addRows(element: Element, except: Element | null, add: (box: Extent) => void): void {
  const slotted = element instanceof HTMLSlotElement ? element.assignedElements() : [];
  const children = slotted.length > 0 ? slotted : (element.shadowRoot ?? element).children;
  for (const child of children) {
    const { display, position, overflowY } = getComputedStyle(child);
    const isPlaced = position === "absolute" || position === "fixed";
    if (child === except || isPlaced || (display !== "contents" && !isVisible(child))) {
      continue;
    }
    add(child.getBoundingClientRect());
    if (overflowY === "visible" && !child.matches("canvas, select, svg")) {
      addRows(child, null, add);
    }
  }
}

type Pick = (a: number, b: number) => number;

/** Two boxes as one: around both, or only what they share. */
function combine(a: Extent, b: Extent, start: Pick, end: Pick): Extent {
  return {
    left: start(a.left, b.left),
    top: start(a.top, b.top),
    right: end(a.right, b.right),
    bottom: end(a.bottom, b.bottom),
  };
}

/**
 * How far the list may go before what the player is using begins to leave the screen: only as far
 * as a part of it is still outside. Without a limit when the pointer is on something else.
 */
function roomFor(
  target: Element,
  { area, menu }: Used,
  list: Element,
  isDown: boolean,
  { x, y }: Place
): number {
  const isInMenu = menu !== null && target !== area && isInside(target, menu);
  for (const [element, part] of [isInMenu ? [menu, target] : [], [area, area]]) {
    const extent = element && part && isMovedBy(list, element) && extentOf(element, part, list);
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
  used: Used
): Scroll | null {
  for (let element: Element | null = target; element; element = parentOf(element)) {
    const speed = speedAt(element, place.y);
    const isDown = speed > 0;
    if (speed !== 0 && canScroll(element, isDown)) {
      const room = roomFor(target, used, element, isDown, place);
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
