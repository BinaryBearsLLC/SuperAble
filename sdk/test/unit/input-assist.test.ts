import type { Camera, Scene, WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SuperAble } from "../../src/index.js";
import type { ActionDefinition } from "../../src/index.js";

/** Milestone 3B: gamepads, contexts, on-screen actions, one-switch scanning, eye-gaze mode. */

interface FakePad {
  buttons: Array<{ pressed: boolean; value: number }>;
  axes: number[];
  mapping: string;
  connected: boolean;
}

let sdk: SuperAble | undefined;
let pads: FakePad[] = [];
let canvas: HTMLCanvasElement;

const ACTIONS: Record<string, ActionDefinition> = {
  forward: {
    label: "Move forward",
    defaultKeys: ["KeyW", "GamepadAxis1-"],
    axis: { name: "move", value: 1 },
    context: "game",
  },
  back: {
    label: "Move back",
    defaultKeys: ["KeyS", "GamepadAxis1+"],
    axis: { name: "move", value: -1 },
    context: "game",
  },
  look: { label: "Look up", defaultKeys: ["ArrowUp"], context: "game", onScreen: false },
  sprint: { label: "Sprint", defaultKeys: ["ShiftLeft"], supportsToggle: true, context: "game" },
  jump: { label: "Jump", defaultKeys: ["Space", "GamepadButton0"], context: "game" },
  push: {
    label: "Push",
    defaultKeys: ["KeyE", "GamepadButton2"],
    supportsAntiMash: true,
    mashRate: 10,
    context: "game",
  },
  pause: { label: "Pause", defaultKeys: ["Escape", "GamepadButton9"], context: "game" },
  play: { label: "Play", defaultKeys: ["GamepadButton9"], context: "menu" },
};

function createSdk(actions: Record<string, ActionDefinition> = ACTIONS): SuperAble {
  sdk = new SuperAble({
    renderer: { domElement: canvas } as unknown as WebGLRenderer,
    scene: {} as Scene,
    camera: {} as Camera,
  });
  sdk.input.defineActions(actions);
  return sdk;
}

function plugGamepad(): FakePad {
  const pad: FakePad = {
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    axes: [0, 0, 0, 0],
    mapping: "standard",
    connected: true,
  };
  pads.push(pad);
  return pad;
}

/** Time passes (a frame by default), so the next question reads the gamepads again. */
const wait = (ms = 16): void => {
  vi.advanceTimersByTime(ms);
};

function setButton(pad: FakePad, index: number, pressed: boolean): void {
  pad.buttons[index] = { pressed, value: pressed ? 1 : 0 };
  wait();
}

function setAxis(pad: FakePad, index: number, value: number): void {
  pad.axes[index] = value;
  wait();
}

function key(type: "keydown" | "keyup", code: string): void {
  document.body.dispatchEvent(
    new KeyboardEvent(type, { code, bubbles: true, cancelable: true, composed: true })
  );
}

function movePointer(target: Element, clientX: number, clientY: number): void {
  target.dispatchEvent(
    new MouseEvent("pointermove", { clientX, clientY, bubbles: true, composed: true })
  );
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
  canvas = document.createElement("canvas");
  document.body.appendChild(canvas);
  pads = [];
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => pads });
  vi.useFakeTimers();
});

afterEach(() => {
  sdk?.dispose();
  sdk = undefined;
  Reflect.deleteProperty(navigator, "getGamepads");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("gamepad", () => {
  it("a button drives an action like a key", () => {
    const { input } = createSdk();
    const pad = plugGamepad();

    setButton(pad, 0, true);
    expect(input.isActive("jump")).toBe(true);
    expect(input.isTriggered("jump")).toBe(true);
    expect(input.isTriggered("jump")).toBe(false);

    setButton(pad, 0, false);
    expect(input.isActive("jump")).toBe(false);
  });

  it("a stick moves the player by how far it is pushed, past the dead zone", () => {
    const { input } = createSdk();
    const pad = plugGamepad();

    // Default dead zone: 0.15 of the stick's travel.
    setAxis(pad, 1, -0.1);
    expect(input.getAxis("move")).toBe(0);

    setAxis(pad, 1, -0.575);
    expect(input.getAxis("move")).toBeCloseTo(0.5, 5);

    setAxis(pad, 1, -1);
    expect(input.getAxis("move")).toBe(1);
    expect(input.isActive("forward")).toBe(true);

    setAxis(pad, 1, 1);
    expect(input.getAxis("move")).toBe(-1);
    expect(input.isActive("forward")).toBe(false);
    expect(input.isActive("back")).toBe(true);
  });

  it("the dead zone and the sensitivity are the player's", () => {
    const a11y = createSdk();
    const pad = plugGamepad();

    a11y.updateConfig({ input: { deadzone: 0.4 } });
    setAxis(pad, 1, -0.35);
    expect(a11y.input.getAxis("move")).toBe(0);

    // Sensitivity 2: half the travel is enough for full speed.
    a11y.updateConfig({ input: { deadzone: 0.15, sensitivity: 2 } });
    setAxis(pad, 1, -0.6);
    expect(a11y.input.getAxis("move")).toBe(1);

    // Keys and buttons stay all or nothing.
    key("keydown", "KeyS");
    expect(a11y.input.getAxis("move")).toBe(0);
  });

  it("a low sensitivity slows looking around, never the walk of a stick pushed fully", () => {
    const a11y = createSdk({
      forward: ACTIONS.forward!,
      up: {
        label: "Up",
        defaultKeys: ["GamepadAxis1-", "ArrowUp", "GamepadButton12"],
        axis: { name: "y", value: 1, look: true },
      },
    });
    const pad = plugGamepad();
    a11y.updateConfig({ input: { deadzone: 0, sensitivity: 0.5 } });

    setAxis(pad, 1, -1);
    expect(a11y.input.getAxis("move")).toBe(1);
    expect(a11y.input.getAxis("y")).toBe(0.5);

    // A small move does less in both.
    setAxis(pad, 1, -0.5);
    expect(a11y.input.getAxis("move")).toBeCloseTo(0.25);
    expect(a11y.input.getAxis("y")).toBeCloseTo(0.25);

    // Keys turn the camera at the same speed as a stick pushed fully, and walk at full speed.
    setAxis(pad, 1, 0);
    key("keydown", "ArrowUp");
    key("keydown", "KeyW");
    expect(a11y.input.getAxis("y")).toBe(0.5);
    expect(a11y.input.getAxis("move")).toBe(1);

    // A high one turns faster than the game's own speed, and never walks faster.
    a11y.updateConfig({ input: { sensitivity: 2 } });
    expect(a11y.input.getAxis("y")).toBe(2);
    expect(a11y.input.getAxis("move")).toBe(1);
    key("keyup", "ArrowUp");
    setButton(pad, 12, true);
    expect(a11y.input.getAxis("y")).toBe(2);
    setButton(pad, 12, false);
    setAxis(pad, 1, -0.75);
    expect(a11y.input.getAxis("y")).toBeCloseTo(1.5);
  });

  it("a stick is never a toggle: it stops when it is let go", () => {
    const a11y = createSdk({ forward: { ...ACTIONS.forward!, supportsToggle: true } });
    const { input } = a11y;
    const pad = plugGamepad();
    a11y.togglePreset("oneHand");

    setAxis(pad, 1, -1);
    expect(input.isActive("forward")).toBe(true);
    expect(input.getAxis("move")).toBe(1);
    setAxis(pad, 1, 0);
    expect(input.isActive("forward")).toBe(false);
    expect(input.getAxis("move")).toBe(0);

    // Its key is one.
    key("keydown", "KeyW");
    key("keyup", "KeyW");
    expect(input.getAxis("move")).toBe(1);
  });

  it("the dead zone is measured on the whole stick, so diagonals are not cut off", () => {
    const { input } = createSdk();
    const pad = plugGamepad();

    pad.axes[0] = 0.14;
    setAxis(pad, 1, -0.14);

    // Each axis alone is inside the dead zone; together the stick is outside it.
    expect(input.getAxis("move")).toBeGreaterThan(0);
  });

  it("a stick held near the limit does not press again and again", () => {
    const { input } = createSdk();
    const pad = plugGamepad();

    setAxis(pad, 1, -0.6);
    expect(input.isActive("forward")).toBe(true);
    expect(input.isTriggered("forward")).toBe(true);

    // A tremor back and forth around the limit.
    setAxis(pad, 1, -0.5);
    setAxis(pad, 1, -0.6);
    expect(input.isActive("forward")).toBe(true);
    expect(input.isTriggered("forward")).toBe(false);

    setAxis(pad, 1, -0.3);
    expect(input.isActive("forward")).toBe(false);
  });

  it("a second gamepad can help the first (co-pilot)", () => {
    const { input } = createSdk();
    plugGamepad();
    const helper = plugGamepad();

    setButton(helper, 0, true);

    expect(input.isActive("jump")).toBe(true);
  });

  it("is not read when no action uses a gamepad", () => {
    const getGamepads = vi.fn(() => pads);
    Object.defineProperty(navigator, "getGamepads", { configurable: true, value: getGamepads });
    const { input } = createSdk({ jump: { label: "Jump", defaultKeys: ["Space"] } });

    wait();
    input.isActive("jump");
    input.isTriggered("jump");

    expect(getGamepads).not.toHaveBeenCalled();
  });

  it("keeps working where the Gamepad API is missing or blocked", () => {
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => {
        throw new Error("blocked by permissions policy");
      },
    });
    const { input } = createSdk();

    wait();
    key("keydown", "Space");

    expect(input.isActive("jump")).toBe(true);
  });

  it("captureKey takes the next gamepad input, not one already held", async () => {
    const { input } = createSdk();
    const pad = plugGamepad();
    setButton(pad, 1, true);

    const captured = input.captureKey();
    wait(100);
    setButton(pad, 3, true);
    wait(100);

    await expect(captured).resolves.toBe("GamepadButton3");
    // The captured press drove nothing, and the waiting has stopped.
    expect(input.isTriggered("jump")).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rebind changes one device and keeps the other", () => {
    const { input } = createSdk();
    const keysOf = (id: string): ReadonlyArray<string> | undefined =>
      input.getActions().find((action) => action.id === id)?.keys;

    input.rebind("jump", ["KeyJ"]);
    expect(keysOf("jump")).toEqual(["KeyJ", "GamepadButton0"]);

    // A gamepad button taken from another action of the same context is reported.
    expect(input.rebind("jump", ["GamepadButton2"])).toEqual(["push"]);
    expect(keysOf("jump")).toEqual(["KeyJ", "GamepadButton2"]);
    expect(keysOf("push")).toEqual(["KeyE"]);

    input.rebind("jump", []);
    expect(keysOf("jump")).toEqual([]);
  });

  it("names gamepad inputs", () => {
    const { input } = createSdk();

    expect(input.getKeyLabel("GamepadButton0")).toBe("Gamepad bottom button");
    expect(input.getKeyLabel("GamepadButton9")).toBe("Gamepad Start");
    expect(input.getKeyLabel("GamepadAxis1-")).toBe("Left stick up");
    expect(input.getKeyLabel("GamepadAxis2+")).toBe("Right stick right");
    expect(input.getKeyLabel("GamepadButton20")).toBe("Gamepad button 21");
    expect(input.getKeyLabel("GamepadAxis5-")).toBe("Gamepad axis 6 -");
  });
});

describe("mouse buttons", () => {
  const SHOOTER: Record<string, ActionDefinition> = {
    shoot: { label: "Shoot", defaultKeys: ["MouseButton0"] },
    aim: { label: "Aim", defaultKeys: ["MouseButton2"] },
    melee: { label: "Melee", defaultKeys: ["MouseButton3"] },
  };

  function mouse(type: string, buttons: number, button = -1, target: Element = canvas): MouseEvent {
    const event = new MouseEvent(type, {
      buttons,
      button,
      bubbles: true,
      cancelable: true,
      composed: true,
    });
    target.dispatchEvent(event);
    return event;
  }

  it("the browser's menu and page back stay away, also after a shot meanwhile", () => {
    createSdk(SHOOTER);

    // Hold right, click left, let go of right: Windows opens the menu on the release.
    mouse("pointerdown", 2, 2);
    mouse("pointermove", 3, 0);
    mouse("pointermove", 2, 0);
    mouse("pointerup", 0, 2);
    expect(mouse("contextmenu", 0, 2).defaultPrevented).toBe(true);

    mouse("pointerdown", 8, 3);
    mouse("pointermove", 9, 0);
    mouse("pointermove", 1, 3);
    expect(mouse("mouseup", 1, 3).defaultPrevented).toBe(true);
  });

  it("stay held under a locked pointer, whatever the movements say about buttons", () => {
    const { input } = createSdk(SHOOTER);
    Object.defineProperty(document, "pointerLockElement", { configurable: true, value: canvas });

    mouse("pointerdown", 1, 0);
    // What automated browsers send while the pointer is locked.
    mouse("pointermove", 0);
    expect(input.isActive("shoot")).toBe(true);
    // A second button, then the release of the first.
    mouse("pointermove", 3, 2);
    mouse("pointermove", 2, 0);
    expect([input.isActive("shoot"), input.isActive("aim")]).toEqual([false, true]);

    Reflect.deleteProperty(document, "pointerLockElement");
    mouse("pointermove", 0);
    expect(input.isActive("aim")).toBe(false);
  });

  it("a click that answers the 'press a key' prompt costs no later click", async () => {
    const { input } = createSdk(SHOOTER);
    const button = document.body.appendChild(document.createElement("button"));
    const captured = input.captureKey();

    // The prompt goes away at once, so the browser sends no click for this press.
    mouse("pointerdown", 1, 0);
    expect(await captured).toBe("MouseButton0");
    mouse("pointerup", 0, 0);
    wait();

    expect(mouse("click", 0, 0, button).defaultPrevented).toBe(false);
  });
});

describe("what happens while an HTML menu is open", () => {
  it("the stick and the D-pad work the menu, not the player", () => {
    const { input } = createSdk();
    const pad = plugGamepad();
    setAxis(pad, 1, -1);
    expect(input.getAxis("move")).toBe(1);

    input.setMenu(document.body);
    expect([input.getAxis("move"), input.isActive("forward")]).toEqual([0, false]);
    setAxis(pad, 1, 1);
    expect(input.getAxis("move")).toBe(0);

    // The game goes on with the stick where it is; that is not a press.
    input.setMenu(null);
    expect([input.getAxis("move"), input.isActive("back")]).toEqual([-1, true]);
    expect(input.isTriggered("back")).toBe(false);
  });

  it("the switch does nothing else, also for an axis", () => {
    const a11y = createSdk({
      gas: { label: "Gas", defaultKeys: ["GamepadButton0"], axis: { name: "gas", value: 1 } },
      horn: { label: "Horn", defaultKeys: ["KeyH"] },
    });
    a11y.updateConfig({ input: { oneSwitchEnabled: true } });
    const pad = plugGamepad();
    a11y.input.getOnScreenActions();
    wait(1500);
    a11y.input.getOnScreenActions();

    setButton(pad, 0, true);

    expect(a11y.input.isTriggered("horn")).toBe(true);
    expect(a11y.input.getAxis("gas")).toBe(0);
  });
});

describe("contexts", () => {
  it("a button pressed while the game was not reading is no new press afterwards", () => {
    const { input } = createSdk();
    const pad = plugGamepad();
    input.isActive("jump");

    // A cutscene: the game does not ask for input.
    input.setEnabled(false);
    setButton(pad, 0, true);
    wait(1000);
    input.setEnabled(true);
    expect([input.isTriggered("jump"), input.isActive("jump")]).toEqual([false, true]);

    setButton(pad, 0, false);
    input.isActive("jump");
    pad.buttons[0] = { pressed: true, value: 1 };
    input.setContext("game");
    expect(input.isTriggered("jump")).toBe(false);
  });

  it("only the actions of the current context work", () => {
    const { input } = createSdk();
    const pad = plugGamepad();

    input.setContext("menu");
    key("keydown", "Space");
    setButton(pad, 9, true);
    expect(input.isActive("jump")).toBe(false);
    expect(input.isTriggered("pause")).toBe(false);
    expect(input.isTriggered("play")).toBe(true);

    // Start is still held when the game begins: it must not pause it straight away.
    input.setContext("game");
    wait();
    expect(input.isTriggered("pause")).toBe(false);
    setButton(pad, 9, false);
    expect(input.isActive("pause")).toBe(false);
    setButton(pad, 9, true);
    expect(input.isTriggered("pause")).toBe(true);
    expect(input.isTriggered("play")).toBe(false);
  });

  it("every action works until the game names a context", () => {
    const { input } = createSdk();

    key("keydown", "Space");

    expect(input.isActive("jump")).toBe(true);
  });

  it("an action can belong to several contexts", () => {
    const { input } = createSdk({
      zoom: { label: "Zoom", defaultKeys: ["KeyZ"], context: ["game", "map"] },
      swim: { label: "Swim", defaultKeys: ["KeyQ"], context: "map" },
      skip: { label: "Skip", defaultKeys: ["KeyK"], context: "story" },
    });
    for (const [context, works] of [
      ["map", true],
      ["game", true],
      ["story", false],
    ] as const) {
      input.setContext(context);
      key("keydown", "KeyZ");
      expect(input.isActive("zoom"), context).toBe(works);
      key("keyup", "KeyZ");
    }
    // It shares a context with "swim", none with "skip".
    expect(input.rebind("zoom", ["KeyQ"])).toEqual(["swim"]);
    expect(input.rebind("zoom", ["KeyK"])).toEqual([]);
  });

  it("a key held through a pause is still held after it, without a new press", () => {
    const { input } = createSdk();
    const pad = plugGamepad();
    input.setContext("game");
    key("keydown", "KeyW");
    key("keydown", "KeyD");
    key("keydown", "Space");
    setButton(pad, 0, true);
    expect(input.isTriggered("jump")).toBe(true);

    input.setContext("menu");
    expect(input.getAxis("move")).toBe(0);
    key("keyup", "KeyD");
    input.setContext("game");

    expect(input.getAxis("move")).toBe(1);
    expect(input.isActive("jump")).toBe(true);
    expect(input.isTriggered("jump")).toBe(false);
    key("keyup", "KeyW");
    key("keyup", "Space");
    expect(input.getAxis("move")).toBe(0);
    expect(input.isActive("jump")).toBe(true);
    setButton(pad, 0, false);
    expect(input.isActive("jump")).toBe(false);

    // The same with input switched off, unless the window lost the focus meanwhile.
    key("keydown", "KeyW");
    input.setEnabled(false);
    input.setEnabled(true);
    expect(input.getAxis("move")).toBe(1);
    input.setEnabled(false);
    window.dispatchEvent(new Event("blur"));
    input.setEnabled(true);
    expect(input.getAxis("move")).toBe(0);
  });

  describe("toggles and on-screen buttons", () => {
    /** Sprint switched on with its key, walking with an on-screen button. */
    function playing(): { input: SuperAble["input"]; seen: () => [boolean, number] } {
      const { input } = createSdk({
        ...ACTIONS,
        forward: { ...ACTIONS.forward!, context: "game" },
        sprint: {
          label: "Sprint",
          defaultKeys: ["KeyQ"],
          supportsToggle: true,
          context: ["game", "tunnel"],
        },
      });
      sdk!.updateConfig({ input: { oneSwitchEnabled: true, holdToToggle: { sprint: true } } });
      input.setContext("game");
      key("keydown", "KeyQ");
      key("keyup", "KeyQ");
      input.activate("forward");
      const seen = (): [boolean, number] => [input.isActive("sprint"), input.getAxis("move")];
      expect(seen()).toEqual([true, 1]);
      return { input, seen };
    }

    it("are off during a pause, and on again after it", () => {
      const { input, seen } = playing();
      for (let i = 0; i < 2; i += 1) {
        input.setContext("paused");
        expect(seen()).toEqual([false, 0]);
        input.setContext("game");
        expect(seen()).toEqual([true, 1]);
      }
      expect(input.isTriggered("sprint")).toBe(false);

      // Off by the player's own press, as before the pause.
      key("keydown", "KeyQ");
      input.activate("forward");
      expect(seen()).toEqual([false, 0]);
      input.setContext("paused");
      input.setContext("game");
      expect(seen()).toEqual([false, 0]);
    });

    it("stay off when the player comes back from elsewhere, or the game starts again", () => {
      const first = playing();
      first.input.setContext("paused");
      first.input.setContext("title");
      first.input.setContext("game");
      expect(first.seen()).toEqual([false, 0]);

      sdk!.dispose();
      const second = playing();
      second.input.setContext("game over");
      second.input.release("sprint");
      second.input.setContext("game");
      expect(second.seen()).toEqual([false, 1]);
      second.input.setContext("game over");
      second.input.release();
      second.input.setContext("game");
      expect(second.seen()).toEqual([false, 0]);
    });

    it("stay on where they still work, and the last press counts", () => {
      const { input, seen } = playing();
      input.setContext("tunnel");
      expect(seen()).toEqual([true, 0]);
      key("keydown", "KeyQ");
      key("keyup", "KeyQ");
      input.setContext("game");
      expect(seen()).toEqual([false, 1]);
    });

    it("the way chosen last wins, also at the border of two contexts", () => {
      const shore = { context: ["land", "water"] };
      for (const [forward, back] of [
        [shore, shore],
        [{ context: [] }, { context: [] }],
        [{ context: "land" }, shore],
      ]) {
        const { input } = createSdk({
          forward: { ...ACTIONS.forward!, ...forward },
          back: { label: "Back", defaultKeys: [], axis: { name: "move", value: -1 }, ...back },
        });
        sdk!.updateConfig({ input: { oneSwitchEnabled: true } });
        let place = 0;
        const go = (frames: number): void => {
          for (let i = 0; i < frames; i += 1) {
            input.setContext(place > 1 ? "water" : "land");
            place += input.getAxis("move") * 0.1;
          }
        };
        input.setContext("land");
        input.activate("forward");
        go(20);
        expect(place).toBeGreaterThan(1);
        input.activate("back");
        go(40);
        expect(place).toBeLessThan(0);
        sdk!.dispose();
      }
    });

    it("a mashed one goes off: it would press by itself on the next screen", () => {
      for (const context of ["game", ["game", "over"], []]) {
        const { input } = createSdk({ use: { ...ACTIONS.push!, context } });
        sdk!.updateConfig({ input: { oneSwitchEnabled: true } });
        const presses = (): number => {
          let count = 0;
          for (let i = 0; i < 60; i += 1) {
            wait(16);
            while (input.isTriggered("use")) count += 1;
          }
          return count;
        };
        input.setContext("game");
        input.activate("use");
        expect(presses()).toBeGreaterThan(5);
        input.setContext("over");
        expect(presses(), `over, ${String(context)}`).toBe(0);
        input.setContext("game");
        expect(presses(), `game, ${String(context)}`).toBe(0);
        sdk!.dispose();
      }
    });

    it("a switch that opens a map keeps it open until the next press", () => {
      const { input } = createSdk({
        map: {
          label: "Map",
          defaultKeys: ["Tab"],
          supportsToggle: true,
          context: ["game", "map"],
        },
      });
      sdk!.updateConfig({ input: { holdToToggle: { map: true } } });
      const frames = (count: number): boolean[] =>
        Array.from({ length: count }, () => {
          const isOpen = input.isActive("map");
          input.setContext(isOpen ? "map" : "game");
          return isOpen;
        });
      const tap = (): void => {
        key("keydown", "Tab");
        key("keyup", "Tab");
      };
      expect(frames(2)).toEqual([false, false]);
      tap();
      expect(frames(4)).toEqual([true, true, true, true]);
      tap();
      expect(frames(4)).toEqual([false, false, false, false]);
    });

    it("stay off when the player gave up the option during the pause", () => {
      const { input, seen } = playing();
      input.setContext("paused");
      sdk!.updateConfig({ input: { oneSwitchEnabled: false, holdToToggle: { sprint: false } } });
      input.setContext("game");
      expect(seen()).toEqual([false, 0]);
    });
  });

  it("the same key can serve a menu action and a game action", () => {
    const { input } = createSdk();

    // Start is "Pause" in the game and "Play" in the menu: nobody loses it.
    expect(input.rebind("play", ["GamepadButton9"])).toEqual([]);
    const pause = input.getAction("pause");
    expect(input.getActions()).toContain(pause);
    expect(pause?.keys).toEqual(["Escape", "GamepadButton9"]);
    expect(pause?.contexts).toEqual(["game"]);
  });
});

describe("on-screen actions", () => {
  it("are only needed with one-switch scanning or eye-gaze mode", () => {
    const a11y = createSdk();
    expect(a11y.input.getOnScreenActions()).toBeNull();

    a11y.updateConfig({ input: { eyeGazeMode: true } });
    expect(a11y.input.getOnScreenActions()).toMatchObject({ scanIndex: -1, scanProgress: 0 });

    // Nothing to offer is an empty list, not "the player does not need this".
    a11y.input.setEnabled(false);
    expect(a11y.input.getOnScreenActions()).toEqual({
      actions: [],
      scanIndex: -1,
      scanProgress: 0,
    });
  });

  it("list the actions usable now, without those the game keeps off screen", () => {
    const a11y = createSdk();
    a11y.updateConfig({ input: { eyeGazeMode: true } });
    const ids = (): string[] | undefined =>
      a11y.input.getOnScreenActions()?.actions.map((action) => action.id);

    a11y.input.setContext("game");
    expect(ids()).toEqual(["forward", "back", "sprint", "jump", "push", "pause"]);

    a11y.input.setContext("menu");
    expect(ids()).toEqual(["play"]);
  });

  it("are there only while the game's condition holds, or while they are on", () => {
    let isNearCrate = false;
    const a11y = createSdk({
      jump: { label: "Jump", defaultKeys: ["Space"] },
      use: { label: "Use", defaultKeys: ["KeyE"], onScreen: () => isNearCrate },
      climb: {
        label: "Climb",
        defaultKeys: ["KeyC"],
        supportsToggle: true,
        onScreen: () => isNearCrate,
      },
    });
    a11y.updateConfig({ input: { eyeGazeMode: true } });
    const actions = () => a11y.input.getOnScreenActions()?.actions;
    const ids = () => actions()?.map((action) => action.id);

    expect(ids()).toEqual(["jump"]);
    expect(actions()).toBe(actions());

    isNearCrate = true;
    expect(ids()).toEqual(["jump", "use", "climb"]);
    expect(actions()).toBe(actions());

    // Without its button, the player could not stop climbing.
    a11y.input.activate("climb");
    isNearCrate = false;
    expect(ids()).toEqual(["jump", "climb"]);
    a11y.input.activate("climb");
    expect(ids()).toEqual(["jump"]);
    expect(a11y.input.getAction("use")?.onScreen).toBe(true);
  });

  it("activate taps a press action", () => {
    const { input } = createSdk();

    input.activate("jump");

    expect(input.isTriggered("jump")).toBe(true);
    expect(input.isTriggered("jump")).toBe(false);
    expect(input.isActive("jump")).toBe(true);
    wait(200);
    expect(input.isActive("jump")).toBe(false);
  });

  it("activate switches held actions on and off, one direction at a time", () => {
    const { input } = createSdk();

    input.activate("forward");
    wait(1000);
    expect(input.getAxis("move")).toBe(1);

    input.activate("back");
    expect(input.getAxis("move")).toBe(-1);
    expect(input.isActive("forward")).toBe(false);

    input.activate("back");
    expect(input.getAxis("move")).toBe(0);

    input.activate("sprint");
    expect(input.isActive("sprint")).toBe(true);
    input.activate("sprint");
    expect(input.isActive("sprint")).toBe(false);
  });

  it("activate and the action's key switch the same thing on and off", () => {
    const a11y = createSdk();
    const { input } = a11y;
    input.setContext("game");
    a11y.updateConfig({ input: { holdToToggle: { sprint: true } } });
    const tapKey = (): void => {
      key("keydown", "ShiftLeft");
      key("keyup", "ShiftLeft");
    };

    tapKey();
    expect(input.isActive("sprint")).toBe(true);
    input.activate("sprint");
    expect(input.isActive("sprint")).toBe(false);

    input.activate("sprint");
    expect(input.isActive("sprint")).toBe(true);
    tapKey();
    expect(input.isActive("sprint")).toBe(false);
  });

  it("the game can end what the player left on", () => {
    const a11y = createSdk();
    const { input } = a11y;
    input.setContext("game");
    a11y.updateConfig({ input: { holdToToggle: { sprint: true } } });
    key("keydown", "ShiftLeft");
    input.activate("forward");

    input.release("sprint");
    expect(input.isActive("sprint")).toBe(false);
    expect(input.getAxis("move")).toBe(1);

    input.release();
    expect(input.getAxis("move")).toBe(0);
  });

  it("an action that needs mashing keeps pressing once switched on", () => {
    const { input } = createSdk();

    input.activate("push");
    expect(input.isTriggered("push")).toBe(true);
    expect(input.isTriggered("push")).toBe(false);
    // 10 presses a second (mashRate), without the anti-mashing setting.
    wait(100);
    expect(input.isTriggered("push")).toBe(true);

    input.activate("push");
    wait(100);
    expect(input.isTriggered("push")).toBe(false);
  });

  it("activate does nothing for an action of another context", () => {
    const { input } = createSdk();
    input.setContext("menu");

    input.activate("forward");
    input.setContext("game");

    expect(input.getAxis("move")).toBe(0);
  });
});

describe("one-switch scanning", () => {
  function scanning(actions?: Record<string, ActionDefinition>): SuperAble {
    const a11y = createSdk(actions);
    a11y.input.setContext("game");
    a11y.updateConfig({ input: { oneSwitchEnabled: true, oneSwitchIntervalMs: 1000 } });
    return a11y;
  }

  it("lights the actions one after the other, at the player's pace", () => {
    const { input } = scanning();

    expect(input.getOnScreenActions()).toMatchObject({ scanIndex: 0, scanProgress: 0 });
    wait(500);
    expect(input.getOnScreenActions()).toMatchObject({ scanIndex: 0, scanProgress: 0.5 });
    wait(500);
    expect(input.getOnScreenActions()?.scanIndex).toBe(1);
    // Six actions on screen: after the last one comes the first again.
    wait(5000);
    expect(input.getOnScreenActions()?.scanIndex).toBe(0);
  });

  it("the switch does the lit action, which stays lit for one more turn", () => {
    const { input } = scanning();
    wait(3500);
    expect(input.getOnScreenActions()?.actions[3]?.id).toBe("jump");

    key("keydown", "Enter");

    expect(input.isTriggered("jump")).toBe(true);
    expect(input.getOnScreenActions()).toMatchObject({ scanIndex: 3, scanProgress: 0 });
    wait(999);
    expect(input.getOnScreenActions()?.scanIndex).toBe(3);
    wait(1);
    expect(input.getOnScreenActions()?.scanIndex).toBe(4);
  });

  it("in a game that stutters, the switch does what was lit on screen when it was pressed", () => {
    const { input } = scanning();
    const pressSwitch = (pressedAt: number): void => {
      const event = new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true });
      Object.defineProperty(event, "timeStamp", { value: pressedAt });
      window.dispatchEvent(event);
    };
    wait(3500);
    const drawnAt = performance.now();
    expect(input.getOnScreenActions()?.actions[3]?.id).toBe("jump");

    // The picture stands still for 1.4 seconds: "jump" stays lit on screen.
    wait(1400);
    pressSwitch(drawnAt + 1200);
    expect(input.isTriggered("jump")).toBe(true);
    // It stays lit for a whole turn from now on.
    wait(999);
    expect(input.getOnScreenActions()?.scanIndex).toBe(3);

    // Pressed just before the next action was lit, handled just after.
    const pressedAt = performance.now();
    wait(1);
    expect(input.getOnScreenActions()?.scanIndex).toBe(4);
    pressSwitch(pressedAt);
    expect(input.isTriggered("jump")).toBe(true);
  });

  it("actions that come and go leave the lit one lit", () => {
    let isNearCrate = false;
    const { input } = scanning({
      use: { label: "Use", defaultKeys: ["KeyU"], onScreen: () => isNearCrate },
      jump: { label: "Jump", defaultKeys: ["KeyJ"] },
      shoot: { label: "Shoot", defaultKeys: ["KeyF"] },
    });
    const lit = () => {
      const screen = input.getOnScreenActions()!;
      return [screen.actions[screen.scanIndex]?.id, Number(screen.scanProgress.toFixed(2))];
    };
    expect(lit()).toEqual(["jump", 0]);
    wait(1000);
    expect(lit()).toEqual(["shoot", 0]);
    wait(400);

    isNearCrate = true;
    expect(lit()).toEqual(["shoot", 0.4]);
    wait(600);
    expect(lit()).toEqual(["use", 0]);
    wait(700);

    // The one in its place gets a whole turn. A press meant for the one that just left does
    // nothing else instead.
    isNearCrate = false;
    expect(lit()).toEqual(["jump", 0]);
    wait(999);
    expect(lit()).toEqual(["jump", 1]);
    wait(1);
    expect(lit()).toEqual(["shoot", 0]);
    key("keydown", "Enter");
    expect(input.isTriggered("shoot")).toBe(true);
  });

  it("starts anew when there is something to do again", () => {
    let isNear = true;
    const { input } = scanning({
      open: { label: "Open", defaultKeys: ["KeyO"], onScreen: () => isNear },
      talk: { label: "Talk", defaultKeys: ["KeyT"], onScreen: () => isNear },
    });
    wait(1400);
    expect(input.getOnScreenActions()).toMatchObject({ scanIndex: 1 });
    isNear = false;
    expect(input.getOnScreenActions()).toMatchObject({ actions: [], scanIndex: -1 });
    wait(5950);

    isNear = true;
    expect(input.getOnScreenActions()).toMatchObject({ scanIndex: 0, scanProgress: 0 });
  });

  it("the switch keys stop doing their own action", () => {
    const { input } = scanning();

    // Space is the Jump key, but now it is the switch: it picks "Move forward".
    key("keydown", "Space");
    key("keyup", "Space");

    expect(input.isTriggered("jump")).toBe(false);
    expect(input.getAxis("move")).toBe(1);
  });

  it("the gamepad's bottom button is a switch too", () => {
    const { input } = scanning();
    const pad = plugGamepad();
    wait(1000);

    setButton(pad, 0, true);

    expect(input.getAxis("move")).toBe(-1);
    expect(input.isActive("jump")).toBe(false);
  });

  it("a click on the game canvas is a switch too (switch-adapted mouse)", () => {
    const add = vi.spyOn(window, "addEventListener");
    const a11y = createSdk();
    a11y.input.setContext("game");
    const click = (target: Element): void => {
      target.dispatchEvent(new MouseEvent("pointerdown", { buttons: 1, bubbles: true }));
      target.dispatchEvent(new MouseEvent("pointerup", { buttons: 0, bubbles: true }));
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    };
    const onClick = vi.fn();
    canvas.addEventListener("click", onClick);
    // Clicks are only listened to while scanning is on.
    expect(add.mock.calls.map(([type]) => type)).not.toContain("pointerdown");
    a11y.updateConfig({ input: { oneSwitchEnabled: true, oneSwitchIntervalMs: 1000 } });
    const button = document.createElement("button");
    document.body.appendChild(button);

    click(button);
    expect(a11y.input.getAxis("move")).toBe(0);

    click(canvas);
    expect(a11y.input.getAxis("move")).toBe(1);
    // The game does not get the click too: many lock the pointer with it.
    expect(onClick).not.toHaveBeenCalled();

    // Without scanning there is no button to stop walking with: it stops by itself.
    a11y.updateConfig({ input: { oneSwitchEnabled: false } });
    expect(a11y.input.getAxis("move")).toBe(0);
    click(canvas);
    expect(a11y.input.getAxis("move")).toBe(0);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("the player can use another key as the switch", () => {
    const a11y = scanning();
    a11y.updateConfig({ input: { switchKeys: ["KeyB"] } });
    wait(3500);
    a11y.input.getOnScreenActions();

    key("keydown", "KeyB");
    expect(a11y.input.isTriggered("jump")).toBe(true);
    // Space is an ordinary key again: jump is its own action.
    key("keydown", "Space");
    expect(a11y.input.isTriggered("jump")).toBe(true);
  });

  it("the switch works although a button of the page has the focus, and does not press it", () => {
    const { input } = scanning();
    const button = document.body.appendChild(document.createElement("button"));
    button.focus();
    wait(3500);
    input.getOnScreenActions();

    const send = (type: string, repeat = false): boolean =>
      button.dispatchEvent(
        new KeyboardEvent(type, { code: "Space", bubbles: true, cancelable: true, repeat })
      );
    expect(send("keydown")).toBe(false);
    expect(send("keydown", true)).toBe(false);
    expect(send("keyup")).toBe(false);

    expect(input.isTriggered("jump")).toBe(true);
    button.remove();
  });

  it("other keys still work directly", () => {
    const { input } = scanning();

    key("keydown", "KeyE");

    expect(input.isTriggered("push")).toBe(true);
  });

  it("starts again from the first action when the context changes", () => {
    const { input } = scanning();
    wait(2500);

    input.setContext("menu");

    expect(input.getOnScreenActions()).toMatchObject({ scanIndex: 0, scanProgress: 0 });
    key("keydown", "Space");
    expect(input.isTriggered("play")).toBe(true);
  });
});

describe("eye-gaze mode", () => {
  function gazing(): SuperAble {
    const a11y = createSdk();
    a11y.updateConfig({ input: { eyeGazeMode: true, dwellTimeMs: 500 } });
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 500,
    } as DOMRect);
    return a11y;
  }

  function addButton(): HTMLButtonElement {
    const button = document.createElement("button");
    document.body.appendChild(button);
    return button;
  }

  it("asks the game not to lock the pointer", () => {
    const a11y = createSdk();
    expect(a11y.input.isPointerLockAllowed()).toBe(true);

    a11y.updateConfig({ input: { eyeGazeMode: true } });

    expect(a11y.input.isPointerLockAllowed()).toBe(false);
  });

  it("follows the pointer only while the mode is on", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const a11y = createSdk();
    const pointerEvents = (spy: typeof add): string[] =>
      spy.mock.calls.map(([type]) => type).filter((type) => type.startsWith("pointer"));
    expect(pointerEvents(add)).toEqual([]);

    a11y.updateConfig({ input: { eyeGazeMode: true } });
    expect(pointerEvents(add).sort()).toEqual(["pointerdown", "pointermove"]);

    a11y.updateConfig({ input: { eyeGazeMode: false } });
    expect(pointerEvents(remove).sort()).toEqual(["pointerdown", "pointermove"]);
  });

  it("turns the camera from the edges of the canvas", () => {
    const a11y = gazing();

    movePointer(canvas, 500, 250);
    expect(a11y.input.getEdgeLook()).toEqual({ x: 0, y: 0 });

    // The outer 20% of each side: the closer to the edge, the faster.
    movePointer(canvas, 950, 250);
    expect(a11y.input.getEdgeLook().x).toBeCloseTo(0.75, 5);
    movePointer(canvas, 50, 250);
    expect(a11y.input.getEdgeLook().x).toBeCloseTo(-0.75, 5);
    movePointer(canvas, 500, 25);
    expect(a11y.input.getEdgeLook().y).toBeCloseTo(0.75, 5);
    movePointer(canvas, 500, 500);
    expect(a11y.input.getEdgeLook().y).toBeCloseTo(-1, 5);

    a11y.updateConfig({ input: { sensitivity: 2 } });
    movePointer(canvas, 950, 250);
    expect(a11y.input.getEdgeLook().x).toBeCloseTo(1.5, 5);
  });

  it("does not turn the camera over the game's buttons, or when the mode is off", () => {
    const a11y = gazing();
    const button = addButton();

    movePointer(button, 990, 250);
    expect(a11y.input.getEdgeLook()).toEqual({ x: 0, y: 0 });

    movePointer(canvas, 990, 250);
    a11y.updateConfig({ input: { eyeGazeMode: false } });
    expect(a11y.input.getEdgeLook()).toEqual({ x: 0, y: 0 });
  });

  it("clicks the control the pointer rests on, once", () => {
    const { input } = gazing();
    const button = addButton();
    const click = vi.fn();
    button.addEventListener("click", click);

    movePointer(button, 10, 10);
    expect(input.getDwell()).toEqual({ target: button, progress: 0 });
    wait(250);
    // The pointer of an eye tracker never rests completely.
    movePointer(button, 12, 9);
    expect(input.getDwell()?.progress).toBe(0.5);
    expect(click).not.toHaveBeenCalled();

    wait(250);
    expect(click).toHaveBeenCalledOnce();
    expect(input.getDwell()).toBeNull();

    // Staying on the control does not click again; leaving and coming back does.
    movePointer(button, 11, 10);
    wait(1000);
    expect(click).toHaveBeenCalledOnce();
    movePointer(canvas, 500, 250);
    movePointer(button, 10, 10);
    wait(500);
    expect(click).toHaveBeenCalledTimes(2);
  });

  it("leaving the control before the time is up clicks nothing", () => {
    const { input } = gazing();
    const button = addButton();
    const click = vi.fn();
    button.addEventListener("click", click);

    movePointer(button, 10, 10);
    wait(400);
    movePointer(canvas, 500, 250);
    wait(400);

    expect(click).not.toHaveBeenCalled();
    expect(input.getDwell()).toBeNull();
  });

  it("a click made by other means is not repeated by the dwell", () => {
    gazing();
    const button = addButton();
    const click = vi.fn();
    button.addEventListener("click", click);

    movePointer(button, 10, 10);
    wait(200);
    button.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, composed: true }));
    wait(1000);

    expect(click).not.toHaveBeenCalled();
  });

  it("another window taking over neither clicks nor allows a second click", () => {
    gazing();
    const button = addButton();
    const click = vi.fn();
    button.addEventListener("click", click);

    movePointer(button, 10, 10);
    wait(200);
    window.dispatchEvent(new Event("blur"));
    wait(1000);
    expect(click).not.toHaveBeenCalled();

    movePointer(button, 11, 10);
    wait(500);
    expect(click).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("blur"));
    movePointer(button, 12, 10);
    wait(1000);
    expect(click).toHaveBeenCalledOnce();
  });

  it("ignores plain text and disabled controls", () => {
    const { input } = gazing();
    const text = document.createElement("p");
    const disabled = addButton();
    disabled.disabled = true;
    document.body.appendChild(text);

    movePointer(text, 10, 10);
    expect(input.getDwell()).toBeNull();
    movePointer(disabled, 10, 10);
    expect(input.getDwell()).toBeNull();
  });

  it("stops the dwell when the mode is turned off", () => {
    const a11y = gazing();
    const button = addButton();
    const click = vi.fn();
    button.addEventListener("click", click);

    movePointer(button, 10, 10);
    a11y.updateConfig({ input: { eyeGazeMode: false } });
    wait(1000);

    expect(click).not.toHaveBeenCalled();
    expect(a11y.input.getDwell()).toBeNull();
  });
});
