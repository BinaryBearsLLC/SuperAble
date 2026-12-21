import { MENU_POSITIONS, PRESET_DEFINITIONS } from "../core/defaults.js";
import type { ConfigStore } from "../core/store.js";
import type { A11yConfig, DeepReadonly, MenuPosition, PresetId } from "../core/types.js";
import { matchesShortcut, parseShortcut } from "./shortcut.js";
import type { KeyShortcut } from "./shortcut.js";
import { MENU_STYLES } from "./styles.js";

export interface AccessibleMenuOptions {
  store: ConfigStore;
  version: string;
  container?: HTMLElement | undefined;
  /** See `SuperAbleOptions.menuShortcut`. */
  shortcut?: string | false | undefined;
}

function isActivationKey(event: KeyboardEvent): boolean {
  return event.key === "Enter" || event.key === " ";
}

function isEditableElement(target: EventTarget | undefined): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

const ICON_ACCESSIBILITY = `
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="4.5" r="2" />
  <path d="M5 9.5h14" />
  <path d="M12 9.5v5.5" />
  <path d="M9 21l3-6 3 6" />
</svg>`;

const ICON_CLOSE = `
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
  <path d="M6 6l12 12M18 6L6 18" />
</svg>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function button(className: string, text?: string): HTMLButtonElement {
  const node = el("button", className, text);
  node.type = "button";
  return node;
}

/** Native radio inside its label: arrow keys, focus and checked state come from the browser. */
function radio(
  name: string,
  value: string,
  className: string
): { option: HTMLLabelElement; input: HTMLInputElement } {
  const option = el("label", className);
  const input = el("input", "sa-native");
  input.type = "radio";
  input.name = name;
  input.value = value;
  option.appendChild(input);
  return { option, input };
}

/** Menu size choices, as `uiScale` values. */
const MENU_SIZES = [1, 1.25, 1.5, 1.75, 2] as const;

export class AccessibleMenu {
  private readonly store: ConfigStore;
  private readonly hostEl: HTMLDivElement;
  private readonly shadow: ShadowRoot;
  private readonly rootEl: HTMLDivElement;
  private readonly triggerBtn: HTMLButtonElement;
  private readonly backdropEl: HTMLDivElement;
  private readonly panelEl: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly readableSwitch: HTMLButtonElement;
  private readonly statusEl: HTMLParagraphElement;
  private readonly presetSwitches = new Map<PresetId, HTMLButtonElement>();
  private readonly sizeInputs = new Map<number, HTMLInputElement>();
  private readonly positionInputs = new Map<MenuPosition, HTMLInputElement>();
  private readonly unsubscribe: () => void;
  private readonly shortcut: KeyShortcut | null;

  /** Keys whose keydown reached the game: their keyup must reach it too (no stuck keys). */
  private readonly keysDownInGame = new Set<string>();
  /** Keys whose keydown the menu swallowed: their keyup is swallowed as well. */
  private readonly keysDownInMenu = new Set<string>();
  /** Where focus goes back on close: the trigger, a host page element, or nowhere. */
  private returnFocusTo: HTMLElement | "trigger" | null = null;

  private openState = false;
  private disposed = false;

  /**
   * Single capture-phase keyboard gate on `window`, so it runs before any game listener.
   * While the menu is open the game receives no key presses; key releases for keys the
   * game already saw pressed are always let through so nothing stays "held".
   */
  private readonly onWindowKeyDown = (event: KeyboardEvent): void => {
    const fromMenu = this.isFromMenu(event);

    if (
      this.shortcut &&
      matchesShortcut(event, this.shortcut) &&
      (fromMenu || !isEditableElement(event.composedPath()[0]))
    ) {
      this.swallowKeyDown(event);
      event.preventDefault();
      if (!event.repeat) {
        this.toggle();
      }
      return;
    }

    if (!this.openState) {
      if (fromMenu && isActivationKey(event)) {
        // Enter/Space on the trigger button opens the menu; the game must not react.
        this.swallowKeyDown(event);
      } else if (event.code) {
        this.keysDownInGame.add(event.code);
        this.keysDownInMenu.delete(event.code);
      }
      return;
    }

    this.swallowKeyDown(event);

    if (event.key === "Escape") {
      event.preventDefault();
      this.close();
    } else if (event.key === "Tab") {
      this.trapFocus(event);
    }
  };

  private readonly onWindowKeyUp = (event: KeyboardEvent): void => {
    if (this.keysDownInGame.delete(event.code)) {
      return;
    }
    if (this.keysDownInMenu.delete(event.code)) {
      event.stopPropagation();
    }
  };

  private readonly onWindowBlur = (): void => {
    // Key releases are not delivered while the page is unfocused.
    this.keysDownInGame.clear();
    this.keysDownInMenu.clear();
  };

  constructor({ store, version, container, shortcut }: AccessibleMenuOptions) {
    this.store = store;
    this.shortcut = parseShortcut(shortcut);

    this.hostEl = document.createElement("div");
    this.hostEl.setAttribute("data-superable-ui", "true");
    this.shadow = this.hostEl.attachShadow({ mode: "open" });

    const styleEl = document.createElement("style");
    styleEl.textContent = MENU_STYLES;
    this.shadow.appendChild(styleEl);

    this.rootEl = el("div", "sa-root pos-bottom-right");
    this.shadow.appendChild(this.rootEl);

    // Floating trigger button
    this.triggerBtn = button("sa-trigger");
    this.triggerBtn.setAttribute("aria-label", "Open SuperAble accessibility settings");
    this.triggerBtn.setAttribute("aria-haspopup", "dialog");
    this.triggerBtn.setAttribute("aria-expanded", "false");
    this.triggerBtn.setAttribute("aria-controls", "sa-panel");
    this.triggerBtn.innerHTML = `<span class="sa-trigger-icon">${ICON_ACCESSIBILITY}</span><span>Accessibility</span>`;
    if (this.shortcut) {
      this.triggerBtn.setAttribute("aria-keyshortcuts", this.shortcut.label);
      this.triggerBtn.title = `Accessibility settings (${this.shortcut.label})`;
    }
    this.triggerBtn.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    });
    this.triggerBtn.addEventListener("mousedown", (event) => {
      event.stopPropagation();
    });
    this.triggerBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.toggle();
    });
    this.rootEl.appendChild(this.triggerBtn);

    // Backdrop + panel (opens in the trigger's corner)
    this.backdropEl = el("div", "sa-backdrop");
    this.backdropEl.hidden = true;
    this.backdropEl.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    });
    this.backdropEl.addEventListener("mousedown", (event) => {
      event.stopPropagation();
    });
    this.backdropEl.addEventListener("click", (event) => {
      event.stopPropagation();
      if (event.target === this.backdropEl) {
        this.close();
      }
    });
    this.rootEl.appendChild(this.backdropEl);

    this.panelEl = el("section", "sa-panel");
    this.panelEl.id = "sa-panel";
    this.panelEl.setAttribute("role", "dialog");
    this.panelEl.setAttribute("aria-modal", "true");
    this.panelEl.setAttribute("aria-labelledby", "sa-title");
    this.panelEl.addEventListener("click", (event) => {
      event.stopPropagation();
    });
    this.backdropEl.appendChild(this.panelEl);

    // Header: title, how to reopen, close
    const header = el("header", "sa-header");
    const heading = el("div", "sa-heading");
    const title = el("h2", "sa-title", "Accessibility");
    title.id = "sa-title";
    heading.appendChild(title);
    if (this.shortcut) {
      const reopen = el("p", "sa-subtitle");
      reopen.append(el("kbd", "", this.shortcut.label), " opens and closes this menu");
      heading.appendChild(reopen);
    }
    this.closeBtn = button("sa-icon-btn");
    this.closeBtn.setAttribute("aria-label", "Close accessibility settings");
    this.closeBtn.innerHTML = ICON_CLOSE;
    this.closeBtn.addEventListener("click", () => {
      this.close();
    });
    header.append(heading, this.closeBtn);

    const body = el("div", "sa-body");

    // Presets: one switch each, the main thing players come here for
    const presets = this.section("sa-presets-title", "Presets", "Combine as many as you need.");
    const presetGroup = el("div", "sa-group");
    for (const preset of PRESET_DEFINITIONS) {
      const toggle = this.switchRow(`sa-preset-${preset.id}`, preset.label, preset.description);
      toggle.addEventListener("click", () => {
        this.store.togglePreset(preset.id, !this.store.get().presets[preset.id]);
      });
      this.presetSwitches.set(preset.id, toggle);
      presetGroup.appendChild(toggle);
    }
    presets.appendChild(presetGroup);

    // Display: how the menu itself looks
    const display = this.section("sa-display-title", "Display");
    const displayGroup = el("div", "sa-group");

    const sizeField = el("div", "sa-field");
    const sizeLabel = el("div", "sa-field-name", "Menu size");
    sizeLabel.id = "sa-size-label";
    const sizes = el("div", "sa-segments");
    sizes.setAttribute("role", "radiogroup");
    sizes.setAttribute("aria-labelledby", sizeLabel.id);
    for (const size of MENU_SIZES) {
      const { option, input } = radio("sa-size", String(size), "sa-segment");
      option.appendChild(el("span", "sa-segment-face", `${Math.round(size * 100)}%`));
      input.addEventListener("change", () => {
        this.store.update({ ui: { uiScale: size } });
      });
      this.sizeInputs.set(size, input);
      sizes.appendChild(option);
    }
    sizeField.append(sizeLabel, sizes);

    this.readableSwitch = this.switchRow(
      "sa-font",
      "Readable font",
      "Wider spacing and letters that are easier to tell apart."
    );
    this.readableSwitch.addEventListener("click", () => {
      this.store.update({ ui: { readableFont: !this.store.get().ui.readableFont } });
    });

    const positionField = el("div", "sa-field sa-field-inline");
    const positionText = el("div", "sa-field-text");
    const positionLabel = el("div", "sa-field-name", "Button position");
    positionLabel.id = "sa-position-label";
    positionText.append(
      positionLabel,
      el("div", "sa-field-hint", "Corner of the screen for the Accessibility button.")
    );
    const corners = el("div", "sa-corners");
    corners.setAttribute("role", "radiogroup");
    corners.setAttribute("aria-labelledby", positionLabel.id);
    for (const pos of MENU_POSITIONS) {
      const { option, input } = radio("sa-position", pos.value, `sa-corner sa-corner-${pos.value}`);
      const mark = el("span", "sa-corner-mark");
      mark.setAttribute("aria-hidden", "true");
      option.append(mark, el("span", "sa-sr-only", pos.label));
      input.addEventListener("change", () => {
        this.store.update({ ui: { menuPosition: pos.value } });
      });
      this.positionInputs.set(pos.value, input);
      corners.appendChild(option);
    }
    positionField.append(positionText, corners);

    displayGroup.append(sizeField, this.readableSwitch, positionField);
    display.appendChild(displayGroup);

    body.append(presets, display);

    // Footer: reset, version, and a screen-reader-only status line
    const footer = el("footer", "sa-footer");
    const resetBtn = button("sa-text-btn", "Reset all settings");
    resetBtn.addEventListener("click", () => {
      this.store.reset();
      this.announce("All settings reset");
    });
    this.statusEl = el("p", "sa-sr-only");
    this.statusEl.setAttribute("role", "status");
    footer.append(resetBtn, el("span", "sa-meta", `SuperAble ${version}`), this.statusEl);

    this.panelEl.append(header, body, footer);

    // Mount into host container
    const target = container ?? document.body;
    target.appendChild(this.hostEl);

    // Capture keyboard events while panel is open so Tab/Esc work reliably over games
    window.addEventListener("keydown", this.onWindowKeyDown, true);
    window.addEventListener("keyup", this.onWindowKeyUp, true);
    window.addEventListener("blur", this.onWindowBlur);

    // Subscribe to reactive store and render initial state
    this.unsubscribe = this.store.subscribe((config) => {
      this.syncFromConfig(config);
    });
    this.syncFromConfig(this.store.get());
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(): void {
    if (this.disposed || this.openState) {
      return;
    }
    this.openState = true;
    this.backdropEl.hidden = false;
    this.triggerBtn.setAttribute("aria-expanded", "true");

    const active = document.activeElement;
    if (active === this.hostEl) {
      this.returnFocusTo = "trigger";
    } else if (active instanceof HTMLElement && active !== document.body) {
      this.returnFocusTo = active;
    } else {
      this.returnFocusTo = null;
    }

    if (typeof document !== "undefined" && document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore browser pointer lock exit errors
      }
    }

    this.closeBtn.focus();
  }

  public close(): void {
    if (this.disposed || !this.openState) {
      return;
    }
    this.openState = false;
    this.backdropEl.hidden = true;
    this.triggerBtn.setAttribute("aria-expanded", "false");
    this.restoreFocus();
  }

  public toggle(): void {
    if (this.openState) {
      this.close();
    } else {
      this.open();
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.openState = false;
    this.unsubscribe();
    window.removeEventListener("keydown", this.onWindowKeyDown, true);
    window.removeEventListener("keyup", this.onWindowKeyUp, true);
    window.removeEventListener("blur", this.onWindowBlur);
    this.hostEl.remove();
  }

  private syncFromConfig(config: DeepReadonly<A11yConfig>): void {
    this.rootEl.style.setProperty("--sa-scale", String(config.ui.uiScale));
    this.rootEl.classList.toggle("sa-readable", config.ui.readableFont);
    this.rootEl.classList.toggle("sa-reduce-motion", config.visual.reduceMotion);

    for (const pos of MENU_POSITIONS) {
      this.rootEl.classList.toggle(`pos-${pos.value}`, config.ui.menuPosition === pos.value);
    }
    for (const [value, input] of this.positionInputs) {
      input.checked = config.ui.menuPosition === value;
    }
    // A size set through the API between two choices leaves none selected.
    for (const [size, input] of this.sizeInputs) {
      input.checked = Math.abs(config.ui.uiScale - size) < 0.001;
    }

    this.readableSwitch.setAttribute("aria-checked", String(config.ui.readableFont));
    for (const [id, toggle] of this.presetSwitches) {
      toggle.setAttribute("aria-checked", String(config.presets[id]));
    }
  }

  private section(id: string, title: string, hint?: string): HTMLElement {
    const section = el("section", "sa-section");
    section.setAttribute("aria-labelledby", id);
    const head = el("div", "sa-section-head");
    const heading = el("h3", "sa-section-title", title);
    heading.id = id;
    head.appendChild(heading);
    if (hint) {
      head.appendChild(el("p", "sa-section-hint", hint));
    }
    section.appendChild(head);
    return section;
  }

  /** A whole row that is one big on/off switch: name, one-line explanation, switch. */
  private switchRow(id: string, label: string, hint: string): HTMLButtonElement {
    const row = button("sa-switch-row");
    row.setAttribute("role", "switch");
    row.setAttribute("aria-checked", "false");
    row.setAttribute("aria-labelledby", id);
    row.setAttribute("aria-describedby", `${id}-hint`);
    const text = el("span", "sa-field-text");
    const name = el("span", "sa-field-name", label);
    name.id = id;
    const description = el("span", "sa-field-hint", hint);
    description.id = `${id}-hint`;
    text.append(name, description);
    const track = el("span", "sa-switch");
    track.setAttribute("aria-hidden", "true");
    row.append(text, track);
    return row;
  }

  private isFromMenu(event: Event): boolean {
    return event.composedPath().includes(this.hostEl);
  }

  private swallowKeyDown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.code && !this.keysDownInGame.has(event.code)) {
      this.keysDownInMenu.add(event.code);
    }
  }

  /**
   * Returns focus to where it was before opening: the trigger if the menu was opened from
   * it, the host element that had focus, or nowhere (so gameplay keys reach the game
   * instead of re-activating the trigger button).
   */
  private restoreFocus(): void {
    const target = this.returnFocusTo;
    this.returnFocusTo = null;
    if (target === "trigger") {
      this.triggerBtn.focus();
    } else if (target && target.isConnected) {
      target.focus({ preventScroll: true });
    } else {
      const active = this.shadow.activeElement;
      if (active instanceof HTMLElement) {
        active.blur();
      }
    }
  }

  private announce(message: string): void {
    this.statusEl.textContent = message;
  }

  private getFocusableElements(): HTMLElement[] {
    const selector =
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(this.panelEl.querySelectorAll<HTMLElement>(selector));
  }

  private trapFocus(event: KeyboardEvent): void {
    const focusable = this.getFocusableElements();
    if (focusable.length === 0) {
      return;
    }

    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = this.shadow.activeElement as HTMLElement | null;

    if (event.shiftKey) {
      if (!active || active === first || !this.panelEl.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !this.panelEl.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }
}
