import { MENU_POSITIONS, PRESET_DEFINITIONS } from "../core/defaults.js";
import type { ConfigStore } from "../core/store.js";
import type { A11yConfig, MenuPosition, PresetId } from "../core/types.js";
import { MENU_STYLES } from "./styles.js";

export interface AccessibleMenuOptions {
  store: ConfigStore;
  version: string;
  container?: HTMLElement | undefined;
}

const A11Y_ICON_SVG = `
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="4.5" r="2" />
  <path d="M5 9.5h14" />
  <path d="M12 9.5v5.5" />
  <path d="M9 21l3-6 3 6" />
</svg>
`;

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
  private readonly scaleValueEl: HTMLSpanElement;
  private readonly readableSwitch: HTMLButtonElement;
  private readonly statusEl: HTMLDivElement;
  private readonly presetButtons = new Map<
    PresetId,
    { button: HTMLButtonElement; pill: HTMLSpanElement }
  >();
  private readonly positionButtons = new Map<MenuPosition, HTMLButtonElement>();
  private readonly unsubscribe: () => void;

  private openState = false;
  private disposed = false;

  private readonly onWindowKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState) {
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }

    if (event.key === "Tab") {
      this.trapFocus(event);
      return;
    }

    if (!event.composedPath().includes(this.hostEl)) {
      event.stopPropagation();
    }
  };

  private readonly onWindowKeyUp = (event: KeyboardEvent): void => {
    if (this.openState && !event.composedPath().includes(this.hostEl)) {
      event.stopPropagation();
    }
  };

  constructor({ store, version, container }: AccessibleMenuOptions) {
    this.store = store;

    this.hostEl = document.createElement("div");
    this.hostEl.setAttribute("data-superable-ui", "true");
    this.hostEl.addEventListener("keydown", (event) => {
      if (this.openState || event.key === "Enter" || event.key === " ") {
        event.stopPropagation();
      }
    });
    this.hostEl.addEventListener("keyup", (event) => {
      if (this.openState || event.key === "Enter" || event.key === " ") {
        event.stopPropagation();
      }
    });
    this.shadow = this.hostEl.attachShadow({ mode: "open" });

    const styleEl = document.createElement("style");
    styleEl.textContent = MENU_STYLES;
    this.shadow.appendChild(styleEl);

    this.rootEl = document.createElement("div");
    this.rootEl.className = "sa-root pos-bottom-right";
    this.shadow.appendChild(this.rootEl);

    // Floating trigger button
    this.triggerBtn = document.createElement("button");
    this.triggerBtn.type = "button";
    this.triggerBtn.className = "sa-trigger";
    this.triggerBtn.setAttribute("aria-label", "Open SuperAble accessibility settings");
    this.triggerBtn.setAttribute("aria-haspopup", "dialog");
    this.triggerBtn.setAttribute("aria-expanded", "false");
    this.triggerBtn.setAttribute("aria-controls", "sa-panel");
    this.triggerBtn.innerHTML = `${A11Y_ICON_SVG}<span>Accessibility</span>`;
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

    // Backdrop + modal panel
    this.backdropEl = document.createElement("div");
    this.backdropEl.className = "sa-backdrop";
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

    this.panelEl = document.createElement("section");
    this.panelEl.id = "sa-panel";
    this.panelEl.className = "sa-panel";
    this.panelEl.setAttribute("role", "dialog");
    this.panelEl.setAttribute("aria-modal", "true");
    this.panelEl.setAttribute("aria-labelledby", "sa-title");
    this.panelEl.addEventListener("click", (event) => {
      event.stopPropagation();
    });
    this.backdropEl.appendChild(this.panelEl);

    // Header
    const header = document.createElement("div");
    header.className = "sa-header";

    const titleGroup = document.createElement("div");
    titleGroup.className = "sa-title-group";

    const title = document.createElement("h2");
    title.id = "sa-title";
    title.className = "sa-title";
    title.textContent = "Accessibility";

    const versionBadge = document.createElement("span");
    versionBadge.className = "sa-badge";
    versionBadge.textContent = `v${version}`;

    titleGroup.append(title, versionBadge);

    this.closeBtn = document.createElement("button");
    this.closeBtn.type = "button";
    this.closeBtn.className = "sa-close";
    this.closeBtn.setAttribute("aria-label", "Close accessibility settings");
    this.closeBtn.textContent = "×";
    this.closeBtn.addEventListener("click", () => {
      this.close();
    });

    header.append(titleGroup, this.closeBtn);
    this.panelEl.appendChild(header);

    // Scrollable body
    const body = document.createElement("div");
    body.className = "sa-body";
    this.panelEl.appendChild(body);

    // Section 1: Quick Presets
    const presetsSection = document.createElement("div");
    presetsSection.className = "sa-section";
    const presetsHeading = document.createElement("h3");
    presetsHeading.className = "sa-section-title";
    presetsHeading.textContent = "Quick Presets";
    presetsSection.appendChild(presetsHeading);

    const presetsGrid = document.createElement("div");
    presetsGrid.className = "sa-presets-grid";
    for (const preset of PRESET_DEFINITIONS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sa-preset-btn";
      btn.setAttribute("aria-pressed", "false");

      const textWrap = document.createElement("span");
      textWrap.className = "sa-preset-text";

      const labelEl = document.createElement("span");
      labelEl.className = "sa-preset-label";
      labelEl.textContent = preset.label;

      const descEl = document.createElement("span");
      descEl.className = "sa-preset-desc";
      descEl.textContent = preset.description;

      textWrap.append(labelEl, descEl);

      const pill = document.createElement("span");
      pill.className = "sa-pill";
      pill.textContent = "Off";

      btn.append(textWrap, pill);
      btn.addEventListener("click", () => {
        const wasOn = this.store.get().presets[preset.id];
        this.store.togglePreset(preset.id);
        this.announce(`${preset.label} preset ${wasOn ? "disabled" : "enabled"}`);
      });

      this.presetButtons.set(preset.id, { button: btn, pill });
      presetsGrid.appendChild(btn);
    }
    presetsSection.appendChild(presetsGrid);
    body.appendChild(presetsSection);

    // Section 2: Interface & Display
    const displaySection = document.createElement("div");
    displaySection.className = "sa-section";
    const displayHeading = document.createElement("h3");
    displayHeading.className = "sa-section-title";
    displayHeading.textContent = "Interface & Display";
    displaySection.appendChild(displayHeading);

    // UI Scale control
    const scaleControl = document.createElement("div");
    scaleControl.className = "sa-control";

    const scaleHeader = document.createElement("div");
    scaleHeader.className = "sa-control-row";

    const scaleLabel = document.createElement("label");
    scaleLabel.className = "sa-label";
    scaleLabel.htmlFor = "sa-ui-scale";
    scaleLabel.textContent = "UI Scale";

    this.scaleValueEl = document.createElement("span");
    this.scaleValueEl.className = "sa-value";
    this.scaleValueEl.textContent = "100%";

    scaleHeader.append(scaleLabel, this.scaleValueEl);

    const scaleRow = document.createElement("div");
    scaleRow.className = "sa-scale-row";

    const decBtn = document.createElement("button");
    decBtn.type = "button";
    decBtn.className = "sa-step-btn";
    decBtn.setAttribute("aria-label", "Decrease UI scale");
    decBtn.textContent = "−";
    decBtn.addEventListener("click", () => {
      const next = Math.max(1.0, Math.round((this.store.get().ui.uiScale - 0.1) * 10) / 10);
      this.store.update({ ui: { uiScale: next } });
      this.announce(`UI scale set to ${Math.round(next * 100)}%`);
    });

    this.scaleSlider = document.createElement("input");
    this.scaleSlider.id = "sa-ui-scale";
    this.scaleSlider.type = "range";
    this.scaleSlider.className = "sa-range";
    this.scaleSlider.min = "1";
    this.scaleSlider.max = "2";
    this.scaleSlider.step = "0.1";
    this.scaleSlider.addEventListener("input", () => {
      const value = Number.parseFloat(this.scaleSlider.value);
      this.store.update({ ui: { uiScale: value } });
      this.announce(`UI scale set to ${Math.round(value * 100)}%`);
    });

    const incBtn = document.createElement("button");
    incBtn.type = "button";
    incBtn.className = "sa-step-btn";
    incBtn.setAttribute("aria-label", "Increase UI scale");
    incBtn.textContent = "+";
    incBtn.addEventListener("click", () => {
      const next = Math.min(2.0, Math.round((this.store.get().ui.uiScale + 0.1) * 10) / 10);
      this.store.update({ ui: { uiScale: next } });
      this.announce(`UI scale set to ${Math.round(next * 100)}%`);
    });

    scaleRow.append(decBtn, this.scaleSlider, incBtn);
    scaleControl.append(scaleHeader, scaleRow);
    displaySection.appendChild(scaleControl);

    // Readable Font toggle
    const fontControl = document.createElement("div");
    fontControl.className = "sa-control";

    const fontRow = document.createElement("div");
    fontRow.className = "sa-control-row";

    const fontText = document.createElement("div");
    const fontLabel = document.createElement("div");
    fontLabel.id = "sa-readable-font-label";
    fontLabel.className = "sa-label";
    fontLabel.textContent = "Readable Font";
    const fontHint = document.createElement("div");
    fontHint.className = "sa-hint";
    fontHint.textContent = "Wider letter spacing and dyslexia-friendly typography.";
    fontText.append(fontLabel, fontHint);

    this.readableSwitch = document.createElement("button");
    this.readableSwitch.type = "button";
    this.readableSwitch.className = "sa-switch";
    this.readableSwitch.setAttribute("role", "switch");
    this.readableSwitch.setAttribute("aria-checked", "false");
    this.readableSwitch.setAttribute("aria-labelledby", "sa-readable-font-label");
    this.readableSwitch.textContent = "Off";
    this.readableSwitch.addEventListener("click", () => {
      const next = !this.store.get().ui.readableFont;
      this.store.update({ ui: { readableFont: next } });
      this.announce(`Readable font ${next ? "enabled" : "disabled"}`);
    });

    fontRow.append(fontText, this.readableSwitch);
    fontControl.appendChild(fontRow);
    displaySection.appendChild(fontControl);

    // Menu Position selector
    const posControl = document.createElement("div");
    posControl.className = "sa-control";

    const posLabel = document.createElement("div");
    posLabel.className = "sa-label";
    posLabel.textContent = "Menu Position";

    const posGrid = document.createElement("div");
    posGrid.className = "sa-position-grid";
    posGrid.setAttribute("role", "group");
    posGrid.setAttribute("aria-label", "Menu corner position");

    for (const pos of MENU_POSITIONS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sa-pos-btn";
      btn.textContent = pos.label;
      btn.setAttribute("aria-pressed", "false");
      btn.addEventListener("click", () => {
        this.store.update({ ui: { menuPosition: pos.value } });
        this.announce(`Menu moved to ${pos.label}`);
      });
      this.positionButtons.set(pos.value, btn);
      posGrid.appendChild(btn);
    }

    posControl.append(posLabel, posGrid);
    displaySection.appendChild(posControl);

    body.appendChild(displaySection);

    // Footer
    const footer = document.createElement("div");
    footer.className = "sa-footer";

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "sa-reset-btn";
    resetBtn.textContent = "Reset to Defaults";
    resetBtn.addEventListener("click", () => {
      this.store.reset();
      this.announce("Settings reset to defaults");
    });

    this.statusEl = document.createElement("div");
    this.statusEl.className = "sa-status";
    this.statusEl.setAttribute("role", "status");
    this.statusEl.setAttribute("aria-live", "polite");
    this.statusEl.textContent = "Auto-saved";

    footer.append(resetBtn, this.statusEl);
    this.panelEl.appendChild(footer);

    // Mount into host container
    const target = container ?? document.body;
    target.appendChild(this.hostEl);

    // Capture keyboard events while panel is open so Tab/Esc work reliably over games
    window.addEventListener("keydown", this.onWindowKeyDown, true);
    window.addEventListener("keyup", this.onWindowKeyUp, true);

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
    this.triggerBtn.focus();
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
    this.hostEl.remove();
  }

  private syncFromConfig(config: Readonly<A11yConfig>): void {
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
    this.scaleValueEl.textContent = `${Math.round(config.ui.uiScale * 100)}%`;

    this.readableSwitch.setAttribute("aria-checked", String(config.ui.readableFont));
    this.readableSwitch.textContent = config.ui.readableFont ? "On" : "Off";

    for (const [id, refs] of this.presetButtons) {
      const active = config.presets[id];
      refs.button.setAttribute("aria-pressed", String(active));
      refs.pill.textContent = active ? "On" : "Off";
      refs.pill.classList.toggle("is-on", active);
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
