import { expect, test } from "@playwright/test";
import { IMPORT_MAP, serveFixture } from "./fixture.js";

/**
 * Real-browser checks of the input module on a fixture "game" page: eye-gaze mode with a real
 * pointer and real controls (label activation, focus, layout), and gamepads through the
 * browser's own `navigator.getGamepads`.
 */

const FIXTURE = `<!doctype html>
<html>
  <head>${IMPORT_MAP}</head>
  <body style="margin: 0">
    <canvas id="game" style="display: block; width: 1000px; height: 500px"></canvas>
    <button id="fire" style="position: fixed; left: 900px; top: 400px; width: 90px; height: 90px">
      Fire
    </button>
    <label id="option" style="position: fixed; left: 20px; top: 520px; display: block; width: 300px; height: 60px">
      <span>Captions</span>
      <input id="box" type="checkbox" />
    </label>
    <input id="name" type="text" style="position: fixed; left: 400px; top: 520px; width: 200px; height: 60px" />
    <script type="module">
      import { SuperAble } from "/superable.js";
      window.clicks = 0;
      document.getElementById("fire").addEventListener("click", () => { window.clicks += 1; });
      const pad = {
        connected: true,
        mapping: "standard",
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      };
      window.pad = pad;
      navigator.getGamepads = () => [pad];
      window.sdk = new SuperAble({
        renderer: { domElement: document.getElementById("game") },
        scene: {},
        camera: {},
      });
    </script>
  </body>
</html>`;

interface FixtureInput {
  defineActions(actions: unknown): void;
  isActive(action: string): boolean;
  isTriggered(action: string): boolean;
  getAxis(axis: string): number;
  getEdgeLook(): { x: number; y: number };
  getDwell(): { target: Element; progress: number } | null;
  isPointerLockAllowed(): boolean;
  captureKey(): Promise<string | null>;
  rebind(action: string, keys: string[]): string[];
  getKeyLabel(code: string): string;
}

interface FixturePad {
  axes: number[];
  buttons: Array<{ pressed: boolean; value: number }>;
}

/** Runs in the page (page.evaluate serializes callbacks, so no outer variables). */
type FixtureWindow = Window & {
  sdk: { updateConfig(patch: unknown): void; input: FixtureInput };
  pad: FixturePad;
  clicks: number;
};

test.beforeEach(async ({ page }) => {
  await serveFixture(page, FIXTURE);
  await page.waitForFunction(() => "sdk" in window);
});

test.describe("eye-gaze mode", () => {
  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => {
      (window as unknown as FixtureWindow).sdk.updateConfig({
        input: { eyeGazeMode: true, dwellTimeMs: 300 },
      });
    });
  });

  const edgeLook = (): { x: number; y: number } =>
    (window as unknown as FixtureWindow).sdk.input.getEdgeLook();

  test("the pointer turns the camera from the edges of the canvas only", async ({ page }) => {
    expect(
      await page.evaluate(() =>
        (window as unknown as FixtureWindow).sdk.input.isPointerLockAllowed()
      )
    ).toBe(false);

    await page.mouse.move(500, 250);
    expect(await page.evaluate(edgeLook)).toEqual({ x: 0, y: 0 });

    // 50 px from the left edge of a 1000 px canvas: three quarters of full speed, to the left.
    await page.mouse.move(50, 250);
    expect((await page.evaluate(edgeLook)).x).toBeCloseTo(-0.75, 2);

    await page.mouse.move(500, 10);
    expect((await page.evaluate(edgeLook)).y).toBeGreaterThan(0.8);

    // Over a button drawn on the canvas, the camera stays still.
    await page.mouse.move(945, 445);
    expect(await page.evaluate(edgeLook)).toEqual({ x: 0, y: 0 });
  });

  test("resting on a button clicks it once", async ({ page }) => {
    await page.mouse.move(945, 445);
    const dwell = await page.evaluate(() => {
      const state = (window as unknown as FixtureWindow).sdk.input.getDwell();
      return state ? { id: state.target.id, progress: state.progress } : null;
    });
    expect(dwell?.id).toBe("fire");
    expect(dwell?.progress).toBeLessThan(1);

    await expect
      .poll(() => page.evaluate(() => (window as unknown as FixtureWindow).clicks))
      .toBe(1);
    // Small movements on the same button do not click again.
    await page.mouse.move(940, 440);
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => (window as unknown as FixtureWindow).clicks)).toBe(1);
  });

  test("resting on a label switches its option; a text field gets focus", async ({ page }) => {
    await page.mouse.move(60, 545);
    await expect(page.locator("#box")).toBeChecked();
    // Moving from the text to the checkbox inside the same label is not a second visit.
    const box = await page.locator("#box").boundingBox();
    await page.mouse.move(box!.x + 3, box!.y + 3);
    await page.waitForTimeout(700);
    await expect(page.locator("#box")).toBeChecked();

    await page.mouse.move(500, 550);
    await expect(page.locator("#name")).toBeFocused();
  });
});

test("a gamepad drives actions through the browser's Gamepad API", async ({ page }) => {
  const read = await page.evaluate(async () => {
    const { sdk, pad } = window as unknown as FixtureWindow;
    const frame = (): Promise<void> =>
      new Promise((resolve) => {
        setTimeout(resolve, 30);
      });
    sdk.input.defineActions({
      jump: { label: "Jump", defaultKeys: ["Space", "GamepadButton0"] },
      right: {
        label: "Move right",
        defaultKeys: ["KeyD", "GamepadAxis0+"],
        axis: { name: "moveX", value: 1 },
      },
    });
    pad.buttons[0] = { pressed: true, value: 1 };
    pad.axes[0] = 1;
    await frame();
    const down = {
      jump: sdk.input.isTriggered("jump"),
      again: sdk.input.isTriggered("jump"),
      moveX: sdk.input.getAxis("moveX"),
    };
    pad.buttons[0] = { pressed: false, value: 0 };
    pad.axes[0] = 0;
    await frame();
    return { down, up: { jump: sdk.input.isActive("jump"), moveX: sdk.input.getAxis("moveX") } };
  });

  expect(read.down).toEqual({ jump: true, again: false, moveX: 1 });
  expect(read.up).toEqual({ jump: false, moveX: 0 });
});

test.describe("mouse buttons", () => {
  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => {
      const { input } = (window as unknown as FixtureWindow).sdk;
      input.defineActions({
        shoot: { label: "Shoot", defaultKeys: ["MouseButton0"] },
        aim: { label: "Aim", defaultKeys: ["MouseButton2"], supportsToggle: true },
      });
      const log: string[] = [];
      Object.assign(window, { log });
      for (const type of ["click", "contextmenu"]) {
        window.addEventListener(type, (event) => {
          log.push(`${type}${event.defaultPrevented ? " stopped" : ""}`);
        });
      }
    });
  });

  const state = (): { shoot: boolean; aim: boolean } => {
    const { input } = (window as unknown as FixtureWindow).sdk;
    return { shoot: input.isActive("shoot"), aim: input.isActive("aim") };
  };
  const log = (): string[] => (window as unknown as { log: string[] }).log.splice(0);

  test("drive actions, two at a time, and the browser's menu stays closed", async ({ page }) => {
    await page.mouse.move(300, 200);
    await page.mouse.down({ button: "right" });
    expect(await page.evaluate(state)).toEqual({ shoot: false, aim: true });
    // Pressed while the other is held: the browser reports it as a movement only.
    await page.mouse.down({ button: "left" });
    expect(await page.evaluate(state)).toEqual({ shoot: true, aim: true });
    await page.mouse.up({ button: "right" });
    expect(await page.evaluate(state)).toEqual({ shoot: true, aim: false });
    await page.mouse.up({ button: "left" });
    expect(await page.evaluate(state)).toEqual({ shoot: false, aim: false });
    expect(await page.evaluate(log)).toContain("contextmenu stopped");
  });

  test("a click on a button of the page is not a shot", async ({ page }) => {
    await page.mouse.move(945, 445);
    await page.mouse.down();
    expect(await page.evaluate(state)).toEqual({ shoot: false, aim: false });
    await page.mouse.up();
    expect(await page.evaluate(() => (window as unknown as FixtureWindow).clicks)).toBe(1);
  });

  test("can be a toggle, like a key", async ({ page }) => {
    await page.evaluate(() => {
      (window as unknown as FixtureWindow).sdk.updateConfig({
        input: { holdToToggle: { aim: true } },
      });
    });
    await page.mouse.move(300, 200);
    await page.mouse.click(300, 200, { button: "right" });
    expect((await page.evaluate(state)).aim).toBe(true);
    await page.mouse.click(300, 200, { button: "right" });
    expect((await page.evaluate(state)).aim).toBe(false);
  });

  test("can be chosen by the player; a button of the prompt still works", async ({ page }) => {
    type Prompt = FixtureWindow & { answer: Promise<string | null> };
    // Returns once the prompt is open: a click sent meanwhile could come first.
    const ask = (): Promise<void> =>
      page.evaluate(() => {
        const page = window as unknown as Prompt;
        page.answer = page.sdk.input.captureKey();
      });
    const answer = (): Promise<string | null> =>
      page.evaluate(() => (window as unknown as Prompt).answer);

    await ask();
    await page.mouse.click(945, 445);
    expect(await page.evaluate(() => (window as unknown as FixtureWindow).clicks)).toBe(1);
    await page.mouse.click(300, 200, { button: "middle" });
    expect(await answer()).toBe("MouseButton1");

    await page.evaluate(log);
    await ask();
    await page.mouse.click(300, 200);
    expect(await answer()).toBe("MouseButton0");
    // The page never sees the click that answered the prompt.
    expect(await page.evaluate(log)).toEqual([]);

    const label = await page.evaluate(() => {
      const { input } = (window as unknown as FixtureWindow).sdk;
      input.rebind("shoot", ["MouseButton4"]);
      return input.getKeyLabel("MouseButton4");
    });
    expect(label).toBe("Mouse forward button");
  });
});
