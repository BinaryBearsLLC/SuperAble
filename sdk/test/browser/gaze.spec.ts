import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { IMPORT_MAP, serveFixture } from "./fixture.js";

/**
 * An eye-gaze pointer on pages laid out in different ways: what scrolls when it rests near an
 * edge, and what is clicked. Real layout, overflow rules and shadow trees.
 */

const FIXTURE = `<!doctype html>
<html>
  <head>${IMPORT_MAP}</head>
  <body>
    <script type="module">
      import { SuperAble } from "/superable.js";
      const canvas = document.createElement("canvas");
      canvas.id = "game";
      window.canvas = canvas;
      window.log = [];
      window.sdk = new SuperAble({ renderer: { domElement: canvas }, scene: {}, camera: {} });
      window.sdk.updateConfig({ input: { eyeGazeMode: true, dwellTimeMs: 300 } });
      addEventListener("click", (event) => {
        const button = event.composedPath().find((node) => node instanceof HTMLButtonElement);
        if (button) window.log.push(button.id);
      });
    </script>
  </body>
</html>`;

interface FixtureWindow {
  canvas: HTMLCanvasElement;
  log: string[];
  sdk: {
    input: { setMenu(menu: Element | null): void; getEdgeLook(): { x: number; y: number } };
  };
}

/** For use inside `page.evaluate`, where only `window` is at hand. */
declare const window: Window & FixtureWindow;

/** A button at the bottom of the window (640 x 480). */
const BUTTON = '<button id="b" style="position: absolute; left: 20px; top: 400px">Fire</button>';
const AT_BUTTON = [40, 410] as const;
const TALL = '<div style="height: 1500px"></div>';

test.use({ viewport: { width: 640, height: 480 } });

test.beforeEach(async ({ page }) => {
  await serveFixture(page, FIXTURE);
  await page.waitForFunction(() => "sdk" in window);
});

const show = (page: Page, html: string): Promise<void> =>
  page.evaluate((body) => {
    document.body.innerHTML = body;
    document.getElementById("canvas-here")?.replaceWith(window.canvas);
  }, html);
const pressed = (page: Page): Promise<string> => page.evaluate(() => window.log.join());
const scrolled = (page: Page): Promise<number> => page.evaluate(() => window.scrollY);

test("a page that scrolls does so from its edges, whoever has the overflow", async ({ page }) => {
  for (const css of [
    "",
    "html, body { height: 100% } body { overflow-y: auto }",
    "html, body { height: 100% } body { overflow-x: hidden }",
    "html { overflow-y: scroll }",
  ]) {
    await show(page, `<style>${css}</style>${TALL}${BUTTON}`);
    await page.mouse.move(300, 240);
    expect(await scrolled(page), css).toBe(0);
    await page.mouse.move(...AT_BUTTON);
    await expect.poll(() => scrolled(page), css).toBeGreaterThan(20);
    await page.mouse.move(300, 5);
    await expect.poll(() => scrolled(page), css).toBe(0);
  }
  expect(await pressed(page)).toBe("");
});

test("a page that hides what is below the window stays where it is", async ({ page }) => {
  for (const css of ["body { overflow: hidden }", "html { overflow: hidden }"]) {
    await show(page, `<style>${css}</style>${TALL}${BUTTON}`);
    await page.mouse.move(...AT_BUTTON);
    await expect.poll(() => pressed(page), css).toBe("b");
    expect(await scrolled(page), css).toBe(0);
    await page.mouse.move(300, 240);
    await page.evaluate(() => (window.log = []));
  }
});

test.describe("a game that is part of a longer page", () => {
  const CANVAS = '<canvas id="canvas-here"></canvas>';
  const css = "#game { display: block; width: 100%; height: 480px } body { margin: 0 }";

  test("its buttons over the canvas are clicked, and the game stays in view", async ({ page }) => {
    await show(page, `<style>${css}</style>${CANVAS}${TALL}${BUTTON}`);

    await page.mouse.move(...AT_BUTTON);
    await expect.poll(() => pressed(page)).toBe("b");
    expect(await scrolled(page)).toBe(0);

    // A menu may be longer than the window.
    await page.evaluate(() => window.sdk.input.setMenu(document.body));
    await page.mouse.move(300, 240);
    await page.mouse.move(...AT_BUTTON);
    await expect.poll(() => scrolled(page)).toBeGreaterThan(5);
  });

  test("the page stops when the canvas comes under the pointer", async ({ page }) => {
    const intro = '<div style="height: 600px"></div>';
    await show(page, `<style>${css}</style>${intro}${CANVAS}${TALL}`);

    await page.mouse.move(300, 470);
    await expect
      .poll(() => page.evaluate(() => window.sdk.input.getEdgeLook().y))
      .toBeLessThanOrEqual(0);
    await expect.poll(() => scrolled(page)).toBeGreaterThan(125);
    const place = await scrolled(page);
    await page.waitForTimeout(300);
    expect(await scrolled(page)).toBe(place);
    expect(place).toBeLessThan(200);
    // The pointer is at the top of the canvas now: the camera looks up.
    expect(await page.evaluate(() => window.sdk.input.getEdgeLook().y)).toBeGreaterThan(0);
  });
});

test("a pointer that trembles at the border of the band presses a control once", async ({
  page,
}) => {
  const rows = Array.from({ length: 12 }, (_, i) => `<button id="r${i}">Row ${i}</button>`);
  await show(
    page,
    `<style>
      #list { position: fixed; left: 0; top: 0; width: 300px; height: 400px; overflow-y: auto }
      #list button { display: block; width: 280px; height: 64px; margin: 0; }
    </style>
    <div id="list">${rows.join("")}</div>`
  );
  // The band begins at 320, in the middle of row 5 (290 to 354).
  await page.evaluate(() => {
    document.querySelector("#list")!.scrollTop = 30;
  });

  await page.mouse.move(100, 317);
  await expect.poll(() => pressed(page)).toBe("r5");
  for (let i = 0; i < 4; i += 1) {
    await page.mouse.move(100, 323);
    await page.waitForTimeout(30);
    await page.mouse.move(100, 317);
    await page.waitForTimeout(400);
  }
  expect(await pressed(page)).toBe("r5");
});

test("a dialog of a web component is not scrolled away, and a list in one scrolls", async ({
  page,
}) => {
  await show(page, `${TALL}<x-box><button id="b" slot="">Resume</button></x-box>`);
  await page.evaluate(() => {
    const box = document.querySelector("x-box")!;
    box.attachShadow({ mode: "open" }).innerHTML =
      '<div style="position: fixed; left: 20px; top: 400px"><slot></slot></div>';
  });
  await page.mouse.move(...AT_BUTTON);
  await expect.poll(() => pressed(page)).toBe("b");
  expect(await scrolled(page)).toBe(0);

  await page.evaluate(() => {
    document.body.innerHTML = '<x-list><div style="height: 900px"></div></x-list>';
    document.querySelector("x-list")!.attachShadow({ mode: "open" }).innerHTML =
      '<div id="in" style="height: 300px; overflow-y: auto"><slot></slot></div>';
  });
  await page.mouse.move(100, 295);
  await expect
    .poll(() =>
      page.evaluate(
        () => document.querySelector("x-list")!.shadowRoot!.querySelector("#in")!.scrollTop
      )
    )
    .toBeGreaterThan(20);
});

test("a list whose numbers do not say that it is at its end can be clicked there", async ({
  page,
}) => {
  // The newest line of a chat at the bottom: the place of such a list goes from 0 to below 0.
  const rows = Array.from({ length: 12 }, (_, i) => `<button id="r${i}">Row ${i}</button>`);
  await show(
    page,
    `<style>
      #list { position: fixed; left: 0; top: 0; width: 300px; height: 400px; overflow-y: auto;
              display: flex; flex-direction: column-reverse }
      #list button { flex: none; height: 64px }
    </style>
    <div id="list">${rows.join("")}</div>`
  );
  await page.mouse.move(100, 380);
  await expect.poll(() => pressed(page)).toBe("r0");
});
