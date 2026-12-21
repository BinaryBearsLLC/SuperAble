import type { A11yConfig, DeepReadonly, MenuPosition, PresetId, SuperAble } from "superable";
import { PROBLEMS } from "./problems";

/**
 * Test bench shown on the pause screen. It only *reads* SuperAble (getConfig/subscribe):
 * no accessibility logic lives in the demo (AGENTS.md rule 1).
 */

export const INTEGRATION_SNIPPET = `import { SuperAble } from "superable";

const a11y = new SuperAble({ renderer, scene, camera });

// Game loop: slow motion and pause chosen by the player.
const dt = a11y.pace.getDelta(clock.getDelta());

// When a sound plays: captions, sound radar and the player's volume.
a11y.audio.emitCue({ label: "Beep", position: source.position, category: "danger" });
gainNode.gain.value = a11y.audio.getGain("sfx");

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

function renderProblems(actions: BenchActions): void {
  const list = byId<HTMLUListElement>("problem-list");
  for (const problem of PROBLEMS) {
    const item = make("li", "problem");
    const body = make("div", "problem-body");
    body.append(
      make("h3", "problem-title", problem.title),
      make("p", "problem-impact", problem.impact)
    );
    const fix = make("p", "problem-fix");
    fix.append(
      make("span", "problem-fix-label", "Fix: "),
      problem.fix,
      problem.ready
        ? make("span", "tag tag-ready", "Ready to try")
        : make("span", "tag", `Milestone ${problem.milestone}`)
    );
    body.appendChild(fix);
    item.appendChild(body);

    if (problem.trigger) {
      const label = problem.trigger === "flash" ? "Flash now" : "Beep now";
      const run = make("button", "btn-secondary btn-small", label);
      run.type = "button";
      run.addEventListener("click", () => {
        if (problem.trigger === "flash") {
          actions.flash();
        } else {
          actions.beep();
        }
      });
      item.appendChild(run);
    }
    list.appendChild(item);
  }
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

export function mountBench(a11y: SuperAble, actions: BenchActions): void {
  renderProblems(actions);
  setupTabs();
  setupCopy();
  renderSettings(a11y.getConfig());
  a11y.subscribe(renderSettings);
}
