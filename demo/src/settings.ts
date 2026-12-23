import type {
  A11yConfig,
  ActionInfo,
  ColorblindMode,
  DeepPartial,
  DeepReadonly,
  HeadTrackingState,
  SettingRange,
  SuperAble,
  VisualTagRole,
} from "superable";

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
const SCAN_TIMES_MS = [6000, 4000, 3000, 2000, 1200, 800, 500];
const DWELL_TIMES_MS = [2000, 1200, 800, 500, 300];
const BRIGHTNESS_LEVELS = [0.5, 0.75, 1, 1.25, 1.5];
const CONTRAST_LEVELS = [0.5, 0.75, 1, 1.25, 1.5];

/** One choice in a group of radio buttons. */
interface Option<T> {
  value: T;
  label: string;
}

// SuperAble's colour filters, under the names this game shows for them.
const COLOUR_FILTERS: Option<ColorblindMode>[] = [
  { value: "none", label: "Off" },
  { value: "protanopia", label: "Protanopia (red)" },
  { value: "deuteranopia", label: "Deuteranopia (green)" },
  { value: "tritanopia", label: "Tritanopia (blue)" },
];

// What this game tags for outlines (in main.ts), under the names it shows for them.
const OUTLINED: Array<{ role: VisualTagRole; name: string }> = [
  { role: "enemy", name: "Enemy" },
  { role: "goal", name: "Exit" },
];

/** What this game tells the player about the webcam, for each state SuperAble reports. */
function headMessage({ status, faceVisible }: HeadTrackingState): string {
  switch (status) {
    case "off":
      return "";
    case "starting":
      return "Starting the camera…";
    case "on":
      return faceVisible
        ? "Following your head. Turn it to look around."
        : "No face in view. Sit in front of the camera.";
    case "denied":
      return "The camera is blocked. Allow the camera for this page in your browser, then turn this on again.";
    case "no-camera":
      return "No camera found. Plug one in, then turn this on again.";
    case "error":
      return "Head-tracking could not load. Check your internet connection, then turn this on again.";
  }
}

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
    const ranges = a11y.getRanges().paceAudio;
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
          ranges.masterVolume,
          (config) => config.paceAudio.masterVolume,
          (masterVolume) => ({ paceAudio: { masterVolume } })
        ),
        this.slider(
          "Effects",
          ranges.sfxVolume,
          (config) => config.paceAudio.sfxVolume,
          (sfxVolume) => ({ paceAudio: { sfxVolume } })
        ),
        this.slider(
          "Music",
          ranges.musicVolume,
          (config) => config.paceAudio.musicVolume,
          (musicVolume) => ({ paceAudio: { musicVolume } })
        ),
        this.slider(
          "Voices",
          ranges.voiceVolume,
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
          "Play with one button. Actions and menu controls light up one by one: press your button to use the lit one.",
          (config) => config.input.oneSwitchEnabled,
          (oneSwitchEnabled) => ({ input: { oneSwitchEnabled } })
        ),
        this.switchKeyField(),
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
      this.headTracking(),
      this.group("Picture", [
        this.radios(
          "Colour filter",
          "Shifts colours apart for the kind of colour blindness you pick.",
          COLOUR_FILTERS,
          (config) => config.visual.colorblindMode,
          (colorblindMode) => ({ visual: { colorblindMode } })
        ),
        this.choices(
          "Brightness",
          "Makes the whole picture darker or lighter.",
          BRIGHTNESS_LEVELS,
          (config) => config.visual.brightness,
          (brightness) => ({ visual: { brightness } })
        ),
        this.choices(
          "Contrast",
          "Makes light and dark differ more, or less.",
          CONTRAST_LEVELS,
          (config) => config.visual.contrast,
          (contrast) => ({ visual: { contrast } })
        ),
        this.switchField(
          "Outlines",
          "A line around the enemy and the exit, so they stand out from the background.",
          (config) => config.visual.highContrastOutline,
          (highContrastOutline) => ({ visual: { highContrastOutline } })
        ),
        this.outlineLegend(),
        this.switchField(
          "Limit flashes",
          "Dims sudden bright flashes.",
          (config) => config.visual.antiFlashEnabled,
          (antiFlashEnabled) => ({ visual: { antiFlashEnabled } })
        ),
        this.switchField(
          "Less motion",
          "No camera shake. Follows your system's setting until you choose here.",
          (config) => config.visual.reduceMotion,
          (reduceMotion) => ({ visual: { reduceMotion } })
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

  /**
   * One heading with its settings. Closed until the player opens it: with one switch or a
   * gamepad, a hundred controls in a row would take minutes to go through.
   */
  private group(title: string, fields: HTMLElement[], hint?: string): HTMLDetailsElement {
    const group = make("details", "settings-group");
    const summary = make("summary", "settings-title");
    const name = make("span", "", title);
    name.id = nextId("group");
    summary.appendChild(name);
    const body = make("div", "settings-fields");
    body.setAttribute("role", "group");
    body.setAttribute("aria-labelledby", name.id);
    if (hint) {
      body.appendChild(make("p", "settings-hint", hint));
    }
    body.append(...fields);
    group.append(summary, body);
    return group;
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
    const group = this.group("Presets", fields, "Combine as many as you need.");
    group.open = true;
    return group;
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

  /** Radio buttons for the steps of a number; `format` writes each step's label. */
  private choices(
    legend: string,
    hint: string,
    values: number[],
    read: (config: Config) => number,
    patch: (value: number) => DeepPartial<A11yConfig>,
    format: (value: number) => string = percent
  ): HTMLElement {
    return this.radios(
      legend,
      hint,
      values.map((value) => ({ value, label: format(value) })),
      read,
      patch,
      // Numbers are never exact: a step is the chosen one when the stored value is this close.
      (current, value) => Math.abs(current - value) < 0.001
    );
  }

  /** One radio button per option; `chosen` tells whether an option is the current value. */
  private radios<T extends string | number>(
    legend: string,
    hint: string,
    options: Option<T>[],
    read: (config: Config) => T,
    patch: (value: T) => DeepPartial<A11yConfig>,
    chosen: (current: T, value: T) => boolean = (current, value) => current === value
  ): HTMLElement {
    const fieldset = make("fieldset", "choice-field");
    const hintId = nextId("hint");
    fieldset.setAttribute("aria-describedby", hintId);
    fieldset.appendChild(make("legend", "field-name", legend));
    const hintEl = make("p", "field-desc", hint);
    hintEl.id = hintId;
    const list = make("div", "choices");
    const name = nextId("choice");
    for (const { value, label } of options) {
      const option = make("label", "choice");
      const input = make("input");
      input.type = "radio";
      input.name = name;
      input.value = String(value);
      input.addEventListener("change", () => {
        this.a11y.updateConfig(patch(value));
      });
      option.append(input, make("span", "", label));
      list.appendChild(option);
      this.syncs.push((config) => {
        input.checked = chosen(read(config), value);
      });
    }
    fieldset.append(hintEl, list);
    return fieldset;
  }

  /**
   * The outline colour of everything this game tags, next to its name. The colours are
   * SuperAble's (`visual.getOutlineStyle()`), so the legend always matches the picture.
   */
  private outlineLegend(): HTMLElement {
    const list = make("ul", "outline-legend");
    list.setAttribute("aria-label", "Outline colours");
    for (const { role, name } of OUTLINED) {
      const item = make("li");
      const swatch = make("span", "outline-swatch");
      swatch.setAttribute("aria-hidden", "true");
      item.append(swatch, name);
      list.appendChild(item);
      this.syncs.push(() => {
        swatch.style.backgroundColor = this.a11y.visual.getOutlineStyle().colors[role];
      });
    }
    return list;
  }

  /** A slider over the values SuperAble allows (`getRanges()`), in percent. */
  private slider(
    label: string,
    range: SettingRange,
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
    input.min = String(range.min * 100);
    input.max = String(range.max * 100);
    input.step = String(range.step * 100);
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

  /** How to leave the "press a key" prompt: a one-switch player has only their switch. */
  private wayOut(escape = "Esc"): string {
    const { oneSwitchEnabled, switchKeys } = this.a11y.getConfig().input;
    const [key] = switchKeys;
    return `${oneSwitchEnabled && key ? this.a11y.input.getKeyLabel(key) : escape} cancels`;
  }

  /** The button a one-switch player plays with: shown, and changed by pressing another one. */
  private switchKeyField(): HTMLElement {
    const row = make("div", "key-field");
    const keys = make("span", "key-list");
    const change = make("button", "btn-secondary btn-small");
    change.type = "button";
    const idle = (): void => {
      change.textContent = "Change";
      change.setAttribute("aria-label", "Change your button for one-switch scanning");
    };
    idle();
    change.addEventListener("click", () => {
      change.textContent = `Press your button (${this.wayOut()})`;
      this.status.textContent = `Press the button you want to play with. ${this.wayOut("Escape")}.`;
      void this.a11y.input.captureKey().then((code) => {
        idle();
        if (code !== null) {
          this.a11y.updateConfig({ input: { switchKeys: [code] } });
        }
        this.status.textContent =
          code === null
            ? "Button not changed"
            : `Your button is now ${this.a11y.input.getKeyLabel(code)}`;
      });
    });
    row.append(make("span", "field-name", "Your button"), keys, change);
    this.syncs.push((config) => {
      keys.replaceChildren(
        ...config.input.switchKeys.map((code) => make("kbd", "", this.a11y.input.getKeyLabel(code)))
      );
    });
    return row;
  }

  /**
   * Webcam head-tracking: the switch, what the camera is doing, a mirrored preview and a
   * button to set the neutral position. SuperAble opens the camera, follows the head and
   * reports how it is going (`input.getHeadTracking()`); this game only shows it.
   */
  private headTracking(): HTMLElement {
    const panel = make("div", "head-panel");
    const status = make("p", "head-status");
    status.setAttribute("role", "status");
    const preview = make("div", "head-preview");
    const video = make("video");
    video.muted = true;
    video.playsInline = true;
    video.setAttribute("aria-label", "Camera preview");
    // Shows how far the head is turned, so the player sees what the game sees.
    const dot = make("span", "head-dot");
    preview.append(video, dot);
    const center = make("button", "btn-secondary", "Set this as looking straight ahead");
    center.type = "button";
    center.addEventListener("click", () => {
      this.a11y.input.calibrateHead();
      this.status.textContent = "Neutral head position set";
    });
    panel.append(status, preview, center);

    let frame: number | null = null;
    const follow = (): void => {
      const { yaw, pitch } = this.a11y.input.getHeadTracking();
      dot.style.setProperty("--yaw", yaw.toFixed(3));
      dot.style.setProperty("--pitch", pitch.toFixed(3));
      frame = requestAnimationFrame(follow);
    };
    this.syncs.push(() => {
      const tracking = this.a11y.input.getHeadTracking();
      const message = headMessage(tracking);
      if (status.textContent !== message) {
        status.textContent = message;
      }
      status.hidden = message === "";
      if (video.srcObject !== tracking.stream) {
        video.srcObject = tracking.stream;
        if (tracking.stream) {
          void video.play().catch(() => undefined);
        }
      }
      preview.hidden = tracking.stream === null;
      dot.hidden = !tracking.faceVisible;
      center.hidden = tracking.status !== "on";
      // The dot is only followed while there is a head to follow.
      if (tracking.status === "on" && frame === null) {
        follow();
      } else if (tracking.status !== "on" && frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
      }
    });

    return this.group("Head movements", [
      this.switchField(
        "Webcam head-tracking",
        "Turn and nod your head to look around. The video stays on your device: nothing is recorded or sent.",
        (config) => config.input.webcamHeadTrackingEnabled,
        (webcamHeadTrackingEnabled) => ({ input: { webcamHeadTrackingEnabled } })
      ),
      panel,
    ]);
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
    const find = (id: string): ActionInfo | undefined => this.a11y.input.getAction(id) ?? undefined;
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
        change.textContent = `Press a key or button (${this.wayOut()})`;
        this.status.textContent = `Press the new key or gamepad button for ${label}. ${this.wayOut("Escape")}.`;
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
