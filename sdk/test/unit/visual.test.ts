import { Group, Mesh, Scene } from "three";
import type { Camera, WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SuperAble } from "../../src/index.js";

/**
 * The visual module without a graphics card: what turns the pass on, tags, outline style,
 * reduced motion, and that `render()` is the game's own draw call while nothing is on.
 * The picture itself is tested on a real WebGL canvas in `test/browser/visual.spec.ts`.
 */

const instances: SuperAble[] = [];

/** A renderer that can only draw: anything else the SDK asked of it would throw. */
function createRenderer(): { render: ReturnType<typeof vi.fn>; xr: { isPresenting: boolean } } {
  return { render: vi.fn(), xr: { isPresenting: false } };
}

function createSdk(renderer: object = createRenderer()): SuperAble {
  const sdk = new SuperAble({
    renderer: renderer as WebGLRenderer,
    scene: new Scene(),
    camera: {} as Camera,
  });
  instances.push(sdk);
  return sdk;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  for (const sdk of instances.splice(0)) {
    sdk.dispose();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the pass for the game's EffectComposer", () => {
  it("is one pass, always the same, shaped like a Three.js pass", () => {
    const sdk = createSdk();
    const passes = sdk.visual.getPasses();

    expect(passes).toHaveLength(1);
    expect(sdk.visual.getPasses()).toBe(passes);
    expect(Object.isFrozen(passes)).toBe(true);
    expect(passes[0]).toMatchObject({
      isPass: true,
      needsSwap: true,
      clear: false,
      renderToScreen: false,
    });
    expect(typeof passes[0]?.render).toBe("function");
    expect(typeof passes[0]?.setSize).toBe("function");
    expect(typeof passes[0]?.dispose).toBe("function");
  });

  it("is off until a visual setting is on, so it costs nothing by default", () => {
    const sdk = createSdk();
    const pass = sdk.visual.getPasses()[0];

    expect(pass?.enabled).toBe(false);

    for (const setting of [
      { colorblindMode: "deuteranopia" },
      { brightness: 0.8 },
      { contrast: 1.3 },
      { antiFlashEnabled: true },
    ] as const) {
      sdk.updateConfig({ visual: setting });
      expect(pass?.enabled, JSON.stringify(setting)).toBe(true);
      sdk.resetConfig();
      expect(pass?.enabled).toBe(false);
    }
  });

  it("is not turned on by settings that change no pixel", () => {
    const sdk = createSdk();

    sdk.updateConfig({
      visual: { reduceMotion: true },
      ui: { uiScale: 1.5, readableFont: true },
      paceAudio: { captionsEnabled: true },
    });

    expect(sdk.visual.getPasses()[0]?.enabled).toBe(false);
  });

  it("turns on for outlines only when something is tagged", () => {
    const sdk = createSdk();
    const pass = sdk.visual.getPasses()[0];
    const enemy = new Mesh();

    sdk.updateConfig({ visual: { highContrastOutline: true } });
    expect(pass?.enabled).toBe(false);

    sdk.visual.tag(enemy, "enemy");
    expect(pass?.enabled).toBe(true);

    sdk.visual.untag(enemy);
    expect(pass?.enabled).toBe(false);
  });

  it("is turned on by the presets that need it", () => {
    const sdk = createSdk();
    const pass = sdk.visual.getPasses()[0];

    sdk.togglePreset("photosensitivity");
    expect(pass?.enabled).toBe(true);
    sdk.togglePreset("photosensitivity");
    expect(pass?.enabled).toBe(false);

    sdk.togglePreset("lowVision");
    expect(pass?.enabled).toBe(true);
  });

  it("is off for good after dispose()", () => {
    const sdk = createSdk();
    const pass = sdk.visual.getPasses()[0];
    sdk.updateConfig({ visual: { brightness: 0.8 } });

    sdk.dispose();
    expect(pass?.enabled).toBe(false);

    // Code of the old level that still holds this instance.
    sdk.visual.tag(new Mesh(), "enemy");
    sdk.visual.setOutlineStyle({ width: 6 });
    sdk.updateConfig({ visual: { highContrastOutline: true } });
    expect(pass?.enabled).toBe(false);
  });
});

describe("tags", () => {
  it("one object has one tag: tagged twice, it is still gone after one untag()", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sdk = createSdk();
    const pass = sdk.visual.getPasses()[0];
    const door = new Group();
    sdk.updateConfig({ visual: { highContrastOutline: true } });

    sdk.visual.tag(door, "interactive");
    sdk.visual.tag(door, "goal");
    expect(pass?.enabled).toBe(true);

    sdk.visual.untag(door);
    expect(pass?.enabled).toBe(false);
    sdk.visual.untag(door);
    expect(warn).not.toHaveBeenCalled();
  });

  it("refuses unknown roles and things that are no Three.js objects, with a clear message", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sdk = createSdk();
    sdk.updateConfig({ visual: { highContrastOutline: true } });

    sdk.visual.tag(new Mesh(), "boss" as "enemy");
    sdk.visual.tag({} as Mesh, "enemy");
    sdk.visual.tag(null as unknown as Mesh, "enemy");

    expect(warn).toHaveBeenCalledTimes(3);
    expect(String(warn.mock.calls[0]?.[0])).toContain("enemy, interactive, goal, player");
    expect(sdk.visual.getPasses()[0]?.enabled).toBe(false);
  });
});

describe("outline style", () => {
  it("starts with three colours that differ for colour-blind players", () => {
    const style = createSdk().visual.getOutlineStyle();

    expect(style).toEqual({
      colors: { enemy: "#d55e00", interactive: "#f0e442", goal: "#56b4e9", player: "#ffffff" },
      width: 3,
    });
    expect(Object.isFrozen(style)).toBe(true);
    expect(Object.isFrozen(style.colors)).toBe(true);
  });

  it("lets the game change colours and width, and keeps what is left out", () => {
    const sdk = createSdk();
    const before = sdk.visual.getOutlineStyle();

    sdk.visual.setOutlineStyle({ colors: { enemy: 0xff00ff, goal: "#FFF" } });
    sdk.visual.setOutlineStyle({ width: 5 });

    expect(sdk.visual.getOutlineStyle()).toEqual({
      colors: { enemy: "#ff00ff", interactive: "#f0e442", goal: "#ffffff", player: "#ffffff" },
      width: 5,
    });
    expect(sdk.visual.getOutlineStyle()).not.toBe(before);
    expect(sdk.visual.getOutlineStyle()).toBe(sdk.visual.getOutlineStyle());
  });

  it("keeps the width where a line can be seen and does not hide the game", () => {
    const sdk = createSdk();

    sdk.visual.setOutlineStyle({ width: 0.5 });
    expect(sdk.visual.getOutlineStyle().width).toBe(2);

    sdk.visual.setOutlineStyle({ width: 40 });
    expect(sdk.visual.getOutlineStyle().width).toBe(8);

    sdk.visual.setOutlineStyle({ width: Number.NaN });
    expect(sdk.visual.getOutlineStyle().width).toBe(8);
  });

  it("ignores a colour it cannot read, with a clear message", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sdk = createSdk();

    sdk.visual.setOutlineStyle({ colors: { enemy: "tomato", goal: "#00ff00" } });

    expect(sdk.visual.getOutlineStyle().colors).toEqual({
      enemy: "#d55e00",
      interactive: "#f0e442",
      goal: "#00ff00",
      player: "#ffffff",
    });
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toContain('"enemy"');
  });

  it("does nothing when nothing changes, so a subscriber may set the style", () => {
    const sdk = createSdk();
    const style = sdk.visual.getOutlineStyle();
    let calls = 0;
    sdk.subscribe(({ presets }) => {
      calls += 1;
      sdk.visual.setOutlineStyle({ width: presets.lowVision ? 6 : 3 });
    });

    sdk.visual.setOutlineStyle({});
    sdk.visual.setOutlineStyle({ width: 3, colors: { enemy: "#D55E00" } });
    expect(sdk.visual.getOutlineStyle()).toBe(style);

    calls = 0;
    sdk.togglePreset("lowVision");
    expect(sdk.visual.getOutlineStyle().width).toBe(6);
    // Once for the preset, once for the new width.
    expect(calls).toBeLessThanOrEqual(2);
  });

  it("refuses something that is no style, with a clear message", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sdk = createSdk();

    sdk.visual.setOutlineStyle(null as unknown as object);
    sdk.visual.setOutlineStyle(undefined as unknown as object);

    expect(warn).toHaveBeenCalledTimes(2);
    expect(sdk.visual.getOutlineStyle().width).toBe(3);
  });

  it("tells subscribers, so a legend on the settings screen follows", () => {
    const sdk = createSdk();
    const listener = vi.fn();
    sdk.subscribe(listener);
    listener.mockClear();

    sdk.visual.setOutlineStyle({ width: 4 });

    expect(listener).toHaveBeenCalledOnce();
  });
});

describe("reduced motion", () => {
  /** The system's "reduce motion" setting, which the test can change while the game runs. */
  function stubSystemSetting(matches: boolean): { set(matches: boolean): void } {
    const query = Object.assign(new EventTarget(), { matches });
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => query)
    );
    return {
      set: (next) => {
        query.matches = next;
        query.dispatchEvent(new Event("change"));
      },
    };
  }

  it("follows the system until the player chooses, and tells the game when it changes", () => {
    const system = stubSystemSetting(false);
    const sdk = createSdk();
    const listener = vi.fn();
    sdk.subscribe(listener);
    expect(sdk.visual.shouldReduceMotion()).toBe(false);

    system.set(true);

    expect(sdk.visual.shouldReduceMotion()).toBe(true);
    expect(sdk.getConfig().visual.reduceMotion).toBe(true);
    expect(listener).toHaveBeenCalledOnce();

    system.set(false);
    expect(sdk.visual.shouldReduceMotion()).toBe(false);
  });

  it("keeps the player's own choice, whatever the system says", () => {
    const system = stubSystemSetting(true);
    const sdk = createSdk();

    sdk.updateConfig({ visual: { reduceMotion: false } });
    expect(sdk.visual.shouldReduceMotion()).toBe(false);

    system.set(false);
    system.set(true);
    expect(sdk.visual.shouldReduceMotion()).toBe(false);
    // Also after a reload.
    sdk.dispose();
    expect(createSdk().visual.shouldReduceMotion()).toBe(false);
  });

  it("does not take the system's setting for the player's choice when it saves", () => {
    const system = stubSystemSetting(true);
    const sdk = createSdk();
    sdk.updateConfig({ ui: { uiScale: 1.5 } });
    sdk.dispose();

    system.set(false);

    expect(createSdk().visual.shouldReduceMotion()).toBe(false);
  });

  it("goes back to the system's setting when the settings are reset", () => {
    stubSystemSetting(true);
    const sdk = createSdk();
    sdk.updateConfig({ visual: { reduceMotion: false } });

    sdk.resetConfig();

    expect(sdk.visual.shouldReduceMotion()).toBe(true);
  });

  it("is turned on by the photosensitivity preset, and back off with it", () => {
    const system = stubSystemSetting(false);
    const sdk = createSdk();

    sdk.togglePreset("photosensitivity");
    expect(sdk.visual.shouldReduceMotion()).toBe(true);
    system.set(true);
    system.set(false);
    expect(sdk.visual.shouldReduceMotion()).toBe(true);

    sdk.togglePreset("photosensitivity");
    expect(sdk.visual.shouldReduceMotion()).toBe(false);
  });
});

describe("a renderer that comes later", () => {
  it("render() says so once, and draws from attach() on", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sdk = new SuperAble();
    instances.push(sdk);
    const enemy = new Mesh();
    sdk.visual.tag(enemy, "enemy");
    expect(sdk.renderer).toBeNull();

    sdk.render();
    sdk.render();
    sdk.visual.applyToCanvas();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain("attach()");

    const renderer = createRenderer();
    const scene = new Scene();
    const camera = {} as Camera;
    sdk.attach({ renderer: renderer as unknown as WebGLRenderer, scene, camera });
    sdk.render();

    expect(renderer.render).toHaveBeenCalledWith(scene, camera);
    // What was tagged before still counts.
    sdk.updateConfig({ visual: { highContrastOutline: true } });
    expect(sdk.visual.getPasses()[0]?.enabled).toBe(true);
  });

  it("attach() keeps what it is not given", () => {
    const sdk = createSdk();
    const { renderer, scene } = sdk;
    const camera = {} as Camera;

    sdk.attach({ camera });

    expect(sdk).toMatchObject({ renderer, scene });
    expect(sdk.camera).toBe(camera);
  });
});

describe("render()", () => {
  it("is the game's own draw call while every visual setting is off", () => {
    const renderer = createRenderer();
    const scene = new Scene();
    const camera = {} as Camera;
    const sdk = new SuperAble({ renderer: renderer as unknown as WebGLRenderer, scene, camera });
    instances.push(sdk);

    sdk.render();
    sdk.render();

    // The fake renderer has nothing but render(): any other call would have thrown.
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(renderer.render).toHaveBeenCalledWith(scene, camera);
  });

  it("follows the game to another scene and camera", () => {
    const renderer = createRenderer();
    const sdk = createSdk(renderer);
    const scene = new Scene();
    const camera = {} as Camera;

    sdk.scene = scene;
    sdk.camera = camera;
    sdk.render();

    expect(renderer.render).toHaveBeenCalledWith(scene, camera);
  });

  it("applyToCanvas() touches nothing while every visual setting is off", () => {
    const renderer = createRenderer();
    const sdk = createSdk(renderer);

    sdk.visual.applyToCanvas();

    expect(renderer.render).not.toHaveBeenCalled();
  });

  it("leaves a VR/AR session alone: the headset gets the game's own picture", () => {
    const renderer = createRenderer();
    renderer.xr.isPresenting = true;
    const sdk = createSdk(renderer);
    sdk.updateConfig({ visual: { colorblindMode: "protanopia" } });

    sdk.render();

    expect(renderer.render).toHaveBeenCalledOnce();
  });

  it("says once what to do when the game draws into its own render target", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const renderer = { ...createRenderer(), getRenderTarget: () => ({}) };
    const sdk = createSdk(renderer);
    sdk.updateConfig({ visual: { brightness: 0.8 } });

    sdk.render();
    sdk.render();

    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toContain("getPasses()");
  });
});
