/**
 * The HTML controls of a game's menus, for players without a mouse or a keyboard: which ones
 * there are, and what one press, one step or a resting pointer does to each kind.
 */

const BUTTON_ROLES =
  '[role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], ' +
  '[role="menuitem"], [role="link"], [role="option"]';
/** Custom controls that listen to the arrow keys themselves. */
const ARROW_ROLES = '[role="slider"], [role="spinbutton"]';
const OWN_ARROWS = `${ARROW_ROLES}, [role="radio"], [role="tab"]`;

/** Everything the player can operate. */
export const CONTROLS =
  `button, a[href], summary, select, textarea, input:not([type="hidden"]), ` +
  `${BUTTON_ROLES}, ${ARROW_ROLES}`;
/** Space and Enter press these. */
const BUTTONS = `button, a[href], summary, ${BUTTON_ROLES}`;
/** These use more keys than Space and Enter while they have focus. */
const FIELDS =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], ' +
  `[role="combobox"], [role="listbox"], ${ARROW_ROLES}`;
/** These change their value with the arrow keys and Home, End, Page Up and Page Down. */
const VALUES = 'input[type="range"], input[type="radio"], [role="slider"]';
const VALUE_KEYS = /^(Arrow|Home$|End$|Page)/;
/** The player types in these: a click only gives them focus. */
const TEXT_FIELDS =
  'textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"])' +
  ':not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="image"]), ' +
  '[contenteditable=""], [contenteditable="true"], [role="textbox"]';

/** Up or down in value: to the next one or to the one before. */
export type Way = 1 | -1;

/** One press moves a slider by this share of its length, or by its own step if that is more. */
const SLIDER_MOVE = 0.1;

export function isTextField(control: Element): boolean {
  return control.matches(TEXT_FIELDS);
}

/** Space and Enter press it, or something it is part of. */
export function isButton(target: Element): boolean {
  return target.closest(FIELDS) === null && target.closest(BUTTONS) !== null;
}

/** True when what has the focus needs this key itself; the others still drive the game. */
export function usesKey(target: Element, code: string): boolean {
  const field = target.closest(FIELDS);
  const presses = code === "Space" || code === "Enter";
  if (field === null) {
    return presses && isButton(target);
  }
  if (field.matches(VALUES)) {
    return presses || VALUE_KEYS.test(code);
  }
  if (field.matches("input") && !isTextField(field)) {
    return presses;
  }
  // Letters are text, or jump to a choice of a list. A list closes with Escape by itself, before
  // the page hears of it.
  return !(field.matches("select") && code === "Escape");
}

export function isSlider(control: Element): control is HTMLInputElement {
  return control instanceof HTMLInputElement && control.type === "range";
}

function isRadio(control: Element): control is HTMLInputElement {
  return control instanceof HTMLInputElement && control.type === "radio";
}

export function isEnabled(control: Element): boolean {
  return !control.matches(":disabled") && !control.closest('[aria-disabled="true"], [inert]');
}

export function isVisible(control: Element): boolean {
  return typeof control.checkVisibility === "function"
    ? control.checkVisibility({ checkVisibilityCSS: true })
    : control.getClientRects().length > 0;
}

/** The radio buttons that belong together, in order. */
function radioGroup(radio: HTMLInputElement): HTMLInputElement[] {
  if (radio.name === "") {
    return [radio];
  }
  const root = radio.form ?? (radio.getRootNode() as ParentNode);
  return [...root.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter(
    (other) => other.name === radio.name && other.form === radio.form && isEnabled(other)
  );
}

/**
 * The controls of a menu in order, the way the Tab key visits them: a group of radio buttons is
 * one stop. Fields to type in are left out: a gamepad or a switch cannot type.
 */
export function getStops(menu: Element): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>(CONTROLS)].filter((control) => {
    if (control.tabIndex < 0 || isTextField(control) || !isEnabled(control)) {
      return false;
    }
    if (isRadio(control)) {
      const group = radioGroup(control);
      if (control !== (group.find((radio) => radio.checked) ?? group[0])) {
        return false;
      }
    }
    return isVisible(control);
  });
}

function changed(control: HTMLElement): void {
  control.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  control.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Returns whether the slider moved. */
function setSlider(slider: HTMLInputElement, value: number): boolean {
  const before = slider.value;
  // Past the property that React puts on the element: it would then miss the change.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
    slider,
    String(value)
  );
  if (slider.value === before) {
    return false;
  }
  changed(slider);
  return true;
}

function limitsOf(slider: HTMLInputElement): { min: number; max: number } {
  const min = slider.min === "" ? 0 : Number(slider.min);
  return { min, max: Math.max(min, slider.max === "" ? 100 : Number(slider.max)) };
}

/** A slider that stands upright (`writing-mode: vertical-lr`). */
export function isUpright(slider: Element): boolean {
  return getComputedStyle(slider).writingMode !== "horizontal-tb";
}

/** Puts the slider where the pointer is. */
export function setSliderAt(slider: HTMLInputElement, x: number, y: number): void {
  const box = slider.getBoundingClientRect();
  const { min, max } = limitsOf(slider);
  const [place, length] = isUpright(slider) ? [y - box.top, box.height] : [x - box.left, box.width];
  // The handle never goes past the ends: half of it is inside on each side.
  const room = Math.min(8, length / 4);
  const share = Math.min(1, Math.max(0, (place - room) / (length - 2 * room)));
  // This way round it begins at the right, or at the bottom.
  const fromStart = getComputedStyle(slider).direction === "rtl" ? 1 - share : share;
  setSlider(slider, min + fromStart * (max - min));
}

function moveSlider(slider: HTMLInputElement, way: Way): boolean {
  const { min, max } = limitsOf(slider);
  // Without a step of its own a slider goes by whole numbers.
  const own = slider.step === "any" ? 0 : Number(slider.step) > 0 ? Number(slider.step) : 1;
  const step = Math.max((max - min) * SLIDER_MOVE, own);
  return setSlider(slider, Math.min(max, Math.max(min, Number(slider.value) + way * step)));
}

/** The next list index; past the end it starts over, or stays. */
function nextIndex(index: number, way: Way, count: number, isEndless: boolean): number {
  const next = index + way;
  if (next >= 0 && next < count) {
    return next;
  }
  return isEndless ? (next + count) % count : index;
}

/** Key presses made here, for the control and not for the game. */
const ownKeys = new WeakSet<Event>();

export function isOwnKey(event: Event): boolean {
  return ownKeys.has(event);
}

/**
 * A key press for a custom control, which answers it as it does for a keyboard player. Returns
 * whether it kept the browser from using the key too.
 */
function sendKey(control: HTMLElement, key: string): boolean {
  const init = { key, code: key, bubbles: true, cancelable: true, composed: true };
  const [isUsed] = ["keydown", "keyup"].map((type) => {
    const event = new KeyboardEvent(type, init);
    ownKeys.add(event);
    return !control.dispatchEvent(event);
  });
  return isUsed!;
}

/** A right-to-left language: the next one is on the left. In vertical writing it is below. */
export function isRightToLeft(element: Element): boolean {
  const { direction, writingMode } = getComputedStyle(element);
  return direction === "rtl" && writingMode === "horizontal-tb";
}

/** One value up or down for a custom control. */
function sendValueKey(control: HTMLElement, way: Way): void {
  const isField = control.matches('[role="spinbutton"]');
  if (isField || (control.matches('[role="slider"]') && isRightToLeft(control))) {
    // A number field has only these. For a slider, left and right may have changed places in a
    // right-to-left language or not, and up is up either way; simple ones do not know it.
    const value = control.getAttribute("aria-valuenow");
    const isUsed = sendKey(control, way === 1 ? "ArrowUp" : "ArrowDown");
    if (isField || isUsed || control.getAttribute("aria-valuenow") !== value) {
      return;
    }
  }
  sendKey(control, way === 1 ? "ArrowRight" : "ArrowLeft");
}

/** Left or right on a gamepad: as the player sees it. Returns whether the control used it. */
export function adjustSideways(control: HTMLElement, way: Way): boolean {
  if (control.matches(OWN_ARROWS)) {
    // They know themselves where their left is.
    if (control.matches('[role="spinbutton"]')) {
      sendValueKey(control, way);
    } else {
      sendKey(control, way === 1 ? "ArrowRight" : "ArrowLeft");
    }
    return true;
  }
  const row = isSlider(control) ? control : (control.parentElement ?? control);
  return adjust(control, isRightToLeft(row) ? opposite(way) : way) !== 0;
}

function opposite(way: Way): Way {
  return way === 1 ? -1 : 1;
}

/**
 * Changes the value of a control that holds one (slider, list, radio buttons, tabs): one step
 * up or down. `isEndless`: past its end a list starts over and a slider turns round, because a
 * volume that starts over is mute. Returns the way it went, or 0 when there is no value to change.
 */
export function adjust(control: HTMLElement, way: Way, isEndless = false): Way | 0 {
  const back = opposite(way);
  if (isSlider(control)) {
    return !moveSlider(control, way) && isEndless && moveSlider(control, back) ? back : way;
  }
  if (control instanceof HTMLSelectElement) {
    const options = [...control.options].filter(
      (option) => !option.disabled && !(option.parentElement as HTMLOptGroupElement).disabled
    );
    const current = options.findIndex((option) => option.selected);
    const next = options[nextIndex(current, way, options.length, isEndless)];
    if (next && !next.selected) {
      control.selectedIndex = next.index;
      changed(control);
    }
    return way;
  }
  if (isRadio(control)) {
    const group = radioGroup(control);
    const checked = group.findIndex((radio) => radio.checked);
    const next = group[nextIndex(checked, way, group.length, isEndless)];
    if (next && !next.checked) {
      next.focus();
      next.click();
    }
    return way;
  }
  if (control.matches(OWN_ARROWS)) {
    const value = control.getAttribute("aria-valuenow");
    const end = control.getAttribute(way === 1 ? "aria-valuemax" : "aria-valuemin");
    const went = isEndless && value !== null && value === end ? back : way;
    sendValueKey(control, went);
    return went;
  }
  return 0;
}

/** What tells a control from others, to know it again when the game drew it anew. */
export function signatureOf(control: Element): string {
  const signs = ["type", "role", "id", "name"].map((name) => control.getAttribute(name));
  return [control.tagName, ...signs].join(" ");
}

/**
 * What one press does: clicks a button, or moves a slider or a list one step `way`. Returns the
 * way it went, for the next press of the same control: a slider that turned round goes on like
 * that. 0 when it was a click.
 */
export function pressControl(control: HTMLElement, way: Way): Way | 0 {
  const isChosen = control.matches('[aria-checked="true"], [aria-selected="true"]');
  const holdsValue =
    isSlider(control) ||
    control instanceof HTMLSelectElement ||
    (isRadio(control) && control.checked) ||
    control.matches(ARROW_ROLES) ||
    (isChosen && control.matches('[role="radio"], [role="tab"]'));
  const went = holdsValue && adjust(control, way, true);
  if (!went) {
    control.click();
  }
  return went || 0;
}
