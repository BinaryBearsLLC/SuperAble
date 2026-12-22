import type { A11yConfig, DeepReadonly, SuperAble } from "superable";
import { PROBLEMS } from "./problems";
import type { Problem } from "./problems";
import { SettingsScreen } from "./settings";

/**
 * Demo panel for developers: the hostile problems, the game's own accessibility settings
 * and the integration code. It only uses SuperAble's public API; the rules, timing and
 * saving stay in SuperAble (AGENTS.md rule 1), the look is this game's.
 */

// Lines stay within 42 characters, so the code reads without wrapping at 20px text.
export const INTEGRATION_SNIPPET = `import { SuperAble } from "superable";

const a11y = new SuperAble({
  renderer,
  scene,
  camera,
});

// Your own settings screen, your style
// (this demo: settings.ts).
const presets = a11y.getPresets();
a11y.updateConfig({
  paceAudio: { captionsEnabled: true },
});
a11y.subscribe((config) => sync(config));

// Game loop: speed and pause.
const dt = a11y.pace.getDelta(
  timer.getDelta()
);

// Controls: your actions, the player's
// keys, gamepad and options.
a11y.input.defineActions({
  sprint: {
    label: "Sprint",
    defaultKeys: [
      "ShiftLeft",
      "GamepadButton10",
    ],
    supportsToggle: true,
  },
});
if (a11y.input.isActive("sprint")) run();

// One switch or eye gaze: your own
// on-screen buttons (assist-view.ts).
const screen =
  a11y.input.getOnScreenActions();
if (screen) drawButtons(screen);
if (a11y.input.isPointerLockAllowed()) {
  canvas.requestPointerLock();
}
const look = a11y.input.getEdgeLook();

// Your menus, with a gamepad or one
// switch: say which one is open.
a11y.input.setMenu(pauseScreen);

// Webcam head-tracking: "HeadYaw+" and
// the like are inputs, next to keys.
// Show its state on your settings screen.
const head = a11y.input.getHeadTracking();
preview.srcObject = head.stream;

// When a sound plays: report it, and
// play it at the player's volume.
a11y.audio.emitCue({
  label: "Beep",
  source: speaker,
  category: "danger",
});
gain.gain.value =
  0.25 * a11y.audio.getGain("sfx");

// Picture: tell SuperAble what your
// objects are, for the outlines.
a11y.visual.tag(enemy, "enemy");

// Shake the camera only when the player
// has not asked for less motion.
if (!a11y.visual.shouldReduceMotion()) {
  shakeCamera();
}

// Draw the frame with this, in place of
// renderer.render(scene, camera): colour
// filter, brightness, contrast, flash
// limiter and outlines.
a11y.render();

// Every frame, after rendering: draw the
// cues your way (this demo: cue-view.ts).
for (const cue of a11y.audio.getCues()) {
  drawCue(cue);
}`;

export interface Bench {
  /** Opens the panel on the Accessibility tab, with focus on its first control. */
  showSettings(): void;
}

export interface BenchActions {
  flash(): void;
  beep(): void;
  /** Whether the flash and the beeps also fire on their own timers. */
  setAutoEvents(on: boolean): void;
}

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`[Demo] Missing #${id} in index.html`);
  }
  return node as T;
}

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

/** One problem: what it is, who it hurts, its fix with its live state, how to try it, its code. */
function renderProblem(
  problem: Problem,
  actions: BenchActions,
  a11y: SuperAble
): {
  item: HTMLLIElement;
  sync: (config: DeepReadonly<A11yConfig>) => void;
} {
  const item = make("li", "problem");
  const head = make("div", "problem-head");
  head.appendChild(make("h3", "problem-title", problem.title));
  if (problem.trigger) {
    const trigger = problem.trigger;
    const run = make(
      "button",
      "btn-secondary btn-small",
      trigger === "flash" ? "Flash now" : "Beep now"
    );
    run.type = "button";
    run.addEventListener("click", () => {
      if (trigger === "flash") {
        actions.flash();
      } else {
        actions.beep();
      }
    });
    head.appendChild(run);
  }
  item.append(head, make("p", "problem-impact", problem.impact));

  const fix = make("p", "problem-fix");
  const state = make("span", "state");
  fix.append(make("span", "problem-fix-label", "Fix "), problem.fix, state);
  const howTo = make("p", "problem-howto", problem.howTo);
  const code = make("details", "snippet");
  const pre = make("pre", "code");
  pre.appendChild(make("code", "", problem.code));
  code.append(make("summary", "", "Code in this game"), pre);
  item.append(fix, howTo, code);

  return {
    item,
    sync: (config) => {
      const on = problem.isOn(config, a11y);
      item.classList.toggle("is-fixed", on);
      state.textContent = on ? "On" : "Off";
      state.classList.toggle("is-on", on);
      howTo.hidden = on;
    },
  };
}

function renderProblems(
  actions: BenchActions,
  a11y: SuperAble
): Array<(config: DeepReadonly<A11yConfig>) => void> {
  const list = byId("ready-list");
  return PROBLEMS.map((problem) => {
    const { item, sync } = renderProblem(problem, actions, a11y);
    list.appendChild(item);
    return sync;
  });
}

/** Accessible tabs (arrow keys, Home, End); returns a function that selects a tab by id. */
function setupTabs(): (id: string) => void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const select = (tab: HTMLButtonElement): void => {
    for (const other of tabs) {
      const selected = other === tab;
      other.setAttribute("aria-selected", String(selected));
      other.tabIndex = selected ? 0 : -1;
      byId(other.getAttribute("aria-controls") ?? "").hidden = !selected;
    }
  };
  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener("click", () => {
      select(tab);
    });
    tab.addEventListener("keydown", (event) => {
      const last = tabs.length - 1;
      const target =
        event.key === "ArrowRight"
          ? tabs[index === last ? 0 : index + 1]
          : event.key === "ArrowLeft"
            ? tabs[index === 0 ? last : index - 1]
            : event.key === "Home"
              ? tabs[0]
              : event.key === "End"
                ? tabs[last]
                : undefined;
      if (target) {
        event.preventDefault();
        select(target);
        target.focus();
      }
    });
  }
  return (id) => {
    select(byId<HTMLButtonElement>(id));
  };
}

function setupCopy(): void {
  byId("integration-code").textContent = INTEGRATION_SNIPPET;
  const copy = byId<HTMLButtonElement>("copy-code");
  copy.addEventListener("click", () => {
    navigator.clipboard.writeText(INTEGRATION_SNIPPET).then(
      () => {
        copy.textContent = "Copied";
        window.setTimeout(() => {
          copy.textContent = "Copy code";
        }, 2000);
      },
      () => {
        copy.textContent = "Copy blocked: select the code instead";
      }
    );
  });
}

/** Panel chrome: hide/show and automatic events. Returns a function that shows the panel. */
function setupPanel(actions: BenchActions): (focus: boolean) => void {
  const show = byId<HTMLButtonElement>("show-panel");
  const setHidden = (hidden: boolean, focus = true): void => {
    document.body.classList.toggle("panel-hidden", hidden);
    show.hidden = !hidden;
    if (focus) {
      (hidden ? show : byId("hide-panel")).focus();
    }
  };
  byId("hide-panel").addEventListener("click", () => {
    setHidden(true);
  });
  show.addEventListener("click", () => {
    setHidden(false);
  });
  const auto = byId<HTMLInputElement>("auto-events");
  auto.addEventListener("change", () => {
    actions.setAutoEvents(auto.checked);
  });
  actions.setAutoEvents(auto.checked);
  return (focus) => {
    setHidden(false, focus);
  };
}

export function mountBench(a11y: SuperAble, actions: BenchActions): Bench {
  const problemSyncs = renderProblems(actions, a11y);
  const showPanel = setupPanel(actions);
  const selectTab = setupTabs();
  const settings = new SettingsScreen(a11y, byId("a11y-settings"));
  setupCopy();

  const showSettings = (): void => {
    showPanel(false);
    selectTab("tab-a11y");
    settings.firstControl()?.focus();
  };
  byId("open-settings").addEventListener("click", showSettings);

  const render = (config: DeepReadonly<A11yConfig>): void => {
    byId("raw-config").textContent = JSON.stringify(config, null, 2);
    for (const sync of problemSyncs) {
      sync(config);
    }
  };
  render(a11y.getConfig());
  a11y.subscribe(render);
  return { showSettings };
}
