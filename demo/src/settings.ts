import type { A11yConfig, ActionInfo, DeepPartial, DeepReadonly, SuperAble } from "superable";

/**
 * This game's own accessibility options screen. It is drawn in the game's style and only
 * calls SuperAble's public API: the presets and their availability come from `getPresets()`,
 * every change goes through `updateConfig()`/`togglePreset()`, and `subscribe()` keeps the
 * controls in sync. SuperAble holds the rules (ranges, unavailable presets, saving).
 */

type Config = DeepReadonly<A11yConfig>;

// The steps this game offers; SuperAble keeps every value inside its allowed range.
const SPEEDS = [0.25, 0.5, 0.75, 1];
const TEXT_SIZES = [1, 1.25, 1.5, 1.75, 2];
const DEAD_ZONES = [0, 0.15, 0.3, 0.45, 0.6];
const SENSITIVITIES = [0.5, 0.75, 1, 1.5, 2];
const SCAN_TIMES_MS = [3000, 2000, 1200, 800, 500];
const DWELL_TIMES_MS = [800, 500, 300];

const percent = (value: number): string => `${Math.round(value * 100)}%`;
const seconds = (ms: number): string => `${ms / 1000} s`;

let uid = 0;
const nextId = (prefix: string): string => `${prefix}-${++uid}`;

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export class SettingsScreen {
  private readonly syncs: Array<(config: Config) => void> = [];
  private readonly status = make("p", "sr-only");

  constructor(
    private readonly a11y: SuperAble,
    root: HTMLElement
  ) {
    this.status.setAttribute("role", "status");
    root.replaceChildren(
      this.presets(),
      this.group("Sound", [
        this.switchField(
          "Captions",
          "Shows sounds as text at the bottom of the screen.",
          (config) => config.paceAudio.captionsEnabled,
          (captionsEnabled) => ({ paceAudio: { captionsEnabled } })
        ),
        this.switchField(
          "Sound radar",
          "Markers around the middle of the screen point to each sound.",
          (config) => config.paceAudio.soundRadarEnabled,
          (soundRadarEnabled) => ({ paceAudio: { soundRadarEnabled } })
        ),
        this.slider(
          "All sound",
          (config) => config.paceAudio.masterVolume,
          (masterVolume) => ({ paceAudio: { masterVolume } })
        ),
        this.slider(
          "Effects",
          (config) => config.paceAudio.sfxVolume,
          (sfxVolume) => ({ paceAudio: { sfxVolume } })
        ),
        this.slider(
          "Music",
          (config) => config.paceAudio.musicVolume,
          (musicVolume) => ({ paceAudio: { musicVolume } })
        ),
        this.slider(
          "Voices",
          (config) => config.paceAudio.voiceVolume,
          (voiceVolume) => ({ paceAudio: { voiceVolume } })
        ),
      ]),
      this.group("Game", [
        this.choices(
          "Speed",
          "Slows the whole game so you have more time to react.",
          SPEEDS,
          (config) => config.paceAudio.gameSpeed,
          (gameSpeed) => ({ paceAudio: { gameSpeed } })
        ),
        this.switchField(
          "Pause game",
          "Stops the game until you turn this off.",
          (config) => config.paceAudio.paused,
          (paused) => ({ paceAudio: { paused } })
        ),
      ]),
      ...this.controls(),
      this.group("Gamepad and pointer", [
        this.choices(
          "Stick dead zone",
          "How far a stick must move before it counts. Raise it if your hand shakes.",
          DEAD_ZONES,
          (config) => config.input.deadzone,
          (deadzone) => ({ input: { deadzone } })
        ),
        this.choices(
          "Sensitivity",
          "How much a small move of the stick, the mouse or the pointer does.",
          SENSITIVITIES,
          (config) => config.input.sensitivity,
          (sensitivity) => ({ input: { sensitivity } })
        ),
      ]),
      this.group("One button", [
        this.switchField(
          "One-switch scanning",
          "Play with one button. Actions light up one by one: press your button to do the lit one (Space, Enter, the gamepad's bottom button or a click on the game).",
          (config) => config.input.oneSwitchEnabled,
          (oneSwitchEnabled) => ({ input: { oneSwitchEnabled } })
        ),
        this.choices(
          "Scan time",
          "How long each action stays lit.",
          SCAN_TIMES_MS,
          (config) => config.input.oneSwitchIntervalMs,
          (oneSwitchIntervalMs) => ({ input: { oneSwitchIntervalMs } }),
          seconds
        ),
      ]),
      this.group("Eye tracker or head mouse", [
        this.switchField(
          "Eye-gaze mode",
          "The pointer stays free. Move it to the screen edges to look around; rest it on a button to click it.",
          (config) => config.input.eyeGazeMode,
          (eyeGazeMode) => ({ input: { eyeGazeMode } })
        ),
        this.choices(
          "Dwell time",
          "How long the pointer rests on a button before it clicks.",
          DWELL_TIMES_MS,
          (config) => config.input.dwellTimeMs,
          (dwellTimeMs) => ({ input: { dwellTimeMs } }),
          seconds
        ),
      ]),
      this.group("Text", [
        this.choices(
          "Text size",
          "Menus, captions and markers.",
          TEXT_SIZES,
          (config) => config.ui.uiScale,
          (uiScale) => ({ ui: { uiScale } })
        ),
        this.switchField(
          "Readable font",
          "Wider spacing and letters that are easier to tell apart.",
          (config) => config.ui.readableFont,
          (readableFont) => ({ ui: { readableFont } })
        ),
      ]),
      this.resetButton(),
      this.status
    );
    this.sync(a11y.getConfig());
    a11y.subscribe((config) => {
      this.sync(config);
    });
  }

  /** The first control a keyboard user should land on. */
  public firstControl(): HTMLElement | null {
    return document.querySelector<HTMLElement>("#a11y-settings input:not(:disabled)");
  }

  private sync(config: Config): void {
    for (const sync of this.syncs) {
      sync(config);
    }
    // The game applies the player's text preferences to everything it draws.
    document.documentElement.style.setProperty("--ui-scale", String(config.ui.uiScale));
    document.body.classList.toggle("readable-font", config.ui.readableFont);
  }

  private group(title: string, fields: HTMLElement[], hint?: string): HTMLElement {
    const fieldset = make("fieldset", "settings-group");
    fieldset.appendChild(make("legend", "settings-title", title));
    if (hint) {
      fieldset.appendChild(make("p", "settings-hint", hint));
    }
    fieldset.append(...fields);
    return fieldset;
  }

  private presets(): HTMLElement {
    const fields = this.a11y.getPresets().map((preset) =>
      this.switchField(
        preset.label,
        preset.description,
        (config) => config.presets[preset.id],
        null,
        preset.available
          ? (on) => {
              this.a11y.togglePreset(preset.id, on);
            }
          : null
      )
    );
    return this.group("Presets", fields, "Combine as many as you need.");
  }

  /** A switch; `onChange` null means SuperAble cannot deliver it yet ("Coming soon"). */
  private switchField(
    label: string,
    description: string,
    read: (config: Config) => boolean,
    patch: ((on: boolean) => DeepPartial<A11yConfig>) | null,
    onChange: ((on: boolean) => void) | null = null
  ): HTMLElement {
    const nameId = nextId("name");
    const descId = nextId("desc");
    const field = make("label", "switch-field");
    const text = make("span", "field-text");
    const name = make("span", "field-name", label);
    name.id = nameId;
    const desc = make("span", "field-desc", description);
    desc.id = descId;
    const input = make("input", "switch");
    input.type = "checkbox";
    input.setAttribute("role", "switch");
    input.setAttribute("aria-labelledby", nameId);
    input.setAttribute("aria-describedby", descId);

    const comingSoon = patch === null && onChange === null;
    if (comingSoon) {
      const tagId = nextId("tag");
      const tag = make("span", "soon", "Coming soon");
      tag.id = tagId;
      name.append(" ", tag);
      input.setAttribute("aria-describedby", `${tagId} ${descId}`);
      input.disabled = true;
      field.classList.add("is-soon");
    }
    text.append(name, desc);
    field.append(text, input);

    input.addEventListener("change", () => {
      if (onChange) {
        onChange(input.checked);
      } else if (patch) {
        this.a11y.updateConfig(patch(input.checked));
      }
    });
    this.syncs.push((config) => {
      input.checked = read(config);
    });
    return field;
  }

  private choices(
    legend: string,
    hint: string,
    values: number[],
    read: (config: Config) => number,
    patch: (value: number) => DeepPartial<A11yConfig>,
    format: (value: number) => string = percent
  ): HTMLElement {
    const fieldset = make("fieldset", "choice-field");
    const hintId = nextId("hint");
    fieldset.setAttribute("aria-describedby", hintId);
    fieldset.appendChild(make("legend", "field-name", legend));
    const hintEl = make("p", "field-desc", hint);
    hintEl.id = hintId;
    const options = make("div", "choices");
    const name = nextId("choice");
    for (const value of values) {
      const option = make("label", "choice");
      const input = make("input");
      input.type = "radio";
      input.name = name;
      input.value = String(value);
      input.addEventListener("change", () => {
        this.a11y.updateConfig(patch(value));
      });
      option.append(input, make("span", "", format(value)));
      options.appendChild(option);
      this.syncs.push((config) => {
        input.checked = Math.abs(read(config) - value) < 0.001;
      });
    }
    fieldset.append(hintEl, options);
    return fieldset;
  }

  private slider(
    label: string,
    read: (config: Config) => number,
    patch: (value: number) => DeepPartial<A11yConfig>
  ): HTMLElement {
    const id = nextId("slider");
    const field = make("div", "slider-field");
    const head = make("div", "slider-head");
    const name = make("label", "field-name", label);
    name.htmlFor = id;
    const value = make("span", "slider-value");
    value.setAttribute("aria-hidden", "true");
    head.append(name, value);
    const input = make("input", "slider");
    input.id = id;
    input.type = "range";
    input.min = "0";
    input.max = "100";
    input.step = "5";
    input.addEventListener("input", () => {
      this.a11y.updateConfig(patch(Number(input.value) / 100));
    });
    field.append(head, input);
    this.syncs.push((config) => {
      const current = read(config);
      input.value = String(Math.round(current * 100));
      input.setAttribute("aria-valuetext", percent(current));
      value.textContent = percent(current);
    });
    return field;
  }

  /**
   * Controls: one row per game action with its keys and gamepad inputs and a "Change" button,
   * plus the options each action supports. SuperAble knows the actions (`input.getActions()`),
   * waits for the new key or gamepad input (`captureKey`), stores it in place of the old one
   * of the same device and frees it from other actions (`rebind`).
   */
  private controls(): HTMLElement[] {
    const actions = this.a11y.input.getActions();
    if (actions.length === 0) {
      return [];
    }
    const find = (id: string): ActionInfo | undefined =>
      this.a11y.input.getActions().find((action) => action.id === id);
    const fields: HTMLElement[] = [];

    for (const { id, label } of actions) {
      const row = make("div", "key-field");
      const name = make("span", "field-name", label);
      const keys = make("span", "key-list");
      const change = make("button", "btn-secondary btn-small");
      change.type = "button";
      const idle = (): void => {
        change.textContent = "Change";
        change.setAttribute("aria-label", `Change the key for ${label}`);
      };
      idle();
      change.addEventListener("click", () => {
        change.textContent = "Press a key or button (Esc cancels)";
        this.status.textContent = `Press the new key or gamepad button for ${label}. Escape cancels.`;
        void this.a11y.input.captureKey().then((code) => {
          idle();
          if (code === null) {
            this.status.textContent = "Key not changed";
            return;
          }
          const lost = this.a11y.input
            .rebind(id, [code])
            .map((other) => find(other)?.label ?? other);
          const key = this.a11y.input.getKeyLabel(code);
          this.status.textContent =
            lost.length > 0
              ? `${label} is now ${key}. ${lost.join(", ")} no longer uses that key.`
              : `${label} is now ${key}`;
        });
      });
      row.append(name, keys, change);
      fields.push(row);
      this.syncs.push(() => {
        const codes = find(id)?.keys ?? [];
        keys.replaceChildren(
          ...(codes.length > 0
            ? codes.map((code) => make("kbd", "", this.a11y.input.getKeyLabel(code)))
            : [make("span", "no-key", "No key")])
        );
      });
    }

    for (const action of actions) {
      if (action.supportsToggle) {
        fields.push(
          this.switchField(
            `${action.label}: press once`,
            "One press turns it on, the next turns it off. No need to hold the key.",
            () => find(action.id)?.toggle ?? false,
            (on) => ({ input: { holdToToggle: { [action.id]: on } } })
          )
        );
      }
      if (action.supportsAntiMash) {
        fields.push(
          this.switchField(
            `${action.label}: hold`,
            "Holding the key counts as pressing it again and again.",
            () => find(action.id)?.antiMash ?? false,
            (on) => ({ input: { antiMashing: { [action.id]: on } } })
          )
        );
      }
    }
    return [this.group("Controls", fields)];
  }

  /** Reset asks first: one stray click must not throw away a player's whole setup. */
  private resetButton(): HTMLElement {
    const area = make("div", "reset-area");
    const reset = make("button", "btn-secondary", "Reset accessibility settings");
    reset.type = "button";

    const confirm = make("div", "reset-confirm");
    const questionId = nextId("question");
    const question = make("p", "reset-question", "Reset every accessibility setting?");
    question.id = questionId;
    confirm.setAttribute("role", "group");
    confirm.setAttribute("aria-labelledby", questionId);
    const yes = make("button", "btn-danger", "Reset settings");
    yes.type = "button";
    const no = make("button", "btn-secondary", "Keep my settings");
    no.type = "button";
    const buttons = make("div", "reset-buttons");
    buttons.append(no, yes);
    confirm.append(question, buttons);
    confirm.hidden = true;

    const ask = (asking: boolean): void => {
      confirm.hidden = !asking;
      reset.hidden = asking;
      // The safe choice gets focus; afterwards, focus returns to where the player was.
      (asking ? no : reset).focus();
    };
    reset.addEventListener("click", () => {
      this.status.textContent = "";
      ask(true);
    });
    no.addEventListener("click", () => {
      ask(false);
    });
    yes.addEventListener("click", () => {
      this.a11y.resetConfig();
      ask(false);
      this.status.textContent = "Accessibility settings reset";
    });
    confirm.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        ask(false);
      }
    });

    area.append(reset, confirm);
    return area;
  }
}
