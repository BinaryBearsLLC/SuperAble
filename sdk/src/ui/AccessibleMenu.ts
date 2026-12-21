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

const ICON_CHECK = `
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M5 12.5l4.5 4.5L19 7.5" />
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

export class AccessibleMenu {
  private readonly store: ConfigStore;
  private readonly hostEl: HTMLDivElement;
  private readonly shadow: ShadowRoot;
  private readonly rootEl: HTMLDivElement;
  private readonly triggerBtn: HTMLButtonElement;
  private readonly backdropEl: HTMLDivElement;
  private readonly panelEl: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly scaleSlider: HTMLInputElement;
  private readonly scaleValueEl: HTMLOutputElement;
  private readonly readableSwitch: HTMLButtonElement;
  private readonly statusEl: HTMLParagraphElement;
  private readonly presetButtons = new Map<
    PresetId,
    { button: HTMLButtonElement; state: HTMLSpanElement }
  >();
  private readonly positionButtons = new Map<MenuPosition, HTMLButtonElement>();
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
    this.triggerBtn.innerHTML = `${ICON_ACCESSIBILITY}<span>Accessibility</span>`;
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

    // Backdrop + side sheet (docked to the trigger's side of the screen)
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
      reopen.append("Open or close anytime with ", el("kbd", "", this.shortcut.label));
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

    // Presets: the primary choice, shown as large toggle tiles
    const presets = this.section(
      "sa-presets-title",
      "Presets",
      "Each preset turns on a group of settings. Combine as many as you need."
    );
    const presetGrid = el("div", "sa-presets");
    for (const preset of PRESET_DEFINITIONS) {
      const tile = button("sa-preset");
      tile.setAttribute("aria-pressed", "false");
      const name = el("span", "sa-preset-name", preset.label);
      name.id = `sa-preset-${preset.id}`;
      const description = el("span", "sa-preset-desc", preset.description);
      description.id = `sa-preset-${preset.id}-desc`;
      tile.setAttribute("aria-labelledby", name.id);
      tile.setAttribute("aria-describedby", description.id);
      const stateRow = el("span", "sa-preset-state");
      stateRow.setAttribute("aria-hidden", "true");
      const check = el("span", "sa-check");
      check.innerHTML = ICON_CHECK;
      const state = el("span", "", "Off");
      stateRow.append(check, state);
      tile.append(name, description, stateRow);
      tile.addEventListener("click", () => {
        const enabled = !this.store.get().presets[preset.id];
        this.store.togglePreset(preset.id, enabled);
        this.announce(`${preset.label} ${enabled ? "on" : "off"}`);
      });
      this.presetButtons.set(preset.id, { button: tile, state });
      presetGrid.appendChild(tile);
    }
    presets.appendChild(presetGrid);

    // Display: secondary settings, shown as a plain list
    const display = this.section("sa-display-title", "Display");
    const rows = el("div", "sa-rows");

    const sizeRow = el("div", "sa-row");
    const sizeHead = el("div", "sa-row-head");
    const sizeLabel = el("label", "sa-row-label", "Menu size");
    sizeLabel.htmlFor = "sa-menu-size";
    this.scaleValueEl = el("output", "sa-row-value", "100%");
    this.scaleValueEl.setAttribute("for", "sa-menu-size");
    // Visual only: the slider's aria-valuetext and the status line already speak the value.
    this.scaleValueEl.setAttribute("aria-hidden", "true");
    sizeHead.append(sizeLabel, this.scaleValueEl);
    const stepper = el("div", "sa-stepper");
    const smaller = button("sa-step", "−");
    smaller.setAttribute("aria-label", "Smaller menu");
    smaller.addEventListener("click", () => {
      this.setScale(this.store.get().ui.uiScale - 0.1);
    });
    this.scaleSlider = el("input", "sa-range");
    this.scaleSlider.id = "sa-menu-size";
    this.scaleSlider.type = "range";
    this.scaleSlider.min = "1";
    this.scaleSlider.max = "2";
    this.scaleSlider.step = "0.1";
    this.scaleSlider.addEventListener("input", () => {
      this.setScale(Number.parseFloat(this.scaleSlider.value));
    });
    const bigger = button("sa-step", "+");
    bigger.setAttribute("aria-label", "Bigger menu");
    bigger.addEventListener("click", () => {
      this.setScale(this.store.get().ui.uiScale + 0.1);
    });
    stepper.append(smaller, this.scaleSlider, bigger);
    sizeRow.append(sizeHead, stepper);

    const fontRow = el("div", "sa-row sa-row-inline");
    const fontText = this.rowText(
      "sa-font-label",
      "Readable font",
      "Wider spacing and letters that are easier to tell apart."
    );
    this.readableSwitch = button("sa-switch");
    this.readableSwitch.setAttribute("role", "switch");
    this.readableSwitch.setAttribute("aria-checked", "false");
    this.readableSwitch.setAttribute("aria-labelledby", "sa-font-label");
    this.readableSwitch.setAttribute("aria-describedby", "sa-font-label-hint");
    this.readableSwitch.appendChild(el("span", "sa-switch-thumb"));
    this.readableSwitch.addEventListener("click", () => {
      const next = !this.store.get().ui.readableFont;
      this.store.update({ ui: { readableFont: next } });
      this.announce(`Readable font ${next ? "on" : "off"}`);
    });
    fontRow.append(fontText, this.readableSwitch);

    const positionRow = el("div", "sa-row sa-row-inline");
    const positionText = this.rowText(
      "sa-position-label",
      "Button position",
      "Corner of the screen for the Accessibility button."
    );
    const corners = el("div", "sa-corners");
    corners.setAttribute("role", "group");
    corners.setAttribute("aria-labelledby", "sa-position-label");
    for (const pos of MENU_POSITIONS) {
      const corner = button(`sa-corner sa-corner-${pos.value}`);
      corner.setAttribute("aria-label", pos.label);
      corner.setAttribute("aria-pressed", "false");
      corner.addEventListener("click", () => {
        this.store.update({ ui: { menuPosition: pos.value } });
        this.announce(`Button moved to ${pos.label.toLowerCase()}`);
      });
      this.positionButtons.set(pos.value, corner);
      corners.appendChild(corner);
    }
    positionRow.append(positionText, corners);

    rows.append(sizeRow, fontRow, positionRow);
    display.appendChild(rows);

    body.append(presets, display, el("p", "sa-meta", `SuperAble ${version}`));

    // Footer: reset + live status
    const footer = el("footer", "sa-footer");
    const resetBtn = button("sa-reset", "Reset all settings");
    resetBtn.addEventListener("click", () => {
      this.store.reset();
      this.announce("All settings reset");
    });
    this.statusEl = el("p", "sa-status", "Changes save automatically");
    this.statusEl.setAttribute("role", "status");
    footer.append(resetBtn, this.statusEl);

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
      const posBtn = this.positionButtons.get(pos.value);
      if (posBtn) {
        posBtn.setAttribute("aria-pressed", String(config.ui.menuPosition === pos.value));
      }
    }

    this.scaleSlider.value = String(config.ui.uiScale);
    const scaleText = `${Math.round(config.ui.uiScale * 100)}%`;
    this.scaleValueEl.textContent = scaleText;
    this.scaleSlider.setAttribute("aria-valuetext", scaleText);

    this.readableSwitch.setAttribute("aria-checked", String(config.ui.readableFont));

    for (const [id, refs] of this.presetButtons) {
      const active = config.presets[id];
      refs.button.setAttribute("aria-pressed", String(active));
      refs.state.textContent = active ? "On" : "Off";
    }
  }

  private section(id: string, title: string, hint?: string): HTMLElement {
    const section = el("section", "sa-section");
    section.setAttribute("aria-labelledby", id);
    const heading = el("h3", "sa-section-title", title);
    heading.id = id;
    section.appendChild(heading);
    if (hint) {
      section.appendChild(el("p", "sa-section-hint", hint));
    }
    return section;
  }

  private rowText(id: string, label: string, hint: string): HTMLDivElement {
    const wrap = el("div", "sa-row-text");
    const labelEl = el("div", "sa-row-label", label);
    labelEl.id = id;
    const hintEl = el("div", "sa-row-hint", hint);
    hintEl.id = `${id}-hint`;
    wrap.append(labelEl, hintEl);
    return wrap;
  }

  private setScale(value: number): void {
    const next = Math.min(2, Math.max(1, Math.round(value * 10) / 10));
    this.store.update({ ui: { uiScale: next } });
    this.announce(`Menu size ${Math.round(next * 100)}%`);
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
