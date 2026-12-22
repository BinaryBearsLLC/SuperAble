import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import packageJson from "../../package.json";
import { SuperAble, type A11yConfig, type SuperAbleOptions } from "../../src/index.js";

/**
 * The guides that ship with the package (for developers and their AI agents) must only show
 * code that works: every example is type-checked against the real API, and names, ranges and
 * links are compared with it.
 */
const SDK = join(import.meta.dirname, "../..");
const SKILL_FOLDER = join(SDK, "skills/superable");
const GUIDES = [
  "skills/superable/SKILL.md",
  "skills/superable/retrofit.md",
  "skills/superable/react-three-fiber.md",
  "llms.txt",
];

const read = (path: string): string => readFileSync(join(SDK, path), "utf8");

/** What the examples expect the game to have: its own objects and its own drawing functions. */
const GAME = `
import type * as Three from "three";
import type { SuperAble, AudioCueCategory, CueDirectionWord } from "superable";
declare global {
  const THREE: typeof Three;
  const renderer: Three.WebGLRenderer;
  const scene: Three.Scene;
  const camera: Three.PerspectiveCamera;
  const canvas: HTMLCanvasElement;
  const a11y: SuperAble;
  const rawDelta: number;
  const dt: number;
  const music: Three.Audio;
  const steps: Three.Audio;
  const growl: Three.Audio;
  const enemy: Three.Object3D;
  const npc: Three.Object3D;
  const player: Three.Object3D;
  const line: { text: string; name: string };
  const flash: Three.Mesh;
  const composer: { render(): void };
  const actionBar: HTMLElement;
  const pauseMenu: HTMLElement;
  const isPaused: boolean;
  let hits: number;
  const SPEED: number;
  const TURN_SPEED: number;
  function shakeCamera(): void;
  function aim(): void;
  function jump(): void;
  function showMessage(text: string): void;
  function refreshControls(): void;
  function drawCaption(speaker: string | undefined, label: string, where?: CueDirectionWord): void;
  function drawMarker(angle: number, label: string, category: AudioCueCategory): void;
  function drawFrameAround(target: Element, progress: number): void;
  function drawActionButton(
    id: string,
    label: string,
    look: { lit: boolean; on: boolean; onClick: () => void }
  ): void;
  function addSwitch(
    label: string,
    hint: string,
    control: { checked: () => boolean; disabled: boolean; onChange: (on: boolean) => void }
  ): void;
  function addSlider(
    label: string,
    control: { min: number; max: number; step: number; value: () => number; onChange: (value: number) => void }
  ): void;
  function addControlsRow(label: string, keys: string, remap: () => Promise<void>): void;
}
`;

/** The TypeScript examples of a guide, each padded so that error lines match the guide's. */
function examples(path: string): Map<string, string> {
  const files = new Map<string, string>();
  const text = read(path);
  for (const match of text.matchAll(/^```ts\n([\s\S]*?)^```$/gm)) {
    const lineBefore = text.slice(0, match.index).split("\n").length;
    const name = `${path.replace(/\W+/g, "-")}-line-${lineBefore}.ts`;
    files.set(join(SKILL_FOLDER, name), `${"\n".repeat(lineBefore)}${match[1]}\nexport {};\n`);
  }
  return files;
}

function typeErrors(files: Map<string, string>, more: string[]): string[] {
  const { config } = ts.readConfigFile(join(SDK, "tsconfig.json"), (path) =>
    ts.sys.readFile(path)
  ) as { config: unknown };
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, SDK);
  const host = ts.createCompilerHost(options);
  const real = {
    fileExists: host.fileExists.bind(host),
    readFile: host.readFile.bind(host),
  };
  host.fileExists = (path) => files.has(path) || real.fileExists(path);
  host.readFile = (path) => files.get(path) ?? real.readFile(path);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (path, target, ...rest) => {
    const text = files.get(path);
    return text === undefined
      ? getSourceFile(path, target, ...rest)
      : ts.createSourceFile(path, text, target);
  };
  const program = ts.createProgram(
    [...files.keys(), ...more],
    { ...options, noEmit: true, paths: { superable: [join(SDK, "src/index.ts")] } },
    host
  );
  return ts.getPreEmitDiagnostics(program).map(({ file, start, messageText }) => {
    const line = file ? file.getLineAndCharacterOfPosition(start ?? 0).line + 1 : 0;
    return `${file?.fileName ?? ""}:${line} ${ts.flattenDiagnosticMessageText(messageText, " ")}`;
  });
}

let sdk: SuperAble | undefined;

function createSdk(): SuperAble {
  sdk = new SuperAble({
    renderer: { domElement: document.createElement("canvas") },
    scene: {},
    camera: {},
  } as unknown as SuperAbleOptions);
  return sdk;
}

afterEach(() => {
  sdk?.dispose();
  sdk = undefined;
  localStorage.clear();
});

describe("the guides that ship with the package", () => {
  it("only show code that compiles against the real API", { timeout: 60_000 }, () => {
    const files = new Map<string, string>([[join(SKILL_FOLDER, "game.d.ts"), GAME]]);
    for (const guide of GUIDES) {
      for (const [name, code] of examples(guide)) {
        files.set(name, code);
      }
    }
    // The guides really were searched.
    expect(files.size).toBeGreaterThan(12);

    expect(typeErrors(files, [join(SKILL_FOLDER, "a11yBridge.ts")])).toEqual([]);

    // The check itself can fail.
    const wrong = new Map([[join(SKILL_FOLDER, "wrong.ts"), "a11y.showMenu();\nexport {};"]]);
    wrong.set(join(SKILL_FOLDER, "game.d.ts"), GAME);
    expect(typeErrors(wrong, []).join()).toContain("showMenu");
  });

  it("only name functions that exist", () => {
    const a11y = createSdk();
    const known = new Set<string>(["SuperAble"]);
    for (const part of [a11y, a11y.pace, a11y.audio, a11y.input, a11y.visual]) {
      for (const owner of [part, Object.getPrototypeOf(part) as object]) {
        for (const name of Object.getOwnPropertyNames(owner)) {
          known.add(name);
        }
      }
    }
    for (const match of read("skills/superable/a11yBridge.ts").matchAll(/export function (\w+)/g)) {
      known.add(match[1] ?? "");
    }
    // Functions of the browser, Three.js and React Three Fiber.
    for (const name of [
      "render",
      "update",
      "setTimeout",
      "setEffects",
      "getWorldPosition",
      "useFrame",
      "step",
      "resume",
      "invalidate",
      "setViewport",
    ]) {
      known.add(name);
    }

    const unknown = GUIDES.flatMap((guide) =>
      [
        ...read(guide)
          .replace(/^```[\s\S]*?^```$/gm, "")
          .matchAll(/`[^`\n]+`/g),
      ]
        .flatMap(([code]) => [...code.matchAll(/(\w+)\(/g)])
        .map((match) => match[1] ?? "")
        .filter((name) => !known.has(name))
        .map((name) => `${guide}: ${name}()`)
    );
    expect(unknown).toEqual([]);
  });

  it("list every setting with the range the SDK really allows", () => {
    const a11y = createSdk();
    const rows = [...read(GUIDES[0]!).matchAll(/^\| `(\w+)\.(\w+)`\s*\|\s*([^|]+?)\s*\|/gm)];
    const listed = rows.map(([, section, key]) => `${section}.${key}`);

    const config = a11y.getConfig();
    const settings = (["ui", "paceAudio", "visual", "input"] as const)
      .flatMap((section) => Object.keys(config[section]).map((key) => `${section}.${key}`))
      // Pause is `togglePause()`; the maps per action are explained with the controls list.
      .filter((name) => !/\.(paused|keyBindings|holdToToggle|antiMashing)$/.test(name));
    expect([...listed].sort()).toEqual([...settings].sort());

    const set = (section: string, key: string, value: unknown): unknown => {
      a11y.updateConfig({ [section]: { [key]: value } });
      const values = a11y.getConfig()[section as keyof A11yConfig] as Record<string, unknown>;
      return values[key];
    };
    for (const [, section = "", key = "", values = ""] of rows) {
      const range = /^([\d.]+) to ([\d.]+)$/.exec(values);
      if (range) {
        expect(set(section, key, -1e6), `${key} minimum`).toBe(Number(range[1]));
        expect(set(section, key, 1e6), `${key} maximum`).toBe(Number(range[2]));
      } else if (values === "list of key codes") {
        expect(set(section, key, ["KeyK", "GamepadButton3"])).toEqual(["KeyK", "GamepadButton3"]);
      } else if (values === "on / off") {
        expect(set(section, key, true)).toBe(true);
        expect(set(section, key, false)).toBe(false);
      } else {
        const choices = [...values.matchAll(/`(\w+)`/g)].map((match) => match[1]);
        expect(choices.length, `${key}: ${values}`).toBeGreaterThan(1);
        for (const choice of choices) {
          expect(set(section, key, choice)).toBe(choice);
        }
      }
    }
  });

  it("list every preset", () => {
    const listed = [...read(GUIDES[0]!).matchAll(/^\| `(\w+)`\s*\|/gm)].map((match) => match[1]);
    const presets = createSdk()
      .getPresets()
      .map((preset) => preset.id);
    expect(listed.sort()).toEqual([...presets].sort());
  });

  it("link to files that are in the package", () => {
    const missing = GUIDES.flatMap((guide) =>
      [...read(guide).matchAll(/\]\((\.[^)#]+)\)/g)]
        .map((match) => join(dirname(guide), match[1] ?? ""))
        // Built files are not there while the unit tests run.
        .filter((path) => !path.startsWith("dist/") && !existsSync(join(SDK, path)))
        .map((path) => `${guide}: ${path}`)
    );
    expect(missing).toEqual([]);

    const shipped = packageJson.files;
    expect(shipped).toContain("dist");
    expect(shipped).toContain("skills");
    expect(shipped).toContain("llms.txt");
    expect(readdirSync(SKILL_FOLDER).sort()).toEqual([
      "SKILL.md",
      "a11yBridge.ts",
      "react-three-fiber.md",
      "retrofit.md",
    ]);
  });

  it("the skill's header is one an agent can read", () => {
    const header = /^---\nname: ([a-z0-9-]+)\ndescription: (.+)\n---\n/.exec(read(GUIDES[0]!));
    expect(header?.[1]).toBe("superable");
    // Limits of the skill format: 1024 characters, and no ": " that would break the YAML.
    expect(header?.[2]?.length).toBeLessThanOrEqual(1024);
    expect(header?.[2]).not.toContain(": ");
  });
});

describe("the bridge file for existing games", () => {
  it("works from the moment it is loaded, before the game can draw", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const bridge = await import("../../skills/superable/a11yBridge.js");
    sdk = bridge.a11y;

    expect(bridge.a11y.pace.getDelta(0.016)).toBe(0.016);
    const apply = vi.fn();
    const stop = bridge.onSettingsChange(apply);
    bridge.a11y.updateConfig({ paceAudio: { gameSpeed: 0.5 } });
    stop();
    bridge.a11y.updateConfig({ paceAudio: { gameSpeed: 1 } });
    expect(apply).toHaveBeenCalledTimes(2);

    const menu = document.body.appendChild(document.createElement("div"));
    bridge.a11y.input.defineActions({
      jump: { label: "Jump", defaultKeys: ["Space"], context: "game" },
    });
    bridge.a11y.updateConfig({ input: { oneSwitchEnabled: true } });
    bridge.showScreen("menu", menu);
    expect(bridge.a11y.input.getOnScreenActions()?.actions).toHaveLength(0);
    bridge.showScreen("game");
    expect(bridge.a11y.input.getOnScreenActions()?.actions).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });
});
