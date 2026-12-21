import { MENU_POSITIONS, PRESET_DEFINITIONS } from "../core/defaults.js";
import type { ConfigStore } from "../core/store.js";
import type { A11yConfig, DeepPartial, DeepReadonly } from "../core/types.js";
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
const MENU_SIZES = [1, 1.25, 1.5, 1.75, 2];
/** Game speed choices, as `gameSpeed` values. */
const GAME_SPEEDS = [0.25, 0.5, 0.75, 1];

type Config = DeepReadonly<A11yConfig>;

const percent = (value: number): string => `${Math.round(value * 100)}%`;

export class AccessibleMenu {
  private readonly store: ConfigStore;
  private readonly hostEl: HTMLDivElement;
  private readonly shadow: ShadowRoot;
  private readonly rootEl: HTMLDivElement;
  private readonly triggerBtn: HTMLButtonElement;
  private readonly backdropEl: HTMLDivElement;
  private readonly panelEl: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly statusEl: HTMLParagraphElement;
  /** Every control and how to read its current value from the config. */
  private readonly switches: Array<[HTMLButtonElement, (config: Config) => boolean]> = [];
  /** "Coming soon" switches: disabled while off, so players cannot rely on them yet. */
  private readonly comingSoon: Array<[HTMLButtonElement, (config: Config) => boolean]> = [];
  private readonly radios: Array<[HTMLInputElement, (config: Config) => boolean]> = [];
  private readonly sliders: Array<[HTMLInputElement, HTMLElement, (config: Config) => number]> = [];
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

    // Presets: one switch each, the main thing players come here for. A preset the SDK
    // cannot deliver yet stays visible but greyed out, so nobody relies on it.
    const presets = this.section("sa-presets-title", "Presets", "Combine as many as you need.");
    const presetGroup = el("div", "sa-group");
    for (const preset of PRESET_DEFINITIONS) {
      presetGroup.appendChild(
        this.switchRow(
          `sa-preset-${preset.id}`,
          preset.label,
          preset.description,
          (config) => config.presets[preset.id],
          () => {
            this.store.togglePreset(preset.id);
          },
          !preset.available
        )
      );
    }
    presets.appendChild(presetGroup);

    // Sound: what the game's audio cues look like, and how loud each channel is
    const sound = this.section("sa-sound-title", "Sound");
    const soundGroup = el("div", "sa-group");
    soundGroup.append(
      this.switchRow(
        "sa-captions",
        "Captions",
        "Shows sounds as text at the bottom of the screen.",
        (config) => config.paceAudio.captionsEnabled,
        () => {
          this.flip(({ paceAudio }) => ({
            paceAudio: { captionsEnabled: !paceAudio.captionsEnabled },
          }));
        }
      ),
      this.switchRow(
        "sa-radar",
        "Sound radar",
        "Markers around the middle of the screen point to each sound.",
        (config) => config.paceAudio.soundRadarEnabled,
        () => {
          this.flip(({ paceAudio }) => ({
            paceAudio: { soundRadarEnabled: !paceAudio.soundRadarEnabled },
          }));
        }
      ),
      this.sliderRow(
        "sa-volume-master",
        "All sound",
        (config) => config.paceAudio.masterVolume,
        (masterVolume) => ({ paceAudio: { masterVolume } })
      ),
      this.sliderRow(
        "sa-volume-sfx",
        "Effects",
        (config) => config.paceAudio.sfxVolume,
        (sfxVolume) => ({ paceAudio: { sfxVolume } })
      ),
      this.sliderRow(
        "sa-volume-music",
        "Music",
        (config) => config.paceAudio.musicVolume,
        (musicVolume) => ({ paceAudio: { musicVolume } })
      )
    );
    sound.appendChild(soundGroup);

    // Game: slow motion and pause
    const game = this.section("sa-game-title", "Game");
    const gameGroup = el("div", "sa-group");
    gameGroup.append(
      this.segmentsRow(
        "sa-speed",
        "Speed",
        "Slows the whole game so you have more time to react.",
        GAME_SPEEDS,
        (config) => config.paceAudio.gameSpeed,
        (gameSpeed) => ({ paceAudio: { gameSpeed } })
      ),
      this.switchRow(
        "sa-pause",
        "Pause game",
        "Stops the game until you turn this off.",
        (config) => config.paceAudio.paused,
        () => {
          this.flip(({ paceAudio }) => ({ paceAudio: { paused: !paceAudio.paused } }));
        }
      )
    );
    game.appendChild(gameGroup);

    // Display: how the menu itself looks
    const display = this.section("sa-display-title", "Display");
    const displayGroup = el("div", "sa-group");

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
      this.radios.push([input, (config) => config.ui.menuPosition === pos.value]);
      corners.appendChild(option);
    }
    positionField.append(positionText, corners);

    displayGroup.append(
      this.segmentsRow(
        "sa-size",
        "Menu size",
        null,
        MENU_SIZES,
        (config) => config.ui.uiScale,
        (uiScale) => ({ ui: { uiScale } })
      ),
      this.switchRow(
        "sa-font",
        "Readable font",
        "Wider spacing and letters that are easier to tell apart.",
        (config) => config.ui.readableFont,
        () => {
          this.flip(({ ui }) => ({ ui: { readableFont: !ui.readableFont } }));
        }
      ),
      positionField
    );
    display.appendChild(displayGroup);

    body.append(presets, sound, game, display);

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
    for (const [toggle, read] of this.switches) {
      toggle.setAttribute("aria-checked", String(read(config)));
    }
    // Still on (set through the API or saved earlier): the player can turn it off, once.
    for (const [toggle, read] of this.comingSoon) {
      const disabled = !read(config);
      if (disabled && !toggle.disabled && this.shadow.activeElement === toggle) {
        // Disabling the focused control would drop focus: move it to the next control.
        const focusable = this.getFocusableElements();
        const index = focusable.indexOf(toggle);
        toggle.disabled = true;
        (focusable[index + 1] ?? this.closeBtn).focus();
      }
      toggle.disabled = disabled;
    }
    for (const [input, read] of this.radios) {
      input.checked = read(config);
    }
    for (const [input, value, read] of this.sliders) {
      const current = read(config);
      input.value = String(current);
      input.setAttribute("aria-valuetext", percent(current));
      input.style.setProperty("--sa-fill", percent(current));
      value.textContent = percent(current);
    }
  }

  /** Mounts a full-screen layer under the menu (same scale and font settings), with its CSS. */
  public mountLayer(className: string, css: string): HTMLDivElement {
    const style = document.createElement("style");
    style.textContent = css;
    this.shadow.insertBefore(style, this.rootEl);
    const layer = el("div", className);
    this.rootEl.prepend(layer);
    return layer;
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

  /** Applies a patch computed from the current config (for on/off flips). */
  private flip(patch: (config: Config) => DeepPartial<A11yConfig>): void {
    this.store.update(patch(this.store.get()));
  }

  private fieldText(id: string, label: string, hint: string | null, tag?: string): HTMLElement {
    const text = el("span", "sa-field-text");
    const name = el("span", "sa-field-name", label);
    name.id = id;
    if (tag) {
      const line = el("span", "sa-name-line");
      const badge = el("span", "sa-soon", tag);
      badge.id = `${id}-tag`;
      line.append(name, badge);
      text.appendChild(line);
    } else {
      text.appendChild(name);
    }
    if (hint) {
      const description = el("span", "sa-field-hint", hint);
      description.id = `${id}-hint`;
      text.appendChild(description);
    }
    return text;
  }

  /**
   * A whole row that is one big on/off switch: name, one-line explanation, switch. A
   * `comingSoon` row is tagged "Coming soon" and disabled while it is off.
   */
  private switchRow(
    id: string,
    label: string,
    hint: string,
    read: (config: Config) => boolean,
    onToggle: () => void,
    comingSoon = false
  ): HTMLButtonElement {
    const row = button("sa-switch-row");
    row.setAttribute("role", "switch");
    row.setAttribute("aria-checked", "false");
    row.setAttribute("aria-labelledby", id);
    row.setAttribute("aria-describedby", comingSoon ? `${id}-tag ${id}-hint` : `${id}-hint`);
    const track = el("span", "sa-switch");
    track.setAttribute("aria-hidden", "true");
    row.append(this.fieldText(id, label, hint, comingSoon ? "Coming soon" : undefined), track);
    row.addEventListener("click", onToggle);
    this.switches.push([row, read]);
    if (comingSoon) {
      this.comingSoon.push([row, read]);
    }
    return row;
  }

  /** A row of equal choices (native radios), e.g. 25% / 50% / 75% / 100%. */
  private segmentsRow(
    id: string,
    label: string,
    hint: string | null,
    values: readonly number[],
    read: (config: Config) => number,
    patch: (value: number) => DeepPartial<A11yConfig>
  ): HTMLElement {
    const field = el("div", "sa-field");
    const group = el("div", "sa-segments");
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-labelledby", id);
    if (hint) {
      group.setAttribute("aria-describedby", `${id}-hint`);
    }
    for (const value of values) {
      const { option, input } = radio(id, String(value), "sa-segment");
      option.appendChild(el("span", "sa-segment-face", percent(value)));
      input.addEventListener("change", () => {
        this.store.update(patch(value));
      });
      // A value set through the API between two choices leaves none selected.
      this.radios.push([input, (config) => Math.abs(read(config) - value) < 0.001]);
      group.appendChild(option);
    }
    field.append(this.fieldText(id, label, hint), group);
    return field;
  }

  /** A labelled 0–100% slider (native range: arrow keys come from the browser). */
  private sliderRow(
    id: string,
    label: string,
    read: (config: Config) => number,
    patch: (value: number) => DeepPartial<A11yConfig>
  ): HTMLElement {
    const field = el("div", "sa-field sa-field-slider");
    const head = el("div", "sa-field-head");
    const name = el("label", "sa-field-name", label);
    name.htmlFor = id;
    const value = el("span", "sa-field-value", "100%");
    // Visual only: the slider's aria-valuetext already speaks the value.
    value.setAttribute("aria-hidden", "true");
    head.append(name, value);
    const input = el("input", "sa-range");
    input.id = id;
    input.type = "range";
    input.min = "0";
    input.max = "1";
    input.step = "0.05";
    input.addEventListener("input", () => {
      this.store.update(patch(Number.parseFloat(input.value)));
    });
    this.sliders.push([input, value, read]);
    field.append(head, input);
    return field;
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
