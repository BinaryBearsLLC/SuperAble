/**
 * The HTML controls of a game's menus, for players without a mouse or a keyboard: which ones
 * there are, and what one press, one step or a resting pointer does to each kind.
 */

const BUTTON_ROLES =
  '[role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], ' +
  '[role="menuitem"], [role="link"], [role="option"]';
/** Custom controls that listen to the arrow keys themselves. */
const ARROW_ROLES = '[role="slider"], [role="spinbutton"]';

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

export function isVisible(control: HTMLElement): boolean {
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

function setSlider(slider: HTMLInputElement, value: number): void {
  const before = slider.value;
  // Past the property that React puts on the element: it would then miss the change.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
    slider,
    String(value)
  );
  if (slider.value !== before) {
    changed(slider);
  }
}

function limitsOf(slider: HTMLInputElement): { min: number; max: number } {
  const min = slider.min === "" ? 0 : Number(slider.min);
  return { min, max: Math.max(min, slider.max === "" ? 100 : Number(slider.max)) };
}

/** Puts the slider where the pointer is. */
export function setSliderAt(slider: HTMLInputElement, clientX: number): void {
  const { left, width } = slider.getBoundingClientRect();
  const { min, max } = limitsOf(slider);
  // The handle never goes past the ends: half of it is inside on each side.
  const room = Math.min(8, width / 4);
  const share = Math.min(1, Math.max(0, (clientX - left - room) / (width - 2 * room)));
  const fromStart = getComputedStyle(slider).direction === "rtl" ? 1 - share : share;
  setSlider(slider, min + fromStart * (max - min));
}

function moveSlider(slider: HTMLInputElement, direction: 1 | -1, startOver: boolean): void {
  const { min, max } = limitsOf(slider);
  const step = Math.max((max - min) * SLIDER_MOVE, Number(slider.step) || 0);
  const before = slider.value;
  setSlider(slider, Math.min(max, Math.max(min, Number(before) + direction * step)));
  if (slider.value === before && startOver) {
    setSlider(slider, direction === 1 ? min : max);
  }
}

/** The list index `direction` away from `index`; past the end it starts over, or stays. */
function nextIndex(index: number, direction: 1 | -1, count: number, startOver: boolean): number {
  const next = index + direction;
  if (next >= 0 && next < count) {
    return next;
  }
  return startOver ? (next + count) % count : index;
}

/** Key presses made here, for the control and not for the game. */
const ownKeys = new WeakSet<Event>();

export function isOwnKey(event: Event): boolean {
  return ownKeys.has(event);
}

/** A key press for a custom control, which answers it as it does for a keyboard player. */
function sendKey(control: HTMLElement, key: string): void {
  const init = { key, code: key, bubbles: true, cancelable: true, composed: true };
  for (const type of ["keydown", "keyup"]) {
    const event = new KeyboardEvent(type, init);
    ownKeys.add(event);
    control.dispatchEvent(event);
  }
}

/**
 * Changes the value of a control that holds one (slider, list, radio buttons, tabs): one step
 * up or down. Returns false when the control has no value to change.
 */
export function adjust(control: HTMLElement, direction: 1 | -1, startOver = false): boolean {
  if (isSlider(control)) {
    moveSlider(control, direction, startOver);
    return true;
  }
  if (control instanceof HTMLSelectElement) {
    const options = [...control.options].filter(
      (option) => !option.disabled && !(option.parentElement as HTMLOptGroupElement).disabled
    );
    const current = options.findIndex((option) => option.selected);
    const next = options[nextIndex(current, direction, options.length, startOver)];
    if (next && !next.selected) {
      control.selectedIndex = next.index;
      changed(control);
    }
    return true;
  }
  if (isRadio(control)) {
    const group = radioGroup(control);
    const checked = group.findIndex((radio) => radio.checked);
    const next = group[nextIndex(checked, direction, group.length, startOver)];
    if (next && !next.checked) {
      next.focus();
      next.click();
    }
    return true;
  }
  if (control.matches(`${ARROW_ROLES}, [role="radio"], [role="tab"]`)) {
    const value = control.getAttribute("aria-valuenow");
    const end = control.getAttribute(direction === 1 ? "aria-valuemax" : "aria-valuemin");
    const [step, other] = direction === 1 ? ["ArrowRight", "Home"] : ["ArrowLeft", "End"];
    sendKey(control, startOver && value !== null && value === end ? other : step);
    return true;
  }
  return false;
}

/** What one press does: clicks a button, moves a slider or a list one step on, and over again. */
export function pressControl(control: HTMLElement): void {
  const isChosen = control.matches('[aria-checked="true"], [aria-selected="true"]');
  const holdsValue =
    isSlider(control) ||
    control instanceof HTMLSelectElement ||
    (isRadio(control) && control.checked) ||
    control.matches(ARROW_ROLES) ||
    (isChosen && control.matches('[role="radio"], [role="tab"]'));
  if (!holdsValue || !adjust(control, 1, true)) {
    control.click();
  }
}
