import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { IMPORT_MAP, serveFixture } from "./fixture.js";

/**
 * A game's HTML menu worked with a gamepad and with a single switch, in a real browser (focus,
 * layout, native controls): `input.setMenu()`. And sliders and lists under an eye-gaze pointer.
 */

const FIXTURE = `<!doctype html>
<html>
  <head>${IMPORT_MAP}
    <style>
      body { margin: 0; }
      canvas { display: block; width: 100%; height: 200px; }
      :focus { outline: none; }
      :focus-visible { outline: 4px solid rgb(255, 0, 0); }
      #menu > :not([hidden]) { display: block; width: 400px; height: 30px; margin: 10px; }
    </style>
  </head>
  <body>
    <canvas id="game"></canvas>
    <div id="menu" tabindex="-1">
      <button id="resume">Resume</button>
      <button id="gone" hidden>Hidden</button>
      <button id="off" disabled>Disabled</button>
      <label>Volume <input id="volume" type="range" min="0" max="1" step="0.01" value="0.95" /></label>
      <select id="filter" aria-label="Filter"><option>None</option><option disabled>No</option><option>Red</option></select>
      <div role="radiogroup" aria-label="Size">
        <label><input id="small" type="radio" name="size" value="s" /> S</label>
        <label><input id="medium" type="radio" name="size" value="m" checked /> M</label>
        <label><input id="large" type="radio" name="size" value="l" /> L</label>
      </div>
      <input id="name" type="text" aria-label="Name" />
      <details><summary id="more">More</summary><button id="inside">Inside</button></details>
      <label><input id="captions" type="checkbox" role="switch" /> Captions</label>
    </div>
    <button id="outside">Outside the menu</button>
    <script type="module">
      import { SuperAble } from "/superable.js";
      window.log = [];
      const note = (event) => window.log.push(event.type + ":" + event.target.id);
      for (const type of ["click", "change"]) document.addEventListener(type, note);
      const pad = {
        connected: true,
        mapping: "standard",
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      };
      window.pad = pad;
      navigator.getGamepads = () => [pad];
      window.sdk = new SuperAble();
      sdk.attach({ renderer: { domElement: document.getElementById("game") } });
      sdk.input.defineActions({
        jump: { label: "Jump", defaultKeys: ["Space", "GamepadButton0"] },
        duck: { label: "Duck", defaultKeys: ["KeyC", "GamepadButton13"] },
      });
    </script>
  </body>
</html>`;

interface FixtureWindow {
  sdk: {
    updateConfig(patch: unknown): void;
    input: {
      defineActions(actions: unknown): void;
      setMenu(menu: Element | null): void;
      setEnabled(enabled: boolean): void;
      isTriggered(action: string): boolean;
      getDwell(): object | null;
      getMenuScan(): { target: Element; progress: number } | null;
      getOnScreenActions(): { actions: unknown[]; scanIndex: number } | null;
      captureKey(): Promise<string | null>;
    };
  };
  pad: { axes: number[]; buttons: Array<{ pressed: boolean; value: number }> };
  log: string[];
}

/** For use inside `page.evaluate`, where only `window` is at hand. */
declare const window: Window & FixtureWindow;

const openMenu = (page: Page): Promise<void> =>
  page.evaluate(() => {
    window.sdk.input.setMenu(document.getElementById("menu"));
  });

const focused = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => document.activeElement?.id);

/** Until the focus is there (checked every frame: the scan does not wait). */
const reaches = async (page: Page, id: string): Promise<void> => {
  await page.waitForFunction((wanted) => document.activeElement?.id === wanted, id);
};

const log = (page: Page): Promise<string[]> => page.evaluate(() => window.log.splice(0));

const BUTTONS = { press: 0, up: 12, down: 13, left: 14, right: 15 } as const;

/** Presses and lets go of a gamepad button, each long enough for a frame to see it. */
async function tap(page: Page, button: keyof typeof BUTTONS): Promise<void> {
  await page.evaluate(async (index) => {
    const frames = async (): Promise<void> => {
      for (let i = 0; i < 2; i += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    };
    window.pad.buttons[index] = { pressed: true, value: 1 };
    await frames();
    window.pad.buttons[index] = { pressed: false, value: 0 };
    await frames();
  }, BUTTONS[button]);
}

test.beforeEach(async ({ page }) => {
  await serveFixture(page, FIXTURE);
  await page.waitForFunction(() => "sdk" in window);
});

/** A right-to-left menu with a custom slider that goes up and down with these keys. */
const addSlider = (page: Page, up: string, down: string): Promise<void> =>
  page.evaluate(
    (keys) => {
      document.getElementById("root")?.remove();
      document.body.insertAdjacentHTML(
        "beforeend",
        `<div id="root" dir="rtl"><div id="custom" role="slider" tabindex="0" aria-valuemin="0"
          aria-valuemax="100" aria-valuenow="90">Volume</div></div>`
      );
      const slider = document.getElementById("custom")!;
      slider.addEventListener("keydown", ({ key }) => {
        const step = keys.up.includes(key) ? 10 : keys.down.includes(key) ? -10 : 0;
        const value = Number(slider.getAttribute("aria-valuenow")) + step;
        slider.setAttribute("aria-valuenow", String(Math.min(100, Math.max(0, value))));
      });
      window.sdk.input.setMenu(document.getElementById("root"));
    },
    { up: up.split(" "), down: down.split(" ") }
  );

/** Two screens in one menu element: pressing the button of the first shows the second. */
const openTwoScreens = (page: Page): Promise<void> =>
  page.evaluate(() => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<div id="root">
        <div id="title"><button id="play">Play</button><button id="erase">New game</button></div>
        <div id="sure" hidden><button id="yes">Yes</button><button id="no">No</button></div>
      </div>`
    );
    document.getElementById("erase")!.addEventListener("click", () => {
      document.getElementById("title")!.hidden = true;
      document.getElementById("sure")!.hidden = false;
    });
    window.sdk.input.setMenu(document.getElementById("root"));
  });

/** Counts the arrow keys that reach a control of the game's own making. */
const addTabs = (page: Page): Promise<void> =>
  page.evaluate(() => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<div id="tabs"><button role="tab" id="tab" aria-selected="true">Sound</button></div>`
    );
    document.getElementById("tab")!.addEventListener("keydown", (event) => {
      window.log.push(`key:${event.key}`);
    });
    window.sdk.input.setMenu(document.getElementById("tabs"));
  });

test.describe("with a gamepad", () => {
  test("a button hidden by its own press is not pressed again", async ({ page }) => {
    await openTwoScreens(page);
    await page.locator("#erase").focus();
    await tap(page, "press");
    expect(await log(page)).toEqual(["click:erase"]);

    await tap(page, "press");
    await reaches(page, "yes");
    expect(await log(page)).toEqual([]);
    await tap(page, "press");
    expect(await log(page)).toEqual(["click:yes"]);
  });

  test("the arrow keys sent to a custom control are not keys of the player", async ({ page }) => {
    await page.evaluate(() => {
      window.sdk.input.defineActions({ dash: { label: "Dash", defaultKeys: ["ArrowRight"] } });
    });
    await addTabs(page);
    await page.locator("#tab").focus();

    await tap(page, "right");

    expect(await log(page)).toEqual(["key:ArrowRight"]);
    expect(await page.evaluate(() => window.sdk.input.isTriggered("dash"))).toBe(false);
  });

  test("a number field gets the keys that it has: up and down", async ({ page }) => {
    await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div id="root"><div id="lives" role="spinbutton" tabindex="0">3</div></div>'
      );
      const field = document.getElementById("lives")!;
      field.addEventListener("keydown", (event) => window.log.push(event.key));
      window.sdk.input.setMenu(document.getElementById("root"));
      field.focus();
    });
    await tap(page, "right");
    await tap(page, "left");
    expect(await log(page)).toEqual(["ArrowUp", "ArrowDown"]);
  });

  test("left and right are what the player sees in a right-to-left language", async ({ page }) => {
    await page.evaluate(() => {
      document.getElementById("menu")!.dir = "rtl";
    });
    await openMenu(page);
    const volume = page.locator("#volume");
    await volume.focus();
    await tap(page, "right");
    await expect(volume).toHaveValue("0.85");
    await tap(page, "left");
    await expect(volume).toHaveValue("0.95");
    // This is how an upright slider is written, in any language: up is more, and right too.
    await volume.evaluate((slider) => {
      slider.style.cssText = "writing-mode: vertical-lr; direction: rtl; height: 200px";
    });
    await tap(page, "left");
    await expect(volume).toHaveValue("0.85");

    // A custom control knows itself where its left is: it gets the key that a keyboard sends.
    await addSlider(page, "ArrowRight", "ArrowLeft");
    await page.locator("#custom").focus();
    await tap(page, "left");
    await expect(page.locator("#custom")).toHaveAttribute("aria-valuenow", "80");
  });

  test("a row of names in several scripts is walked in one direction", async ({ page }) => {
    await page.evaluate(() => {
      const names = ["נועה", "Mario", "ليلى", "Zoe"];
      const buttons = names.map((name, i) => `<button id="n${i}" dir="auto">${name}</button>`);
      document.body.insertAdjacentHTML("beforeend", `<div id="root">${buttons.join("")}</div>`);
      window.sdk.input.setMenu(document.getElementById("root"));
    });
    await page.locator("#n0").focus();
    for (const id of ["n1", "n2", "n3"]) {
      await tap(page, "right");
      expect(await focused(page)).toBe(id);
    }
  });

  test("the D-pad visits the controls in order, as the Tab key does", async ({ page }) => {
    // Without a menu, the buttons are the game's.
    await tap(page, "down");
    expect(await focused(page)).toBe("");
    await openMenu(page);

    const visited: Array<string | undefined> = [];
    for (let i = 0; i < 7; i += 1) {
      await tap(page, "down");
      visited.push(await focused(page));
    }
    // One stop for the radio buttons; nothing hidden, disabled, folded away, or to type in.
    const order = ["resume", "volume", "filter", "medium", "more", "captions"];
    expect(visited).toEqual([...order, "resume"]);

    await tap(page, "up");
    expect(await focused(page)).toBe("captions");
  });

  test("the focus ring shows, also after a click with the mouse", async ({ page }) => {
    await openMenu(page);
    await page.mouse.click(200, 225);
    await tap(page, "down");

    expect(await focused(page)).toBe("volume");
    const outline = await page
      .locator("#volume")
      .evaluate((element) => getComputedStyle(element).outlineColor);
    expect(outline).toBe("rgb(255, 0, 0)");
  });

  test("the bottom button presses; left and right change values", async ({ page }) => {
    await openMenu(page);
    await page.locator("#resume").focus();
    await tap(page, "press");
    expect(await log(page)).toEqual(["click:resume"]);

    await page.locator("#volume").focus();
    await tap(page, "left");
    await expect(page.locator("#volume")).toHaveValue("0.85");
    await tap(page, "right");
    await tap(page, "right");
    await tap(page, "right");
    await expect(page.locator("#volume")).toHaveValue("1");
    expect(await log(page)).toEqual(["change:volume", "change:volume", "change:volume"]);

    await page.locator("#filter").focus();
    await tap(page, "right");
    await expect(page.locator("#filter")).toHaveValue("Red");

    await page.locator("#medium").focus();
    await tap(page, "right");
    await expect(page.locator("#large")).toBeChecked();
    expect(await focused(page)).toBe("large");

    await page.locator("#captions").focus();
    await tap(page, "press");
    await expect(page.locator("#captions")).toBeChecked();
  });

  test("the game's own actions wait until the menu closes", async ({ page }) => {
    // Many games switch input off behind a menu: the menu still answers.
    await page.evaluate(() => {
      window.sdk.input.setEnabled(false);
    });
    await openMenu(page);
    await tap(page, "down");
    expect(await focused(page)).toBe("resume");

    // The press that closes the menu is not a jump.
    const jumped = await page.evaluate(async () => {
      const { sdk, pad } = window;
      const frame = (): Promise<unknown> =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      document.getElementById("resume")!.addEventListener("click", () => {
        sdk.input.setMenu(null);
        sdk.input.setEnabled(true);
      });
      const seen: boolean[] = [];
      for (const pressed of [true, true, false, true]) {
        pad.buttons[0] = { pressed, value: pressed ? 1 : 0 };
        await frame();
        await frame();
        seen.push(sdk.input.isTriggered("jump"));
      }
      return seen;
    });
    expect(jumped).toEqual([false, false, false, true]);
  });

  test("the stick moves too, one control at a time, and repeats while it is held", async ({
    page,
  }) => {
    await openMenu(page);
    await page.locator("#resume").focus();
    await page.evaluate(() => {
      // Down, not quite straight: the volume must not change on the way.
      window.pad.axes = [0.6, 0.8, 0, 0];
    });
    await reaches(page, "volume");
    await reaches(page, "captions");
    await page.evaluate(() => {
      window.pad.axes = [0, 0, 0, 0];
    });
    await expect(page.locator("#volume")).toHaveValue("0.95");
  });
});

test.describe("with one switch", () => {
  test("a button hidden by its own press is no longer lit", async ({ page }) => {
    await page.evaluate(() => {
      window.sdk.updateConfig({ input: { oneSwitchEnabled: true, oneSwitchIntervalMs: 1000 } });
    });
    await openTwoScreens(page);
    await reaches(page, "erase");
    await page.keyboard.press("Space");
    await reaches(page, "yes");

    expect(await page.evaluate(() => window.sdk.input.getMenuScan()?.target.id)).toBe("yes");
    await page.keyboard.press("Space");
    expect(await log(page)).toEqual(["click:erase", "click:yes"]);
  });

  test("an arrow key as the switch works a custom control once per press", async ({ page }) => {
    await page.evaluate(() => {
      window.sdk.updateConfig({ input: { oneSwitchEnabled: true, switchKeys: ["ArrowRight"] } });
    });
    await addTabs(page);
    await reaches(page, "tab");

    await page.keyboard.press("ArrowRight");

    expect(await log(page)).toEqual(["key:ArrowRight"]);
  });

  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => {
      window.sdk.updateConfig({ input: { oneSwitchEnabled: true, oneSwitchIntervalMs: 500 } });
    });
  });

  test("the controls light up one after the other, and the switch presses the lit one", async ({
    page,
  }) => {
    await openMenu(page);
    await reaches(page, "resume");
    const scan = await page.evaluate(() => {
      const state = window.sdk.input.getMenuScan();
      return { id: state?.target.id, offered: window.sdk.input.getOnScreenActions() };
    });
    // The menu is what the switch works on now, not the game's actions.
    expect(scan).toMatchObject({ id: "resume", offered: { actions: [], scanIndex: -1 } });

    await reaches(page, "captions");
    await page.keyboard.press("Space");
    // Once: the browser itself must not press the focused control as well.
    await expect(page.locator("#captions")).toBeChecked();
    expect(await log(page)).toEqual(["click:captions", "change:captions"]);
  });

  test("a slider turns round at its end, and goes up again when the scan comes back", async ({
    page,
  }) => {
    await page.evaluate(() => {
      window.sdk.updateConfig({ input: { oneSwitchIntervalMs: 5000 } });
    });
    await openMenu(page);
    const volume = page.locator("#volume");
    await volume.evaluate((slider: HTMLInputElement) => {
      slider.value = "0.9";
    });
    await volume.focus();
    for (const value of ["1", "0.9", "0.8", "0.7"]) {
      await page.keyboard.press("Space");
      await expect(volume).toHaveValue(value);
    }

    // The game draws its menu again after a change: still the same slider, going down.
    await volume.evaluate((slider) => slider.replaceWith(slider.cloneNode(true)));
    await reaches(page, "volume");
    await page.keyboard.press("Space");
    await expect(volume).toHaveValue("0.6");

    // On to another control and back. Until the scan is there, not only the focus: it looks once
    // in every frame.
    const isLit = (id: string): Promise<unknown> =>
      page.waitForFunction((wanted) => window.sdk.input.getMenuScan()?.target.id === wanted, id);
    await page.locator("#filter").focus();
    await isLit("filter");
    await volume.focus();
    await isLit("volume");
    await page.keyboard.press("Space");
    await expect(volume).toHaveValue("0.7");
  });

  test("a slider reaches every value in a game that names its menu again", async ({ page }) => {
    await page.evaluate(() => {
      window.sdk.updateConfig({ input: { oneSwitchIntervalMs: 800 } });
    });
    const press = async (): Promise<string> => {
      await page.waitForFunction(
        () => window.sdk.input.getMenuScan()?.target.getAttribute("type") === "range"
      );
      await page.keyboard.press("Space");
      return page.locator("#root input").inputValue();
    };
    for (const way of ["the same element", "a new one", "a new one, at the next frame"]) {
      // Later than a menu that is drawn again.
      await page.waitForTimeout(1000);
      await page.evaluate((how) => {
        document.getElementById("root")?.remove();
        const draw = (value: string): void => {
          const root = document.createElement("div");
          root.id = "root";
          root.innerHTML = `<button>Back</button><input type="range" value="${value}" />
            <button>Reset</button>`;
          document.getElementById("root")?.remove();
          document.body.append(root);
          root.addEventListener("input", (event) => {
            const now = (event.target as HTMLInputElement).value;
            window.sdk.input.setMenu(null);
            if (how === "the same element") {
              window.sdk.input.setMenu(root);
            } else if (how === "a new one") {
              draw(now);
            } else {
              requestAnimationFrame(() => {
                draw(now);
              });
            }
          });
          window.sdk.input.setMenu(root);
        };
        draw("80");
      }, way);
      const values: string[] = [];
      for (let i = 0; i < 6; i += 1) {
        values.push(await press());
      }
      expect(values, way).toEqual(["90", "100", "90", "80", "70", "60"]);
    }
    // Another screen, right after a change: from its first control.
    await press();
    await page.waitForTimeout(100);
    await openMenu(page);
    await page.waitForFunction(() => window.sdk.input.getMenuScan() !== null);
    expect(await focused(page)).toBe("resume");
  });

  test("a slider of any length reaches both its ends", async ({ page }) => {
    const seen = await page.evaluate(async () => {
      const slider = document.getElementById("volume") as HTMLInputElement;
      const result: Record<string, string> = {};
      for (const [min, max, step] of [
        [0, 5, ""],
        [1, 6, ""],
        [0, 4, ""],
        [1, 3, ""],
        [0, 15, ""],
        [5, 8, "2"],
        [0, 10, "3"],
        [0, 1, "0.05"],
        [0, 1, "any"],
      ] as const) {
        slider.min = String(min);
        slider.max = String(max);
        slider.step = step;
        slider.value = String(min);
        const values = [slider.value];
        for (let i = 0; i < 24; i += 1) {
          slider.focus();
          window.sdk.input.setMenu(document.getElementById("menu"));
          while (window.sdk.input.getMenuScan()?.target !== slider) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
          const init = { key: " ", code: "Space", bubbles: true, cancelable: true };
          slider.dispatchEvent(new KeyboardEvent("keydown", init));
          slider.dispatchEvent(new KeyboardEvent("keyup", init));
          values.push(slider.value);
        }
        const numbers = values.map(Number);
        const top = Math.max(...numbers);
        const isBack = numbers.indexOf(Math.min(...numbers), numbers.indexOf(top)) > 0;
        result[`${min} to ${max}, step ${step}`] = `${top}${isBack ? " and back" : ""}`;
        window.sdk.input.setMenu(null);
      }
      return result;
    });
    expect(seen).toEqual({
      "0 to 5, step ": "5 and back",
      "1 to 6, step ": "6 and back",
      "0 to 4, step ": "4 and back",
      "1 to 3, step ": "3 and back",
      "0 to 15, step ": "15 and back",
      "5 to 8, step 2": "7 and back",
      "0 to 10, step 3": "9 and back",
      "0 to 1, step 0.05": "1 and back",
      "0 to 1, step any": "1 and back",
    });
  });

  test("a question about the change that was just made starts at its first answer", async ({
    page,
  }) => {
    await page.evaluate(() => {
      window.sdk.updateConfig({ input: { oneSwitchIntervalMs: 3000 } });
      document.body.insertAdjacentHTML(
        "beforeend",
        `<div id="root"><button>Back</button><select id="size"><option>Low<option>High</select>
          <button>Reset</button></div>
        <div id="keep"><button id="yes">Keep</button><button id="no">Revert</button></div>`
      );
      document.getElementById("size")!.addEventListener("change", () => {
        window.sdk.input.setMenu(document.getElementById("keep"));
      });
      window.sdk.input.setMenu(document.getElementById("root"));
    });
    await page.locator("#size").focus();
    await page.waitForFunction(() => window.sdk.input.getMenuScan()?.target.id === "size");
    await page.keyboard.press("Space");
    const first = await page.waitForFunction(() => {
      const { id } = window.sdk.input.getMenuScan()?.target ?? { id: "" };
      return id !== "size" && id;
    });
    expect(await first.jsonValue()).toBe("yes");
    await page.keyboard.press("Space");
    expect(await log(page)).toEqual(["change:size", "click:yes"]);
  });

  test("a custom slider reaches every value in a right-to-left language", async ({ page }) => {
    await page.evaluate(() => {
      window.sdk.updateConfig({ input: { oneSwitchIntervalMs: 5000 } });
    });
    for (const [up, down] of [
      // The keys of the ARIA guide, mirrored as Radix UI and others do.
      ["ArrowUp ArrowLeft", "ArrowDown ArrowRight"],
      // A simple one.
      ["ArrowRight", "ArrowLeft"],
    ] as const) {
      // Later than a menu that is drawn again.
      await page.waitForTimeout(1000);
      await addSlider(page, up, down);
      const slider = page.locator("#custom");
      await slider.focus();
      for (const value of ["100", "90", "80", "70"]) {
        await page.keyboard.press("Space");
        await expect(slider, up).toHaveAttribute("aria-valuenow", value);
      }
    }
  });

  test("a press on a list goes one step on, then starts over", async ({ page }) => {
    await page.evaluate(() => {
      window.sdk.updateConfig({ input: { oneSwitchIntervalMs: 5000 } });
    });
    await openMenu(page);
    await page.locator("#filter").focus();
    await page.keyboard.press("Space");
    await expect(page.locator("#filter")).toHaveValue("Red");
    await page.keyboard.press("Space");
    await expect(page.locator("#filter")).toHaveValue("None");

    await page.locator("#large").check();
    await page.keyboard.press("Space");
    await expect(page.locator("#small")).toBeChecked();
  });

  test("a click next to the controls is a switch press", async ({ page }) => {
    await page.evaluate(() => {
      window.sdk.updateConfig({ input: { oneSwitchIntervalMs: 5000 } });
    });
    await openMenu(page);
    await reaches(page, "resume");

    await page.mouse.click(1000, 500);
    expect(await log(page)).toContain("click:resume");
    // The click took the focus away: it comes back to the lit control.
    await reaches(page, "resume");
  });

  test("goes on when the game draws its menu again", async ({ page }) => {
    await openMenu(page);
    await reaches(page, "filter");
    await page.evaluate(() => {
      const menu = document.getElementById("menu")!;
      menu.innerHTML = String(menu.innerHTML);
    });

    await reaches(page, "more");
  });

  test("stands still while the player picks a new key", async ({ page }) => {
    await openMenu(page);
    await reaches(page, "filter");
    const captured = page.evaluate(() => window.sdk.input.captureKey());
    await page.waitForTimeout(1200);
    expect(await focused(page)).toBe("filter");

    await page.keyboard.press("KeyJ");
    expect(await captured).toBe("KeyJ");
    await reaches(page, "medium");
  });

  for (const [name, press] of [
    ["key", (page: Page) => page.keyboard.press("Space")],
    // Next to the controls.
    ["click", (page: Page) => page.mouse.click(5, 400)],
  ] as const) {
    test(`the switch leaves the "press a key" prompt (${name})`, async ({ page }) => {
      await openMenu(page);
      await reaches(page, "filter");
      const captured = page.evaluate(() => window.sdk.input.captureKey());
      await page.waitForTimeout(100);
      await press(page);
      expect(await captured).toBeNull();

      // Another key of a helper is still the new key, and the scan goes on after the prompt.
      const again = page.evaluate(() => window.sdk.input.captureKey());
      await page.waitForTimeout(100);
      await page.keyboard.press("KeyJ");
      expect(await again).toBe("KeyJ");
      await reaches(page, "medium");
    });
  }

  test("closing the menu gives the switch back to the game", async ({ page }) => {
    await openMenu(page);
    await reaches(page, "volume");
    await page.evaluate(() => {
      window.sdk.input.setMenu(null);
    });

    expect(await page.evaluate(() => window.sdk.input.getMenuScan())).toBeNull();
    const offered = await page.evaluate(() => window.sdk.input.getOnScreenActions());
    expect(offered).toMatchObject({ scanIndex: 0 });
    await page.waitForTimeout(1200);
    expect(await focused(page)).toBe("volume");
  });
});

test("a held Enter presses a button of the menu once, and still writes lines of text", async ({
  page,
}) => {
  await openTwoScreens(page);
  await page.evaluate(() => {
    document.getElementById("erase")!.addEventListener("click", () => {
      document.getElementById("yes")!.focus();
    });
    document.getElementById("root")!.insertAdjacentHTML("beforeend", "<textarea></textarea>");
  });
  await page.locator("#erase").focus();
  // Playwright repeats a key that is pressed again before it is let go.
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.down("Enter");
  }
  await page.keyboard.up("Enter");
  expect(await focused(page)).toBe("yes");
  expect(await log(page)).toEqual(["click:erase"]);

  await page.locator("textarea").focus();
  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.down("Enter");
  }
  await page.keyboard.up("Enter");
  await expect(page.locator("textarea")).toHaveValue("\n\n\n");
});

test("a held Enter that closes the menu does not open it again", async ({ page }) => {
  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<button id="gear">Settings</button><dialog><button id="close">Close</button></dialog>`
    );
    const dialog = document.querySelector("dialog")!;
    document.getElementById("gear")!.addEventListener("click", () => {
      dialog.showModal();
      window.sdk.input.setMenu(dialog);
    });
    // The browser gives the focus back to the button that opened it.
    document.getElementById("close")!.addEventListener("click", () => {
      dialog.close();
      window.sdk.input.setMenu(null);
    });
  });
  await page.locator("#gear").focus();
  await page.keyboard.press("Enter");
  await log(page);
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.down("Enter");
  }
  await page.keyboard.up("Enter");
  expect(await log(page)).toEqual(["click:close"]);
  expect(await focused(page)).toBe("gear");

  // The next press is a new one.
  await page.keyboard.press("Enter");
  expect(await log(page)).toEqual(["click:gear"]);

  // Enter in a text field closes a dialog too.
  await page.evaluate(() => {
    const dialog = document.querySelector("dialog")!;
    dialog.innerHTML = `<form method="dialog"><input id="player" /></form>`;
    dialog.addEventListener("close", () => {
      // Chromium sends it with the next frame: it may still be about the time before.
      if (!dialog.open) {
        window.sdk.input.setMenu(null);
      }
    });
  });
  await page.locator("#player").focus();
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.down("Enter");
  }
  await page.keyboard.up("Enter");
  expect(await log(page)).not.toContain("click:gear");
  expect(await page.evaluate(() => document.querySelector("dialog")!.open)).toBe(false);
});

test.describe("with an eye-gaze pointer", () => {
  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => {
      window.sdk.updateConfig({ input: { eyeGazeMode: true, dwellTimeMs: 300 } });
    });
  });

  test("a slider goes where the pointer rests, again and again", async ({ page }) => {
    const box = (await page.locator("#volume").boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    // Browsers place the pointer up to a pixel apart.
    await expect(page.locator("#volume")).toHaveValue(/^0\.(49|5|51)$/);

    await page.mouse.move(box.x + 1, y);
    await expect(page.locator("#volume")).toHaveValue("0");
    await page.mouse.move(box.x + box.width - 1, y);
    await expect(page.locator("#volume")).toHaveValue("1");
    expect(await log(page)).toEqual(["change:volume", "change:volume", "change:volume"]);
  });

  test("an upright slider goes where the pointer rests, too", async ({ page }) => {
    const volume = page.locator("#volume");
    await volume.evaluate((slider) => {
      slider.style.cssText =
        "writing-mode: vertical-lr; direction: rtl; width: 30px; height: 200px";
    });
    const box = (await volume.boundingBox())!;
    const x = box.x + box.width / 2;
    for (const [y, value] of [
      [box.y + 1, "1"],
      [box.y + box.height - 1, "0"],
    ] as const) {
      await page.mouse.move(x, y);
      await expect(volume).toHaveValue(value);
    }
  });

  test("a list goes to its next choice", async ({ page }) => {
    const box = (await page.locator("#filter").boundingBox())!;
    await page.mouse.move(box.x + 50, box.y + 10);
    await expect(page.locator("#filter")).toHaveValue("Red");
    await page.waitForTimeout(600);
    await expect(page.locator("#filter")).toHaveValue("Red");
  });

  test("a long list scrolls from its edges, and nothing is pressed on the way", async ({
    page,
  }) => {
    // A settings screen with a smooth list of twelve rows, a "Close" that sticks to its bottom.
    await page.evaluate(() => {
      const row = (index: number) => `<button id="row${index}" class="row">Row ${index}</button>`;
      document.body.innerHTML = `
        <style>
          #list { position: fixed; inset: 40px auto auto 40px; width: 300px; height: 400px;
                  overflow-y: auto; scroll-behavior: smooth; }
          .row, #close { display: block; width: 280px; height: 60px; margin: 0 0 10px; }
          #close { position: sticky; bottom: 0; width: 100px; height: 80px; }
        </style>
        <div id="list">${Array.from({ length: 12 }, (_, i) => row(i)).join("")}
          <button id="close">Close</button></div>`;
    });
    const top = () => page.evaluate(() => document.querySelector("#list")!.scrollTop);
    const pressed = () => page.evaluate(() => window.log.join());

    // The middle: no scrolling, the row is pressed.
    await page.mouse.move(250, 210);
    await expect.poll(pressed).toBe("click:row2");
    expect(await top()).toBe(0);

    // The bottom edge, beside "Close": down to the end, where the last row can be pressed.
    await page.mouse.move(250, 435);
    await expect.poll(top, { timeout: 10_000 }).toBeGreaterThan(200);
    expect(await page.evaluate(() => window.sdk.input.getDwell())).toBeNull();
    expect(await pressed()).toBe("click:row2");
    const end = await page.evaluate(() => {
      const list = document.querySelector("#list")!;
      return list.scrollHeight - list.clientHeight;
    });
    await expect.poll(top, { timeout: 10_000 }).toBeGreaterThan(end - 2);

    // Half way up again: "Close" does not move with the list, so it is pressed, not scrolled.
    await page.mouse.move(250, 45);
    await expect.poll(top, { timeout: 10_000 }).toBeLessThan(end - 100);
    await page.mouse.move(90, 420);
    const before = await top();
    await expect.poll(pressed).toBe("click:row2,click:close");
    expect(await top()).toBe(before);
  });
});
