import type { Camera, Scene, WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SuperAble } from "../../src/index.js";
import type { ActionDefinition } from "../../src/index.js";

let sdk: SuperAble | undefined;

const ACTIONS: Record<string, ActionDefinition> = {
  forward: {
    label: "Move forward",
    defaultKeys: ["KeyW", "ArrowUp"],
    axis: { name: "move", value: 1 },
  },
  back: { label: "Move back", defaultKeys: ["KeyS"], axis: { name: "move", value: -1 } },
  sprint: { label: "Sprint", defaultKeys: ["ShiftLeft"], supportsToggle: true },
  jump: { label: "Jump", defaultKeys: ["Space"] },
  push: { label: "Push", defaultKeys: ["KeyE"], supportsAntiMash: true, mashRate: 10 },
};

function createSdk(actions: Record<string, ActionDefinition> | null = ACTIONS): SuperAble {
  sdk = new SuperAble({
    renderer: {} as WebGLRenderer,
    scene: {} as Scene,
    camera: {} as Camera,
  });
  if (actions) {
    sdk.input.defineActions(actions);
  }
  return sdk;
}

function key(
  type: "keydown" | "keyup",
  code: string,
  target: EventTarget = document.body,
  init: KeyboardEventInit = {}
): KeyboardEvent {
  const event = new KeyboardEvent(type, {
    code,
    bubbles: true,
    cancelable: true,
    composed: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

const press = (code: string, target?: EventTarget): KeyboardEvent => key("keydown", code, target);
const release = (code: string, target?: EventTarget): KeyboardEvent => key("keyup", code, target);

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
  vi.useFakeTimers({ toFake: ["performance", "requestAnimationFrame", "cancelAnimationFrame"] });
});

afterEach(() => {
  sdk?.dispose();
  sdk = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("keyboard listening", () => {
  it("starts only when the game defines actions, and stops on dispose", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const a11y = createSdk(null);
    expect(add).not.toHaveBeenCalled();

    a11y.input.defineActions(ACTIONS);
    expect(add.mock.calls.map(([type]) => type).sort()).toEqual(["blur", "keydown", "keyup"]);

    a11y.dispose();
    expect(remove.mock.calls.map(([type]) => type).sort()).toEqual(["blur", "keydown", "keyup"]);
    press("KeyW");
    expect(a11y.input.isActive("forward")).toBe(false);
  });

  it("skips actions without a label or keys, with a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const a11y = createSdk({
      ok: { label: "Fine", defaultKeys: ["KeyQ"] },
      broken: { label: "", defaultKeys: ["KeyZ"] },
    });

    expect(a11y.input.getActions().map((action) => action.id)).toEqual(["ok"]);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("warns once about an action that was never defined", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const a11y = createSdk();

    expect(a11y.input.isActive("fly")).toBe(false);
    expect(a11y.input.isTriggered("fly")).toBe(false);

    expect(warn).toHaveBeenCalledOnce();
  });
});

describe("actions", () => {
  it("are active while any of their keys is held", () => {
    const { input } = createSdk();

    press("KeyW");
    press("ArrowUp");
    expect(input.isActive("forward")).toBe(true);
    release("KeyW");
    expect(input.isActive("forward")).toBe(true);
    release("ArrowUp");
    expect(input.isActive("forward")).toBe(false);
  });

  it("let go of every key when the window loses focus", () => {
    const { input } = createSdk();
    press("KeyW");

    window.dispatchEvent(new Event("blur"));

    expect(input.isActive("forward")).toBe(false);
  });

  it("let go of the keys that macOS says nothing about while Cmd is down", () => {
    const { input } = createSdk();
    press("KeyW");
    press("MetaLeft");
    // The player lets go of W now: macOS sends no keyup for it.
    release("MetaLeft");

    expect(input.getAxis("move")).toBe(0);
  });

  it("trigger once per press, not on key repeat", () => {
    const { input } = createSdk();

    press("Space");
    key("keydown", "Space", document.body, { repeat: true });

    expect(input.isTriggered("jump")).toBe(true);
    expect(input.isTriggered("jump")).toBe(false);
    release("Space");
    press("Space");
    expect(input.isTriggered("jump")).toBe(true);
  });

  it("drop a press nobody read in time, so it never fires late", () => {
    const { input } = createSdk();
    press("Space");

    vi.advanceTimersByTime(600);

    expect(input.isTriggered("jump")).toBe(false);
  });

  it("keep a press through a slow frame of the game", () => {
    const { input } = createSdk();
    press("Space");

    // One frame that takes 1.5 seconds: no other frame can run meanwhile.
    vi.spyOn(performance, "now").mockReturnValue(performance.now() + 1500);

    expect(input.isTriggered("jump")).toBe(true);
    expect(input.isTriggered("jump")).toBe(false);
  });

  it("run nothing per frame unless a press waits to be read", () => {
    const { input } = createSdk();
    press("Space");
    input.isTriggered("jump");
    vi.advanceTimersByTime(100);
    const frames = vi.spyOn(globalThis, "requestAnimationFrame");

    vi.advanceTimersByTime(1000);

    expect(frames).not.toHaveBeenCalled();
  });

  it("combine into an axis", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { input } = createSdk();

    expect(input.getAxis("move")).toBe(0);
    press("KeyW");
    expect(input.getAxis("move")).toBe(1);
    press("KeyS");
    expect(input.getAxis("move")).toBe(0);
    release("KeyW");
    expect(input.getAxis("move")).toBe(-1);
    expect(input.getAxis("strafe")).toBe(0);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("ignore keys while the game says it takes no input, keeping toggles", () => {
    const a11y = createSdk();
    a11y.updateConfig({ input: { holdToToggle: { sprint: true } } });
    press("ShiftLeft");
    release("ShiftLeft");
    press("KeyW");

    a11y.input.setEnabled(false);
    press("Space");

    expect(a11y.input.isActive("forward")).toBe(false);
    expect(a11y.input.isTriggered("jump")).toBe(false);
    // Nothing is on behind a menu; the sprint toggle comes back with the game.
    expect(a11y.input.isActive("sprint")).toBe(false);

    a11y.input.setEnabled(true);
    press("KeyS");
    expect(a11y.input.isActive("back")).toBe(true);
    expect(a11y.input.isActive("sprint")).toBe(true);
  });
});

describe("keys that belong to the page", () => {
  it("typing in a text field never drives the game", () => {
    const { input } = createSdk();
    const field = document.createElement("input");
    document.body.appendChild(field);

    press("KeyW", field);
    press("Space", field);

    expect(input.isActive("forward")).toBe(false);
    expect(input.isTriggered("jump")).toBe(false);
  });

  it("Space on a button presses the button, not the game; other keys still play", () => {
    const { input } = createSdk();
    const button = document.createElement("button");
    document.body.appendChild(button);

    press("Space", button);
    press("KeyW", button);

    expect(input.isTriggered("jump")).toBe(false);
    expect(input.isActive("forward")).toBe(true);
  });

  it.each([
    ['<input type="range">', ["KeyJ", "Escape"]],
    ['<input type="radio">', ["KeyJ", "Escape"]],
    ['<input type="checkbox">', ["KeyJ", "Escape", "ArrowUp"]],
    ["<select></select>", ["Escape"]],
    ['<div role="slider" tabindex="0"></div>', ["KeyJ", "Escape"]],
    ["<textarea></textarea>", []],
    ['<input type="number">', []],
  ])("%s keeps only the keys it uses", (html, free) => {
    const keys = ["KeyJ", "Escape", "ArrowUp", "Space", "Enter"];
    const { input } = createSdk(
      Object.fromEntries(keys.map((code) => [code, { label: code, defaultKeys: [code] }]))
    );
    document.body.innerHTML = html;
    const control = document.body.firstElementChild!;

    keys.forEach((code) => press(code, control));

    expect(keys.filter((code) => input.isActive(code))).toEqual(free);
  });
});

describe("remapping", () => {
  it("moves an action to new keys and saves the choice", () => {
    const a11y = createSdk();

    expect(a11y.input.rebind("jump", ["KeyJ"])).toEqual([]);
    press("Space");
    expect(a11y.input.isActive("jump")).toBe(false);
    press("KeyJ");
    expect(a11y.input.isActive("jump")).toBe(true);
    expect(a11y.getConfig().input.keyBindings).toEqual({ jump: ["KeyJ"] });

    a11y.dispose();
    const reloaded = createSdk();
    expect(reloaded.input.getActions().find((action) => action.id === "jump")?.keys).toEqual([
      "KeyJ",
    ]);
  });

  it("takes a key away from the action that had it, and says which", () => {
    const { input } = createSdk();

    expect(input.rebind("jump", ["KeyW"])).toEqual(["forward"]);

    const keys = Object.fromEntries(input.getActions().map((action) => [action.id, action.keys]));
    expect(keys.jump).toEqual(["KeyW"]);
    expect(keys.forward).toEqual(["ArrowUp"]);
    press("KeyW");
    expect(input.isActive("forward")).toBe(false);
    expect(input.isActive("jump")).toBe(true);
  });

  it("releases a held key that no longer drives the action", () => {
    const { input } = createSdk();
    press("KeyW");

    input.rebind("forward", ["KeyI"]);

    expect(input.isActive("forward")).toBe(false);
  });

  it("puts the default keys back, for one action or for all", () => {
    const { input } = createSdk();
    input.rebind("jump", ["KeyJ"]);
    input.rebind("sprint", ["KeyK"]);

    input.resetBindings("jump");
    const afterOne = Object.fromEntries(input.getActions().map((a) => [a.id, a.keys]));
    expect(afterOne.jump).toEqual(["Space"]);
    expect(afterOne.sprint).toEqual(["KeyK"]);

    input.resetBindings();
    expect(input.getActions().find((a) => a.id === "sprint")?.keys).toEqual(["ShiftLeft"]);
  });

  it("a key that goes back to its action leaves the one the player had given it to", () => {
    const { input } = createSdk({
      ...ACTIONS,
      glide: { label: "Glide", defaultKeys: ["Space"] },
    });
    input.rebind("jump", ["KeyE"]);

    expect(input.resetBindings("push")).toEqual(["jump"]);
    press("KeyE");
    expect([input.isActive("push"), input.isActive("jump")]).toEqual([true, false]);

    // Jump and glide share a key because the game wants it.
    expect(input.resetBindings("jump")).toEqual([]);
    press("Space");
    expect([input.isActive("jump"), input.isActive("glide")]).toEqual([true, true]);
  });

  it("captures the next key for a 'press a key' prompt, away from the game and the page", async () => {
    const { input } = createSdk();
    const seen = vi.fn();
    document.body.addEventListener("keydown", seen);
    document.body.addEventListener("keyup", seen);

    const captured = input.captureKey();
    const down = press("Space");
    const up = release("Space");

    await expect(captured).resolves.toBe("Space");
    expect(down.defaultPrevented).toBe(true);
    expect(up.defaultPrevented).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    expect(input.isTriggered("jump")).toBe(false);
    document.body.removeEventListener("keydown", seen);
    document.body.removeEventListener("keyup", seen);
  });

  it("cancels a capture with Escape, or when a new one starts", async () => {
    const { input } = createSdk();

    const first = input.captureKey();
    const second = input.captureKey();
    press("Escape");

    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toBeNull();
  });

  it("a prompt that closes in another way gives the next key back to the game", async () => {
    const { input } = createSdk();

    const cancelled = input.captureKey();
    input.cancelCapture();
    await expect(cancelled).resolves.toBeNull();

    const left = input.captureKey();
    input.setContext("game");
    await expect(left).resolves.toBeNull();

    press("Space");
    expect(input.isTriggered("jump")).toBe(true);
  });

  it("a mashed action gives every press, also when the game lags; the others give one", () => {
    const { input } = createSdk();
    const count = (action: string): number => {
      let presses = 0;
      while (input.isTriggered(action)) {
        presses += 1;
      }
      return presses;
    };

    for (let i = 0; i < 3; i += 1) {
      press("KeyE");
      release("KeyE");
      press("Space");
      release("Space");
    }
    expect(count("push")).toBe(3);
    expect(count("jump")).toBe(1);

    // Not without end: a game that stood still does not get a flood.
    for (let i = 0; i < 50; i += 1) {
      press("KeyE");
      release("KeyE");
    }
    expect(count("push")).toBeLessThanOrEqual(5);
  });

  it("keys that drive an action do not scroll the page; elsewhere they still do", () => {
    const { input } = createSdk();

    expect(press("Space").defaultPrevented).toBe(true);
    // Tab moves the focus and F5 reloads, whatever the game binds: only scrolling is stopped.
    expect(press("KeyW").defaultPrevented).toBe(false);
    expect(press("ArrowDown").defaultPrevented).toBe(false);

    input.setEnabled(false);
    expect(press("Space").defaultPrevented).toBe(false);
  });

  it("Tab moves the focus, unless an action has it; in an open menu it always does", () => {
    const { input } = createSdk({ ...ACTIONS, map: { label: "Map", defaultKeys: ["Tab"] } });

    expect(press("Tab").defaultPrevented).toBe(true);
    release("Tab");
    input.setMenu(document.body);
    expect(press("Tab").defaultPrevented).toBe(false);
    input.setMenu(null);
    release("Tab");
    // From a button of the page, or a dialog the game did not name, Tab goes on as ever.
    document.body.innerHTML = '<div role="dialog" tabindex="-1"><button>Resume</button></div>';
    const dialog = document.body.firstElementChild!;
    for (const place of [dialog, dialog.firstElementChild!]) {
      expect(press("Tab", place).defaultPrevented).toBe(false);
      release("Tab", place);
    }
    input.rebind("map", ["KeyM"]);
    expect(press("Tab").defaultPrevented).toBe(false);
  });

  it("tells the developer about key names that do not exist", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { input } = createSdk();
    const names = ["w", "Mouse0", "Left", "GamepadA"];
    input.defineActions({
      go: { label: "Go", defaultKeys: [...names, "KeyG", "F12", "IntlBackslash", "HeadYaw+"] },
      hit: { label: "Hit", defaultKeys: ["MouseButton2", "AudioVolumeUp", "NumpadAdd", "Period"] },
    });

    expect(warn.mock.calls.map(([message]) => /called "(.*?)"/.exec(String(message))?.[1])).toEqual(
      names
    );
  });

  it("names keys for the controls screen", () => {
    const { input } = createSdk();

    expect(input.getKeyLabel("KeyW")).toBe("W");
    expect(input.getKeyLabel("ShiftLeft")).toBe("Left Shift");
    expect(input.getKeyLabel("Digit4")).toBe("4");
    expect(input.getKeyLabel("ArrowUp")).toBe("Up arrow");
    expect(input.getKeyLabel("Numpad7")).toBe("Numpad 7");
    expect(input.getKeyLabel("AudioVolumeUp")).toBe("Audio Volume Up");
  });

  it("uses the player's keyboard layout for key names, and tells the settings screen", async () => {
    const getLayoutMap = vi.fn(() =>
      Promise.resolve(
        new Map([
          ["KeyW", "z"],
          ["Minus", "ß"],
        ])
      )
    );
    vi.stubGlobal("navigator", { keyboard: { getLayoutMap } });
    const a11y = createSdk(null);
    const listener = vi.fn();
    a11y.subscribe(listener);

    a11y.input.defineActions(ACTIONS);
    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledOnce();
    });

    expect(a11y.input.getKeyLabel("KeyW")).toBe("Z");
    expect(a11y.input.getKeyLabel("Minus")).toBe("ß");
    vi.unstubAllGlobals();
  });
});

describe("hold-to-toggle", () => {
  it("turns a held action into a switch, when the player asks", () => {
    const a11y = createSdk();
    a11y.updateConfig({ input: { holdToToggle: { sprint: true, jump: true } } });

    press("ShiftLeft");
    release("ShiftLeft");
    expect(a11y.input.isActive("sprint")).toBe(true);
    press("ShiftLeft");
    release("ShiftLeft");
    expect(a11y.input.isActive("sprint")).toBe(false);

    // Jump does not support it: the setting is ignored.
    press("Space");
    release("Space");
    expect(a11y.input.isActive("jump")).toBe(false);
  });

  it("is switched off again when the player turns the option off", () => {
    const a11y = createSdk();
    a11y.updateConfig({ input: { holdToToggle: { sprint: true } } });
    press("ShiftLeft");
    release("ShiftLeft");

    a11y.updateConfig({ input: { holdToToggle: { sprint: false } } });

    expect(a11y.input.isActive("sprint")).toBe(false);
  });
});

describe("anti-mashing", () => {
  it("makes presses while the key is held, at the action's rate", () => {
    const a11y = createSdk();
    a11y.updateConfig({ input: { antiMashing: { push: true } } });

    press("KeyE");
    let presses = 0;
    for (let frame = 0; frame < 60; frame++) {
      if (a11y.input.isTriggered("push")) {
        presses++;
      }
      vi.advanceTimersByTime(1000 / 60);
    }

    // The first press plus about 10 per second.
    expect(presses).toBeGreaterThanOrEqual(10);
    expect(presses).toBeLessThanOrEqual(11);
    release("KeyE");
    vi.advanceTimersByTime(500);
    expect(a11y.input.isTriggered("push")).toBe(false);
  });

  it("stays off by default: one press, however long the key is held", () => {
    const { input } = createSdk();

    press("KeyE");
    expect(input.isTriggered("push")).toBe(true);
    vi.advanceTimersByTime(400);

    expect(input.isTriggered("push")).toBe(false);
  });
});

describe("One hand preset", () => {
  it("turns on toggles and anti-mashing for the actions that support them", () => {
    const a11y = createSdk();

    a11y.togglePreset("oneHand");

    const actions = Object.fromEntries(a11y.input.getActions().map((a) => [a.id, a]));
    expect(actions.sprint?.toggle).toBe(true);
    expect(actions.push?.antiMash).toBe(true);
    expect(actions.jump?.toggle).toBe(false);
    expect(actions.jump?.antiMash).toBe(false);
    press("ShiftLeft");
    release("ShiftLeft");
    expect(a11y.input.isActive("sprint")).toBe(true);
  });

  it("lets the player's own choice for an action win, and leaves it when turned off", () => {
    const a11y = createSdk();
    a11y.togglePreset("oneHand");
    a11y.updateConfig({ input: { holdToToggle: { sprint: false }, antiMashing: { push: true } } });

    expect(a11y.input.getActions().find((a) => a.id === "sprint")?.toggle).toBe(false);

    a11y.togglePreset("oneHand", false);
    const actions = Object.fromEntries(a11y.input.getActions().map((a) => [a.id, a]));
    expect(actions.sprint?.toggle).toBe(false);
    expect(actions.push?.antiMash).toBe(true);
  });
});
