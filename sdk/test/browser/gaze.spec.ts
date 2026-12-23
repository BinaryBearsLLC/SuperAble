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

/** Until it is drawn: Firefox sends a move to what was there in the frame before. */
const drawn = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    for (let i = 0; i < 2; i += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
const show = async (page: Page, html: string): Promise<void> => {
  await page.evaluate((body) => {
    document.body.innerHTML = body;
    document.getElementById("canvas-here")?.replaceWith(window.canvas);
  }, html);
  await drawn(page);
};
const pressed = (page: Page): Promise<string> => page.evaluate(() => window.log.join());
const scrolled = (page: Page): Promise<number> => page.evaluate(() => window.scrollY);
/** How far the page is from that place: Firefox stops between two pixels. */
const awayFrom = async (page: Page, place: number): Promise<number> =>
  Math.abs((await scrolled(page)) - place);

test("a page that scrolls does so from its edges, whoever has the overflow", async ({ page }) => {
  for (const css of [
    "",
    "html, body { height: 100% } body { overflow-y: auto }",
    "html, body { height: 100% } body { overflow-x: hidden }",
    "html { overflow-y: scroll }",
  ]) {
    await show(page, `<style>${css}</style>${TALL}${BUTTON}`);
    await page.mouse.move(300, 240);
    expect(await scrolled(page), css).toBeLessThan(1);
    await page.mouse.move(...AT_BUTTON);
    await expect.poll(() => scrolled(page), css).toBeGreaterThan(20);
    await page.mouse.move(300, 5);
    await expect.poll(() => awayFrom(page, 0), css).toBeLessThan(1);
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

    // A menu may be longer than the window: it scrolls to its end, and the page no further.
    await page.evaluate(() => {
      const menu = document.createElement("div");
      menu.style.cssText = "position: absolute; inset: 0 0 auto 0; height: 700px";
      document.body.append(menu);
      window.sdk.input.setMenu(menu);
    });
    await drawn(page);
    await page.mouse.move(300, 475);
    await expect.poll(() => awayFrom(page, 220)).toBeLessThan(1);
    await page.waitForTimeout(200);
    expect(await awayFrom(page, 220)).toBeLessThan(1);
  });

  test("the last control of a list in its pause menu is clicked where it is", async ({ page }) => {
    const rows = Array.from({ length: 10 }, (_, i) => `<button id="r${i}">Row ${i}</button>`);
    await show(
      page,
      `<style>
        ${css}
        #menu { position: absolute; left: 0; top: 0; width: 100%; height: 480px; overflow-y: auto }
        #menu button { display: block; width: 100%; height: 64px }
      </style>
      ${CANVAS}<div id="menu">${rows.join("")}</div>${TALL}`
    );
    await page.evaluate(() => window.sdk.input.setMenu(document.querySelector("#menu")));

    await page.mouse.move(100, 470);
    await expect.poll(() => pressed(page), { timeout: 10_000 }).toBe("r9");
    expect(await scrolled(page)).toBe(0);
  });

  test("a menu in the middle that is taller than the game shows its top and its end", async ({
    page,
  }) => {
    const rows = Array.from({ length: 10 }, (_, i) => `<button id="r${i}">Row ${i}</button>`);
    await show(
      page,
      `<style>
        ${css}
        #overlay { position: absolute; inset: 0 0 auto 0; height: 480px; display: flex;
                   align-items: center; justify-content: center }
        #panel { width: 300px; flex: none }
        #panel button { display: block; width: 100%; height: 70px }
      </style>
      <div style="height: 300px"></div>
      <div style="position: relative">${CANVAS}
        <div id="overlay"><div id="panel">${rows.join("")}</div></div>
      </div>${TALL}`
    );
    await page.evaluate(() => {
      window.sdk.input.setMenu(document.querySelector("#overlay"));
      window.scrollTo(0, 300);
    });

    // The panel begins 110 px above the game, and ends as much below it.
    await page.mouse.move(320, 4);
    await expect.poll(() => pressed(page), { timeout: 10_000 }).toBe("r0");
    expect(await awayFrom(page, 190)).toBeLessThan(1);
    await page.mouse.move(320, 476);
    await expect.poll(() => pressed(page), { timeout: 10_000 }).toBe("r0,r9");
    expect(await awayFrom(page, 410)).toBeLessThan(1);
  });

  test("a menu whose rows go on below its box shows its last one", async ({ page }) => {
    const rows = (from: number, to: number): string =>
      Array.from({ length: to - from }, (_, i) => `<button id="r${from + i}">Row</button>`).join(
        ""
      );
    for (const [name, style, html] of [
      ["#menu", "#menu { position: absolute; inset: 0 }", rows(0, 12)],
      [
        "#menu",
        "#menu { position: absolute; inset: 0 }",
        `<section>${rows(0, 6)}</section><section>${rows(6, 12)}</section>`,
      ],
      ["body", "html, body, #menu { height: 100%; margin: 0 }", rows(0, 12)],
      [
        "#menu",
        "#menu { overflow: hidden } #menu > div { position: absolute; inset: 0 0 auto 0 }",
        `<div>${rows(0, 12)}</div>`,
      ],
    ] as const) {
      const canvas = name === "body" ? "" : CANVAS;
      await show(
        page,
        `<style>${css} ${style} #menu button { display: block; width: 100%; height: 64px }</style>
        ${canvas}<div id="menu">${html}</div>`
      );
      await page.evaluate((selector) => {
        window.log = [];
        window.scrollTo(0, 0);
        window.sdk.input.setMenu(document.querySelector(selector));
      }, name);
      await page.mouse.move(300, 240);
      await page.mouse.move(300, 440);
      await expect.poll(() => pressed(page), { message: style, timeout: 10_000 }).toBe("r11");
      const end = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight
      );
      expect(await awayFrom(page, end), style).toBeLessThan(1.5);
    }
  });

  test("what a menu hides outside of the game does not move the page", async ({ page }) => {
    for (const hidden of [
      '<div style="position: absolute; inset: 0; transform: translateY(-100%)">Credits</div>',
      '<span style="position: absolute; top: -9999px; left: -9999px">For screen readers</span>',
      '<a href="#b" style="position: absolute; top: -40px; left: 0">Skip</a>',
      '<input type="checkbox" style="position: absolute; top: -9999px" />',
    ]) {
      await show(
        page,
        `<style>
          ${css}
          #frame { position: relative; height: 480px; overflow: hidden }
          #menu { position: absolute; inset: 0 }
          #b { position: absolute; left: 0; top: 0; width: 100%; height: 60px }
        </style>
        <div style="height: 900px"></div>
        <div id="frame">${CANVAS}<div id="menu">${hidden}<button id="b">Resume</button></div></div>
        ${TALL}`
      );
      await page.evaluate(() => {
        window.log = [];
        window.sdk.input.setMenu(document.querySelector("#menu"));
        window.scrollTo(0, 900);
      });
      await page.mouse.move(300, 240);
      await page.mouse.move(300, 20);
      await expect.poll(() => pressed(page), hidden).toBe("b");
      expect(await scrolled(page), hidden).toBe(900);
    }
  });

  test("the page stays, whatever element of the menu the game names", async ({ page }) => {
    const options = Array.from(
      { length: 12 },
      (_, i) => `<label><input type="checkbox" class="hidden" />Option ${i}</label>`
    );
    const last = '<button id="last">Resume</button>';
    for (const [layout, menu] of [
      // A wrapper without a size: its content is over the canvas.
      ["#menu > div { position: absolute; inset: 0 0 auto 0; height: 480px }", last],
      // Custom switches: the real checkboxes are hidden, and stand where the list is not.
      [
        `#menu { position: absolute; inset: 0 0 auto 0; height: 480px }
         #menu > div { height: 480px; overflow-y: auto }
         #menu label { display: block; height: 100px }
         .hidden { position: absolute; opacity: 0 }`,
        options.join("") + last,
      ],
    ] as const) {
      await show(
        page,
        `<style>
          ${css} ${layout}
          #last { display: block; width: 100%; height: 60px }
          #menu > div { display: flow-root }
          #menu > div > #last:only-child { margin-top: 420px }
        </style>
        <div style="position: relative">${CANVAS}<div id="menu"><div>${menu}</div></div></div>
        ${TALL}`
      );
      await page.evaluate(() => {
        window.log = [];
        window.sdk.input.setMenu(document.querySelector("#menu"));
      });
      await page.mouse.move(300, 240);
      await page.mouse.move(300, 460);
      await expect.poll(() => pressed(page), { message: layout, timeout: 10_000 }).toBe("last");
      expect(await scrolled(page), layout).toBe(0);
    }
  });

  test("its buttons are clicked in any scrolling box around the game", async ({ page }) => {
    for (const box of [
      "html, body { height: 100%; overflow-x: hidden }",
      "html { height: 100%; overflow: hidden } body { height: 100%; overflow-y: auto }",
      "#root { height: 100vh; overflow-y: auto; position: relative }",
    ]) {
      await show(
        page,
        `<style>${css} ${box}</style><div id="root">${CANVAS}${TALL}${BUTTON}</div>`
      );
      await page.mouse.move(...AT_BUTTON);
      await expect.poll(() => pressed(page), box).toBe("b");
      expect(await page.evaluate(() => window.canvas.getBoundingClientRect().top), box).toBe(0);
      await page.mouse.move(300, 240);
      await page.evaluate(() => (window.log = []));
    }
  });

  test("a long page over a canvas that stays in place scrolls", async ({ page }) => {
    await show(
      page,
      `<style>#game { position: fixed; inset: 0; width: 100%; height: 100% }</style>
      ${CANVAS}<main style="position: relative; height: 1500px">Credits</main>`
    );
    await page.mouse.move(300, 470);
    await expect.poll(() => scrolled(page)).toBeGreaterThan(20);
  });

  test("the page brings the whole game into the window, and stops there", async ({ page }) => {
    const intro = '<div style="height: 600px"></div>';
    await show(page, `<style>${css}</style>${intro}${CANVAS}${TALL}`);
    const look = (): Promise<number> => page.evaluate(() => window.sdk.input.getEdgeLook().y);

    await page.mouse.move(300, 470);
    await expect.poll(() => awayFrom(page, 600), { timeout: 10_000 }).toBeLessThan(1);
    await page.waitForTimeout(300);
    expect(await awayFrom(page, 600)).toBeLessThan(1);
    // The pointer is at the bottom of the canvas now: the camera looks down.
    expect(await look()).toBeLessThan(0);
    await page.mouse.move(300, 5);
    expect(await look()).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    expect(await awayFrom(page, 600)).toBeLessThan(1);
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

test("a list with snap points goes from one to the next, and never back", async ({ page }) => {
  const cards = Array.from({ length: 6 }, (_, i) => `<button id="c${i}">Level ${i}</button>`);
  await show(
    page,
    `<style>
      #list { position: fixed; left: 0; top: 0; width: 300px; height: 400px; overflow-y: auto;
              scroll-snap-type: y mandatory }
      #list button { display: block; width: 280px; height: 200px; margin: 0;
                     scroll-snap-align: start }
    </style>
    <div id="list">${cards.join("")}</div>`
  );
  await page.evaluate(() => {
    const list = document.querySelector("#list")!;
    const stops: { place: number; at: number }[] = [];
    Object.assign(window, { stops });
    list.addEventListener("scroll", () => {
      stops.push({ place: list.scrollTop, at: performance.now() });
    });
  });
  await page.mouse.move(100, 390);
  await expect.poll(() => pressed(page), { timeout: 15_000 }).toBe("c5");
  const stops = await page.evaluate(
    () => (window as unknown as { stops: { place: number; at: number }[] }).stops
  );
  expect(stops.map(({ place }) => place)).toEqual([200, 400, 600, 800]);
  // At the pace of any other list: there is time to look at each of them, and to stop there.
  for (const [index, { at }] of stops.slice(1).entries()) {
    expect(at - stops[index]!.at).toBeGreaterThan(400);
  }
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
