import type { A11yConfig, DeepReadonly, MenuPosition, PresetId, SuperAble } from "superable";
import { PROBLEMS } from "./problems";
import type { Problem } from "./problems";

/**
 * Demo panel for developers. It only *reads* SuperAble (getConfig/subscribe) and calls
 * its public API (openMenu, resetConfig): no accessibility logic lives in the demo
 * (AGENTS.md rule 1). Fixes are turned on by the player, in SuperAble's own menu.
 */

export const INTEGRATION_SNIPPET = `import { SuperAble } from "superable";

const a11y = new SuperAble({ renderer, scene, camera });
// Optional: make captions and radar markers fit your game.
a11y.audio.setCueStyle({ categories: { danger: { icon: "⚠" } } });

// Game loop: slow motion and pause chosen by the player.
const dt = a11y.pace.getDelta(clock.getDelta());

// When a sound plays: captions, sound radar and the player's volume.
a11y.audio.emitCue({ label: "Beep", position: speaker.position, category: "danger" });
gain.gain.value = 0.25 * a11y.audio.getGain("sfx");

// Optional: read the player's choices, now and whenever they change.
a11y.subscribe((config) => updateMyUi(config));`;

const PRESET_LABELS: Record<PresetId, string> = {
  oneHand: "One hand",
  lowVision: "Low vision",
  photosensitivity: "Photosensitivity",
  noAudio: "No sound",
};

const POSITION_LABELS: Record<MenuPosition, string> = {
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};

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

/** One problem: what it is, who it hurts, its fix and (when shipped) its live state and code. */
function renderProblem(
  problem: Problem,
  actions: BenchActions
): {
  item: HTMLLIElement;
  sync?: (config: DeepReadonly<A11yConfig>) => void;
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
  fix.append(make("span", "problem-fix-label", "Fix "), problem.fix);
  item.appendChild(fix);

  if (!problem.ready) {
    fix.appendChild(make("span", "tag", `Milestone ${problem.milestone}`));
    return { item };
  }

  const { ready } = problem;
  const state = make("span", "state");
  fix.appendChild(state);
  const howTo = make("p", "problem-howto", ready.howTo);
  const code = make("details", "snippet");
  const pre = make("pre", "code");
  pre.appendChild(make("code", "", ready.code));
  code.append(make("summary", "", "Code in this game"), pre);
  item.append(howTo, code);

  return {
    item,
    sync: (config) => {
      const on = ready.isOn(config);
      item.classList.toggle("is-fixed", on);
      state.textContent = on ? "On" : "Off";
      state.classList.toggle("is-on", on);
      howTo.hidden = on;
    },
  };
}

function renderProblems(actions: BenchActions): Array<(config: DeepReadonly<A11yConfig>) => void> {
  const syncs: Array<(config: DeepReadonly<A11yConfig>) => void> = [];
  for (const problem of PROBLEMS) {
    const { item, sync } = renderProblem(problem, actions);
    byId(problem.ready ? "ready-list" : "planned-list").appendChild(item);
    if (sync) {
      syncs.push(sync);
    }
  }
  return syncs;
}

function readoutGroup(title: string, rows: Array<[string, string, boolean?]>): HTMLElement {
  const group = make("section", "readout-group");
  group.appendChild(make("h3", "readout-title", title));
  const list = make("dl", "readout");
  for (const [label, value, highlighted] of rows) {
    const row = make("div", "readout-row");
    const valueEl = make("dd", highlighted ? "is-on" : "", value);
    row.append(make("dt", "", label), valueEl);
    list.appendChild(row);
  }
  group.appendChild(list);
  return group;
}

function renderSettings(config: DeepReadonly<A11yConfig>): void {
  const onOff = (on: boolean): [string, boolean] => [on ? "On" : "Off", on];
  const presets = (Object.keys(PRESET_LABELS) as PresetId[]).map(
    (id): [string, string, boolean] => [PRESET_LABELS[id], ...onOff(config.presets[id])]
  );
  const level = (value: number, normal: number): [string, boolean] => [
    `${Math.round(value * 100)}%`,
    value !== normal,
  ];
  const { paceAudio } = config;
  const sound: Array<[string, string, boolean]> = [
    ["Captions", ...onOff(paceAudio.captionsEnabled)],
    ["Sound radar", ...onOff(paceAudio.soundRadarEnabled)],
    ["All sound", ...level(paceAudio.masterVolume, 1)],
    ["Effects", ...level(paceAudio.sfxVolume, 1)],
    ["Music", ...level(paceAudio.musicVolume, 1)],
  ];
  const game: Array<[string, string, boolean]> = [
    ["Speed", ...level(paceAudio.gameSpeed, 1)],
    ["Paused", paceAudio.paused ? "Yes" : "No", paceAudio.paused],
  ];
  const display: Array<[string, string, boolean]> = [
    ["Menu size", `${Math.round(config.ui.uiScale * 100)}%`, config.ui.uiScale !== 1],
    ["Readable font", config.ui.readableFont ? "On" : "Off", config.ui.readableFont],
    ["Button position", POSITION_LABELS[config.ui.menuPosition], false],
  ];
  byId("settings-readout").replaceChildren(
    readoutGroup("Presets", presets),
    readoutGroup("Sound", sound),
    readoutGroup("Game", game),
    readoutGroup("Display", display)
  );
  byId("raw-config").textContent = JSON.stringify(config, null, 2);
}

function setupTabs(): void {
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

/** Panel chrome: hide/show, open SuperAble's menu, reset, automatic events. */
function setupPanel(a11y: SuperAble, actions: BenchActions): void {
  const show = byId<HTMLButtonElement>("show-panel");
  const setHidden = (hidden: boolean): void => {
    document.body.classList.toggle("panel-hidden", hidden);
    show.hidden = !hidden;
    (hidden ? show : byId("hide-panel")).focus();
  };
  byId("hide-panel").addEventListener("click", () => {
    setHidden(true);
  });
  show.addEventListener("click", () => {
    setHidden(false);
  });
  byId("open-menu").addEventListener("click", () => {
    a11y.openMenu();
  });
  byId("reset-settings").addEventListener("click", () => {
    a11y.resetConfig();
  });
  const auto = byId<HTMLInputElement>("auto-events");
  auto.addEventListener("change", () => {
    actions.setAutoEvents(auto.checked);
  });
  actions.setAutoEvents(auto.checked);
}

export function mountBench(a11y: SuperAble, actions: BenchActions): void {
  const problemSyncs = renderProblems(actions);
  setupPanel(a11y, actions);
  setupTabs();
  setupCopy();
  const render = (config: DeepReadonly<A11yConfig>): void => {
    renderSettings(config);
    for (const sync of problemSyncs) {
      sync(config);
    }
  };
  render(a11y.getConfig());
  a11y.subscribe(render);
}
