import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

/**
 * Tests of the hostile demo, which uses "superable" exactly like a third-party game: its
 * settings screen, captions and radar are its own, built only on SuperAble's public API.
 * They catch integration breakage: broken package exports, runtime errors, settings that
 * do not reach the game or do not persist.
 */

/** Visible text smaller than `minPx` (CSS px), as "font-size: text" lines. */
async function textSmallerThan(page: Page, minPx: number): Promise<string[]> {
  return page.evaluate((min) => {
    const small: string[] = [];
    for (const element of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      const text = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent?.trim() ?? "")
        .join(" ")
        .trim();
      if (!text || element.getClientRects().length === 0) {
        continue;
      }
      const size = Number.parseFloat(getComputedStyle(element).fontSize);
      if (size < min) {
        small.push(`${size}px: ${text.slice(0, 40)}`);
      }
    }
    return small;
  }, minPx);
}

/** Opens the settings screen, with every group unfolded. */
async function openSettings(page: Page): Promise<void> {
  await page.getByRole("button", { name: /accessibility settings/i }).click();
  await expect(page.getByRole("tabpanel", { name: "Accessibility" })).toBeVisible();
  await page.evaluate(() => {
    for (const group of document.querySelectorAll<HTMLDetailsElement>(".settings-group")) {
      group.open = true;
    }
  });
}

test("loads without errors or Three.js deprecation warnings", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    // Three.js prefixes its warnings (deprecated or removed APIs) with "THREE.".
    if (message.type() === "error" || message.text().startsWith("THREE.")) {
      problems.push(message.text());
    }
  });

  await page.goto("/");

  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: /accessibility settings/i })).toBeVisible();
  // Let a few frames render: some warnings only show on the first render.
  await page.waitForTimeout(500);
  expect(problems).toEqual([]);
});

test("no text is smaller than 20px (XAG 101: 18px tall on PC)", async ({ page }) => {
  await page.goto("/");
  for (const tab of ["Problems", "Accessibility", "Integration"]) {
    await page.getByRole("tab", { name: tab }).click();
    await page.evaluate(() => {
      for (const details of Array.from(document.querySelectorAll("details"))) {
        details.open = true;
      }
    });
    expect(await textSmallerThan(page, 20), `${tab} tab`).toEqual([]);
  }

  await page.getByRole("tab", { name: "Accessibility" }).click();
  await page.getByRole("switch", { name: "No sound" }).check();
  await page.keyboard.press("KeyB");
  await expect(page.locator("#cue-layer .caption")).toHaveCount(1);
  expect(await textSmallerThan(page, 20), "captions and markers").toEqual([]);

  // The in-game controls bar, as shown while playing (pointer lock cannot run headless).
  await page.evaluate(() => document.body.classList.add("is-playing"));
  await expect(page.locator("#hud")).toBeVisible();
  expect(await textSmallerThan(page, 20), "in-game controls").toEqual([]);
});

test.describe("the game's accessibility settings", () => {
  test("Alt+A opens them, on the first control a player can change", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("canvas")).toBeVisible();

    await page.keyboard.press("Alt+KeyA");

    await expect(page.getByRole("tab", { name: "Accessibility" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(page.getByRole("switch", { name: "One hand" })).toBeFocused();
  });

  test("Alt+A follows the keyboard layout (the key labelled A on AZERTY too)", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("canvas")).toBeVisible();
    const accessibilityTab = page.getByRole("tab", { name: "Accessibility" });
    const press = (key: string, code: string): Promise<void> =>
      page.evaluate(
        ([k, c]) => {
          window.dispatchEvent(
            new KeyboardEvent("keydown", { key: k, code: c, altKey: true, bubbles: true })
          );
        },
        [key, code]
      );

    // AZERTY: the key in the QWERTY "A" position types "q".
    await press("q", "KeyA");
    await expect(accessibilityTab).toHaveAttribute("aria-selected", "false");
    // AZERTY: the key labelled A sits in the QWERTY "Q" position.
    await press("a", "KeyQ");
    await expect(accessibilityTab).toHaveAttribute("aria-selected", "true");
  });

  test("Alt+A brings back a hidden panel", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Hide panel" }).click();
    await expect(page.locator("#panel")).toBeHidden();

    await page.keyboard.press("Alt+KeyA");

    await expect(page.locator("#panel")).toBeVisible();
    await expect(page.getByRole("switch", { name: "One hand" })).toBeFocused();
  });

  test("survive a reload and reach the game's text", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);
    await page.getByRole("switch", { name: "Low vision" }).check();

    await page.reload();
    await openSettings(page);

    await expect(page.getByRole("switch", { name: "Low vision" })).toBeChecked();
    // The preset sets the text size and the readable font; the game applies them.
    await expect(
      page.getByRole("group", { name: "Text size" }).getByRole("radio", { name: "150%" })
    ).toBeChecked();
    await expect(page.getByRole("switch", { name: "Readable font" })).toBeChecked();
    await expect(page.locator("body")).toHaveClass(/readable-font/);
    const rootFontSize = await page.evaluate(() =>
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
    );
    expect(rootFontSize).toBe(24);
  });

  test("every preset can be turned on, and sets the options it stands for", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);
    for (const name of ["One hand", "Low vision", "Photosensitivity", "No sound"]) {
      await expect(page.getByRole("switch", { name, exact: true })).toBeEnabled();
    }

    await page.getByRole("switch", { name: "Photosensitivity" }).check();

    await expect(page.getByRole("switch", { name: "Limit flashes" })).toBeChecked();
    await expect(page.getByRole("switch", { name: "Less motion" })).toBeChecked();
    await expect(page.locator("#raw-config")).toContainText('"brightness": 0.9');

    await page.getByRole("switch", { name: "Low vision" }).check();

    await expect(page.getByRole("switch", { name: "Outlines" })).toBeChecked();
    await expect(
      page.getByRole("group", { name: "Contrast" }).getByRole("radio", { name: "125%" })
    ).toBeChecked();
  });

  test("every change goes to SuperAble's config", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);
    const raw = page.locator("#raw-config");
    await expect(raw).toContainText('"noAudio": false');

    await page.getByRole("switch", { name: "No sound" }).check();
    await page.getByRole("group", { name: "Speed" }).getByRole("radio", { name: "25%" }).check();
    await page.getByRole("slider", { name: "Music" }).fill("40");
    await page.getByRole("slider", { name: "Voices" }).fill("30");

    await expect(raw).toContainText('"noAudio": true');
    await expect(raw).toContainText('"gameSpeed": 0.25');
    await expect(raw).toContainText('"musicVolume": 0.4');
    await expect(raw).toContainText('"voiceVolume": 0.3');
    // The preset turned its features on, and the switches show it.
    await expect(page.getByRole("switch", { name: "Captions" })).toBeChecked();
    await expect(page.getByRole("switch", { name: "Sound radar" })).toBeChecked();
  });

  test("reset asks first, and can be cancelled", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);
    const lowVision = page.getByRole("switch", { name: "Low vision" });
    await lowVision.check();
    const reset = page.getByRole("button", { name: "Reset accessibility settings" });

    await reset.click();

    const question = page.getByRole("group", { name: "Reset every accessibility setting?" });
    await expect(question).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep my settings" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(question).toBeHidden();
    await expect(reset).toBeFocused();
    await reset.click();
    await page.getByRole("button", { name: "Keep my settings" }).click();
    await expect(lowVision).toBeChecked();
  });

  test("reset puts every setting back once confirmed", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);
    const lowVision = page.getByRole("switch", { name: "Low vision" });
    await lowVision.check();
    const reset = page.getByRole("button", { name: "Reset accessibility settings" });

    await reset.click();
    await page.getByRole("button", { name: "Reset settings" }).click();

    await expect(lowVision).not.toBeChecked();
    await expect(page.getByRole("status")).toHaveText("Accessibility settings reset");
    await expect(page.locator("body")).not.toHaveClass(/readable-font/);
    await expect(reset).toBeFocused();
  });
});

test.describe("demo panel", () => {
  test("a fixed problem shows its live state, how to try it and its code", async ({ page }) => {
    await page.goto("/");
    const beep = page.locator("#ready-list > li", { hasText: "Beeps from off-screen speakers" });
    await expect(beep.locator(".state")).toHaveText("Off");
    await expect(beep.locator(".problem-howto")).toBeVisible();
    await beep.getByText("Code in this game").click();
    await expect(beep.locator("code")).toContainText("a11y.audio.emitCue(");

    await openSettings(page);
    await page.getByRole("switch", { name: "No sound" }).check();
    await page.getByRole("tab", { name: "Problems" }).click();

    await expect(beep.locator(".state")).toHaveText("On");
    await expect(beep.locator(".problem-howto")).toBeHidden();
  });

  test("a slower game speed fixes the fast enemy", async ({ page }) => {
    await page.goto("/");
    const enemy = page.locator("#ready-list > li", { hasText: "Fast-moving enemy" });
    await expect(enemy.locator(".state")).toHaveText("Off");

    await openSettings(page);
    await page.getByRole("group", { name: "Speed" }).getByRole("radio", { name: "25%" }).check();

    await expect(enemy.locator(".state")).toHaveText("On");
  });

  test("hides and shows", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Hide panel" }).click();
    await expect(page.locator("#panel")).toBeHidden();

    await page.getByRole("button", { name: "Show demo panel" }).click();

    await expect(page.locator("#panel")).toBeVisible();
    await expect(page.getByRole("button", { name: "Hide panel" })).toBeFocused();
  });

  test("lists every built-in problem with its fix", async ({ page }) => {
    await page.goto("/");

    const problems = page.locator("#ready-list > li");
    await expect(problems).toHaveCount(9);
    await expect(problems.filter({ hasText: "White flash every 5 seconds" })).toContainText(
      "Flash limiter"
    );
    // Every problem has its fix in this build: no list of fixes to come.
    await expect(page.locator("#planned-list")).toHaveCount(0);
  });

  test("tabs work with the arrow keys", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Problems" }).focus();

    await page.keyboard.press("ArrowRight");

    const settingsTab = page.getByRole("tab", { name: "Accessibility" });
    await expect(settingsTab).toBeFocused();
    await expect(settingsTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: "Accessibility" })).toBeVisible();
    await expect(page.getByRole("tabpanel", { name: "Problems" })).toBeHidden();
  });

  test("shows the integration snippet", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Integration" }).click();

    const code = page.locator("#integration-code");
    await expect(code).toContainText("new SuperAble({");
    await expect(code).toContainText("a11y.audio.getCues()");
    await expect(code).toContainText("a11y.render()");
    await expect(code).toContainText("a11y.visual.tag(");
    await expect(code).toContainText("a11y.visual.shouldReduceMotion()");
    await expect(page.getByRole("button", { name: "Copy code" })).toBeVisible();
  });

  test("the picture problems follow the player's settings", async ({ page }) => {
    await page.goto("/");
    const state = (title: string) =>
      page.locator("#ready-list > li", { hasText: title }).locator(".state");
    const titles = [
      "White flash every 5 seconds",
      "Camera shake with each flash",
      "Red enemy and green exit on a green floor",
    ];
    for (const title of titles) {
      await expect(state(title)).toHaveText("Off");
    }

    await openSettings(page);
    await page.getByRole("switch", { name: "Photosensitivity" }).check();
    await page.getByRole("switch", { name: "Outlines" }).check();
    await page.getByRole("tab", { name: "Problems" }).click();

    for (const title of titles) {
      await expect(state(title)).toHaveText("On");
    }
  });

  test("the system's reduced-motion setting counts as Less motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");

    const shake = page.locator("#ready-list > li", { hasText: "Camera shake with each flash" });
    await expect(shake.locator(".state")).toHaveText("On");
    await openSettings(page);
    await expect(page.getByRole("switch", { name: "Less motion" })).toBeChecked();
  });
});

/** What the picture tools report about a frame, compared with the still picture they kept. */
interface FrameStats {
  /** Mean lightness of the frame, 0 to 255. */
  lightness: number;
  /** Pixels that differ from the still picture by more than the tolerance. */
  changed: number;
  /** Pixels clearly darker than in the still picture. */
  darker: number;
}

/** Helpers that live in the page (see `installPictureTools`). */
interface PictureTools {
  /** True when two frames in a row are the same picture. */
  isStill(): Promise<boolean>;
  /** Keeps the next frame as the still picture; gives its mean lightness. */
  keep(): Promise<number>;
  compare(tolerance: number): Promise<FrameStats>;
  /** How many pixels of the next frame have this colour ("rgb(r, g, b)"). */
  count(color: string): Promise<number>;
  /** Starts comparing every frame with the still picture. */
  watch(): void;
  /** Frames seen since `watch()` that look like the still picture again, after a change. */
  calmFrames(): number;
  /** Ends the watch: the lightest frame, and the most "darker" pixels seen in one frame. */
  stop(): { peak: number; darker: number };
}

/** In the page, `picture` is `window.picture`. */
declare const picture: PictureTools;

/**
 * Reads the game's picture in the page. A WebGL canvas only holds a frame until the browser
 * shows it, so every read happens in a frame callback registered after the game's own: the
 * game has drawn, the browser has not shown yet.
 */
function installPictureTools(): void {
  const probe = document.createElement("canvas");
  let kept: Uint8ClampedArray | null = null;
  let watching = false;
  let frames: FrameStats[] = [];

  const read = (): Uint8ClampedArray => {
    const canvas = document.querySelector("canvas");
    if (!canvas) {
      throw new Error("The game has no canvas yet");
    }
    if (probe.width !== canvas.width || probe.height !== canvas.height) {
      probe.width = canvas.width;
      probe.height = canvas.height;
    }
    const context = probe.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new Error("No 2D canvas in this browser");
    }
    context.drawImage(canvas, 0, 0);
    return context.getImageData(0, 0, probe.width, probe.height).data;
  };
  const nextFrame = (): Promise<Uint8ClampedArray> =>
    new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(read());
      });
    });
  const light = (data: Uint8ClampedArray, index: number): number =>
    ((data[index] ?? 0) + (data[index + 1] ?? 0) + (data[index + 2] ?? 0)) / 3;
  const measure = (data: Uint8ClampedArray, tolerance: number): FrameStats => {
    let sum = 0;
    let changed = 0;
    let darker = 0;
    for (let index = 0; index < data.length; index += 4) {
      sum += light(data, index);
      if (!kept) {
        continue;
      }
      for (let channel = 0; channel < 3; channel += 1) {
        const difference = (data[index + channel] ?? 0) - (kept[index + channel] ?? 0);
        if (Math.abs(difference) > tolerance) {
          changed += 1;
          break;
        }
      }
      if (light(data, index) < light(kept, index) - 12) {
        darker += 1;
      }
    }
    return { lightness: sum / (data.length / 4), changed, darker };
  };

  const tools: PictureTools = {
    isStill: async () => {
      const first = await nextFrame();
      const second = await nextFrame();
      return (
        first.length === second.length && first.every((value, index) => value === second[index])
      );
    },
    keep: async () => {
      kept = await nextFrame();
      return measure(kept, 0).lightness;
    },
    compare: async (tolerance) => measure(await nextFrame(), tolerance),
    count: async (color) => {
      const [red = 0, green = 0, blue = 0] = (color.match(/\d+/g) ?? []).map(Number);
      const data = await nextFrame();
      let found = 0;
      for (let index = 0; index < data.length; index += 4) {
        if (
          Math.abs((data[index] ?? 0) - red) <= 6 &&
          Math.abs((data[index + 1] ?? 0) - green) <= 6 &&
          Math.abs((data[index + 2] ?? 0) - blue) <= 6
        ) {
          found += 1;
        }
      }
      return found;
    },
    watch: () => {
      frames = [];
      watching = true;
      const step = (): void => {
        if (!watching) {
          return;
        }
        // Small differences are rounding in the visual pass, not a change of picture.
        frames.push(measure(read(), 8));
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    calmFrames: () => {
      const firstChange = frames.findIndex((frame) => frame.changed > 0);
      if (firstChange < 0) {
        return 0;
      }
      let calm = 0;
      for (let index = frames.length - 1; index > firstChange; index -= 1) {
        if ((frames[index]?.changed ?? 1) > 0) {
          break;
        }
        calm += 1;
      }
      return calm;
    },
    stop: () => {
      watching = false;
      return {
        peak: Math.max(0, ...frames.map((frame) => frame.lightness)),
        darker: Math.max(0, ...frames.map((frame) => frame.darker)),
      };
    },
  };
  Object.assign(window, { picture: tools });
}

test.describe("the game's picture", () => {
  // A smaller window: fewer pixels to draw without a graphics card.
  test.use({ viewport: { width: 960, height: 540 } });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(installPictureTools);
  });

  /**
   * Opens the game and pauses it, so that every frame is the same picture until something
   * visual happens. Returns the mean lightness of that still picture (0 to 255).
   */
  async function freeze(page: Page): Promise<number> {
    await page.goto("/");
    await expect(page.locator("canvas")).toBeVisible();
    await openSettings(page);
    await page.getByRole("switch", { name: "Pause game" }).check();
    await expect.poll(() => page.evaluate(() => picture.isStill())).toBe(true);
    return page.evaluate(() => picture.keep());
  }

  /** Triggers the game's flash (with its camera shake) and watches it until it is over. */
  async function flash(page: Page): Promise<{ peak: number; darker: number }> {
    await page.evaluate(() => {
      picture.watch();
    });
    await page.keyboard.press("KeyF");
    await expect
      .poll(() => page.evaluate(() => picture.calmFrames()), { timeout: 20_000 })
      .toBeGreaterThanOrEqual(3);
    return page.evaluate(() => picture.stop());
  }

  test("F flashes the picture, and Limit flashes makes the flash milder", async ({ page }) => {
    const still = await freeze(page);

    const full = await flash(page);
    expect(full.peak, "a near-white flash").toBeGreaterThan(still + 40);

    await page.getByRole("switch", { name: "Limit flashes" }).check();
    // The limiter compares with the frame before: on a slow computer, the flash could be its first.
    await expect.poll(() => page.evaluate(() => picture.isStill())).toBe(true);
    const limited = await flash(page);
    // Still a flash the player notices, but a much smaller jump in brightness.
    expect(limited.peak).toBeGreaterThan(still);
    expect(limited.peak).toBeLessThan(full.peak - 15);
  });

  test("Less motion stops the camera shake, not the flash", async ({ page }) => {
    const still = await freeze(page);

    // A flash alone only makes pixels lighter: darker ones mean the camera moved.
    const shaking = await flash(page);
    expect(shaking.darker, "the camera shakes").toBeGreaterThan(0);

    await page.getByRole("switch", { name: "Less motion" }).check();
    const calm = await flash(page);
    expect(calm.darker, "the camera stays put").toBe(0);
    expect(calm.peak).toBeGreaterThan(still + 40);
  });

  test("a colour filter and brightness change the picture, and off is the game's own picture", async ({
    page,
  }) => {
    const still = await freeze(page);
    const compare = (tolerance: number): Promise<FrameStats> =>
      page.evaluate((allowed) => picture.compare(allowed), tolerance);
    const filter = page.getByRole("group", { name: "Colour filter" });
    const brightness = page.getByRole("group", { name: "Brightness" });

    await filter.getByRole("radio", { name: "Deuteranopia (green)" }).check();
    await expect.poll(async () => (await compare(8)).changed).toBeGreaterThan(1000);
    await expect(page.locator("#raw-config")).toContainText('"colorblindMode": "deuteranopia"');

    await filter.getByRole("radio", { name: "Off" }).check();
    // Not one pixel differs: with the settings off, SuperAble leaves the picture alone.
    await expect.poll(async () => (await compare(0)).changed).toBe(0);

    await brightness.getByRole("radio", { name: "50%", exact: true }).check();
    await expect.poll(async () => (await compare(8)).lightness).toBeLessThan(still - 20);

    await brightness.getByRole("radio", { name: "100%", exact: true }).check();
    await expect.poll(async () => (await compare(0)).changed).toBe(0);
  });

  test("Outlines draw lines in the legend's colours around the enemy and the exit", async ({
    page,
  }) => {
    await freeze(page);
    const count = (color: string): Promise<number> =>
      page.evaluate((wanted) => picture.count(wanted), color);
    const legend = page.getByRole("list", { name: "Outline colours" });
    await expect(legend.getByRole("listitem")).toHaveText(["Enemy", "Exit"]);
    // The game shows SuperAble's colours (vermillion and sky blue unless the game picks others).
    const colors = await legend
      .locator(".outline-swatch")
      .evaluateAll((swatches) =>
        swatches.map((swatch) => getComputedStyle(swatch).backgroundColor)
      );
    expect(colors).toEqual(["rgb(213, 94, 0)", "rgb(86, 180, 233)"]);
    const before = [await count(colors[0] ?? ""), await count(colors[1] ?? "")];

    await page.getByRole("switch", { name: "Outlines" }).check();

    for (const [index, color] of colors.entries()) {
      await expect
        .poll(() => count(color), { message: `a line in ${color}` })
        .toBeGreaterThan((before[index] ?? 0) + 60);
    }
  });
});

test("No sound turns the beep into the game's own caption and radar marker", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("canvas")).toBeVisible();
  await openSettings(page);
  await page.getByRole("switch", { name: "No sound" }).check();

  await page.keyboard.press("KeyB");

  // Captions and radar are visual only (aria-hidden), so they are found by class.
  const layer = page.locator("#cue-layer");
  await expect(layer.locator(".caption-label")).toHaveText("Beep");
  await expect(layer.locator(".caption-where")).toHaveText(/left|right/);
  // The game gives danger sounds an icon, so the category is not told by colour alone.
  await expect(layer.locator(".caption .cue-icon")).toHaveText("⚠");
  await expect(layer.locator(".marker")).toBeVisible();
});

for (const eyeGaze of [false, true]) {
  test(`captions never cover a marker, with large text${eyeGaze ? " and buttons on screen" : ""}`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({ width: 960, height: 540 });
    await page.goto("/");
    await openSettings(page);
    await page
      .getByRole("group", { name: "Text size" })
      .getByRole("radio", { name: "150%" })
      .check();
    await page.getByRole("switch", { name: "No sound" }).check();
    if (eyeGaze) {
      await page.getByRole("switch", { name: "Eye-gaze mode" }).check();
    }
    await page.keyboard.press("Escape");
    await page.locator("#play").click();

    // The camera turns: in every frame with a speaker behind, its marker is next to the captions.
    await page.keyboard.down("ArrowLeft");
    await expect
      .poll(
        async () => {
          await page.keyboard.press("KeyB");
          await page.keyboard.press("KeyB");
          return page.locator("#cue-layer").evaluate(async (root) => {
            const boxes = (selector: string): DOMRect[] =>
              [...root.querySelectorAll(selector)].map((node) => node.getBoundingClientRect());
            const seen = { behind: false, covered: 0 };
            const end = performance.now() + 2500;
            while (performance.now() < end) {
              await new Promise(requestAnimationFrame);
              const words = [...root.querySelectorAll(".caption-where")];
              seen.behind ||= words.some((word) => word.textContent === "behind");
              seen.covered += boxes(".marker").filter((marker) =>
                boxes(".caption").some(
                  (caption) =>
                    marker.bottom > caption.top &&
                    marker.top < caption.bottom &&
                    marker.right > caption.left &&
                    marker.left < caption.right
                )
              ).length;
            }
            return seen;
          });
        },
        { timeout: 40_000 }
      )
      .toEqual({ behind: true, covered: 0 });
    await page.keyboard.up("ArrowLeft");
  });
}

test("captions and markers go away when the player turns them off", async ({ page }) => {
  await page.goto("/");
  await openSettings(page);
  await page.getByRole("switch", { name: "No sound" }).check();
  await page.keyboard.press("KeyB");
  const layer = page.locator("#cue-layer");
  await expect(layer.locator(".caption")).toHaveCount(1);

  await page.getByRole("switch", { name: "No sound" }).uncheck();

  await expect(layer.locator(".caption")).toHaveCount(0);
  await expect(layer.locator(".marker")).toHaveCount(0);
});

test.describe("controls", () => {
  /** Starts playing: the mouse is locked and gameplay keys count. */
  async function play(page: Page): Promise<void> {
    await page.locator("#play").click();
    await expect(page.locator("body")).toHaveClass(/is-playing/);
  }

  async function stopPlaying(page: Page): Promise<void> {
    await page.evaluate(() => {
      document.exitPointerLock();
    });
    await expect(page.locator("body")).not.toHaveClass(/is-playing/);
  }

  test("sprint needs the key held, until One hand makes it a switch", async ({ page }) => {
    await page.goto("/");
    const sprinting = page.locator("#hud-sprint");
    await play(page);
    await page.keyboard.down("ShiftLeft");
    await expect(sprinting).toBeVisible();
    await page.keyboard.up("ShiftLeft");
    await expect(sprinting).toBeHidden();

    await stopPlaying(page);
    await openSettings(page);
    await page.getByRole("switch", { name: "One hand" }).check();
    await expect(page.getByRole("switch", { name: "Sprint: press once" })).toBeChecked();
    await play(page);
    await page.keyboard.press("ShiftLeft");

    await expect(sprinting).toBeVisible();
    await page.keyboard.press("ShiftLeft");
    await expect(sprinting).toBeHidden();
  });

  test("pushing the enemy needs fast presses, until holding is allowed", async ({ page }) => {
    await page.goto("/");
    const pushed = page.locator("#hud-push");
    await play(page);
    await page.keyboard.down("KeyE");
    await page.waitForTimeout(2500);
    await page.keyboard.up("KeyE");
    await expect(pushed).toBeHidden();

    await stopPlaying(page);
    await openSettings(page);
    await page.getByRole("switch", { name: "Push the enemy back: hold" }).check();
    await play(page);
    await expect(page.locator("#push-label")).toContainText("Hold to push");
    await page.keyboard.down("KeyE");

    await expect(pushed).toBeVisible();
    await page.keyboard.up("KeyE");
  });

  test("a key can be changed, takes effect, and survives a reload", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);
    const sprintRow = page.locator(".key-field", { hasText: "Sprint" });
    await expect(sprintRow.locator("kbd")).toHaveText([
      "Left Shift",
      "Right Shift",
      "Left stick press",
    ]);

    await sprintRow.getByRole("button", { name: "Change the key for Sprint" }).click();
    await expect(sprintRow.getByRole("button")).toHaveText("Press a key or button (Esc cancels)");
    await page.keyboard.press("KeyR");

    // The new key replaces the keyboard keys; the gamepad input stays.
    await expect(sprintRow.locator("kbd")).toHaveText(["R", "Left stick press"]);
    await expect(page.getByRole("status")).toHaveText("Sprint is now R");
    await expect(page.locator("#controls-hint")).toContainText("R sprint (hold)");
    await play(page);
    await page.keyboard.down("KeyR");
    await expect(page.locator("#hud-sprint")).toBeVisible();
    await page.keyboard.up("KeyR");

    await page.reload();
    await openSettings(page);
    await expect(page.locator(".key-field", { hasText: "Sprint" }).locator("kbd")).toHaveText([
      "R",
      "Left stick press",
    ]);
  });

  test("a key taken from another action is reported, and Escape cancels", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);
    const jumpRow = page.locator(".key-field", { hasText: "Jump" });
    const change = jumpRow.getByRole("button", { name: "Change the key for Jump" });

    await change.click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("status")).toHaveText("Key not changed");
    await expect(jumpRow.locator("kbd")).toHaveText(["Space", "Gamepad bottom button"]);

    await change.click();
    await page.keyboard.press("KeyW");

    await expect(page.getByRole("status")).toHaveText(
      "Jump is now W. Move forward no longer uses that key."
    );
    await expect(page.locator(".key-field", { hasText: "Move forward" }).locator("kbd")).toHaveText(
      ["Left stick up"]
    );
  });

  test("game keys go to the game, not to the Play button that started it", async ({ page }) => {
    await page.goto("/");
    await play(page);

    // Space is Jump: with focus left on Play, it would press that button again instead.
    await expect(page.locator("canvas")).toBeFocused();
  });

  test("keys do nothing behind the panel", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("canvas")).toBeVisible();
    await openSettings(page);
    await page.getByRole("switch", { name: "One hand" }).check();

    // Shift while the panel is open (e.g. Shift+Tab) must not switch sprint on.
    await page.keyboard.press("ShiftLeft");
    await play(page);

    await expect(page.locator("#hud-sprint")).toBeHidden();
  });
});

test.describe("gamepad", () => {
  interface FakePad {
    connected: boolean;
    mapping: string;
    axes: number[];
    buttons: Array<{ pressed: boolean; value: number }>;
  }

  /** A standard gamepad the test drives (the Gamepad API cannot be fed from outside). */
  async function plugGamepad(page: Page): Promise<void> {
    await page.addInitScript(() => {
      const pad: FakePad = {
        connected: true,
        mapping: "standard",
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      };
      Object.assign(window, { testPad: pad });
      navigator.getGamepads = () => [pad as unknown as Gamepad];
    });
  }

  async function setButton(page: Page, index: number, pressed: boolean): Promise<void> {
    await page.evaluate(
      ([button, down]) => {
        const pad = (window as unknown as { testPad: FakePad }).testPad;
        pad.buttons[button as number] = { pressed: down as boolean, value: down ? 1 : 0 };
      },
      [index, pressed]
    );
  }

  /** Long enough for the game to see the button down, then up. */
  async function tapButton(page: Page, index: number): Promise<void> {
    await setButton(page, index, true);
    await page.waitForTimeout(150);
    await setButton(page, index, false);
    await page.waitForTimeout(150);
  }

  test("starts, plays and stops the game without keyboard or mouse", async ({ page }) => {
    await plugGamepad(page);
    await page.goto("/");
    await expect(page.locator("canvas")).toBeVisible();

    // Start plays.
    await tapButton(page, 9);
    await expect(page.locator("body")).toHaveClass(/is-playing/);

    // Left stick press sprints while held.
    await setButton(page, 10, true);
    await expect(page.locator("#hud-sprint")).toBeVisible();
    await setButton(page, 10, false);
    await expect(page.locator("#hud-sprint")).toBeHidden();

    // Start again goes back to the panel.
    await tapButton(page, 9);
    await expect(page.locator("body")).not.toHaveClass(/is-playing/);
  });

  test("a gamepad button can be given to an action", async ({ page }) => {
    await plugGamepad(page);
    await page.goto("/");
    await openSettings(page);
    const jumpRow = page.locator(".key-field", { hasText: "Jump" });

    await jumpRow.getByRole("button", { name: "Change the key for Jump" }).click();
    await setButton(page, 3, true);

    await expect(page.getByRole("status")).toHaveText("Jump is now Gamepad top button");
    // The gamepad input changed; the keyboard key stayed.
    await expect(jumpRow.locator("kbd")).toHaveText(["Space", "Gamepad top button"]);
  });

  test("works the menus: tabs, groups, switches and Play, without a mouse", async ({ page }) => {
    test.slow();
    await plugGamepad(page);
    await page.goto("/");
    await expect(page.locator("canvas")).toBeVisible();
    const DOWN = 13;
    const PRESS = 0;
    const goTo = async (target: Locator): Promise<void> => {
      for (let i = 0; i < 25; i += 1) {
        if (await target.evaluate((node) => node === document.activeElement)) {
          return;
        }
        await tapButton(page, DOWN);
      }
      await expect(target).toBeFocused();
    };

    await goTo(page.getByRole("button", { name: /accessibility settings/i }));
    await tapButton(page, PRESS);
    await expect(page.getByRole("switch", { name: "One hand" })).toBeFocused();

    // A folded group is one stop; opened, its settings follow.
    const game = page.locator(".settings-group > summary", { hasText: "Game" }).first();
    await goTo(game);
    await tapButton(page, PRESS);
    const pause = page.getByRole("switch", { name: "Pause game" });
    await goTo(pause);
    await tapButton(page, PRESS);
    await expect(pause).toBeChecked();
    await tapButton(page, PRESS);
    await expect(pause).not.toBeChecked();
  });
});

test.describe("one-switch scanning", () => {
  /** Resolves in the frame an action lights up, so the switch is pressed early in its turn. */
  async function waitUntilLit(page: Page, action: string): Promise<void> {
    await page.waitForFunction(
      (label) => document.querySelector("#action-bar .is-lit .action-name")?.textContent === label,
      action,
      { timeout: 30_000 }
    );
  }

  test("one button starts the game, plays it and leaves it", async ({ page }) => {
    test.slow();
    await page.goto("/");
    await openSettings(page);
    // The longest turns: this machine draws without a GPU, so a press can take a second to arrive.
    await page
      .getByRole("group", { name: "Scan time" })
      .getByRole("radio", { name: "3 s" })
      .check();
    await page.getByRole("switch", { name: "One-switch scanning" }).check();
    // In the panel its controls light up one by one, with a frame around the lit one.
    await expect(page.locator("#action-bar")).toBeHidden();
    await expect(page.locator("#dwell")).toBeVisible();
    await page.locator("#hide-panel").focus();
    await page.waitForFunction(() => document.activeElement?.id === "play", undefined, {
      timeout: 30_000,
    });

    // A switch can be a mouse button: a click on the game does the lit action, Play.
    await page.locator("canvas").click({ position: { x: 900, y: 300 } });
    await expect(page.locator("body")).toHaveClass(/is-playing/);
    await expect(page.locator("#action-bar .action-name")).toHaveText([
      "Move forward",
      "Move left",
      "Move right",
      "Jump",
      "Push the enemy back",
      "Back to the panel",
    ]);

    // Or a key: Space. Waiting for an action to light up, then one press does it (pushing
    // needs no fast presses).
    await waitUntilLit(page, "Push the enemy back");
    await page.keyboard.press("Space");
    await expect(page.locator("#action-bar .action-button.is-on")).toContainText("On");
    // The bar fills one press per frame: slow on a machine that renders without a GPU.
    await expect(page.locator("#hud-push")).toBeVisible({ timeout: 20_000 });

    await waitUntilLit(page, "Back to the panel");
    await page.keyboard.press("Space");
    await expect(page.locator("body")).not.toHaveClass(/is-playing/);
  });

  test("the player picks the button they play with", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);
    const row = page.locator(".key-field", { hasText: "Your button" });
    await expect(row.locator("kbd")).toHaveText(["Space", "Enter", "Gamepad bottom button"]);

    await row.getByRole("button").click();
    await page.keyboard.press("KeyJ");

    await expect(row.locator("kbd")).toHaveText(["J"]);
    await expect(page.getByRole("status")).toHaveText("Your button is now J");

    // While they play with it, it is also what they leave the prompt with.
    await page.getByRole("switch", { name: "One-switch scanning" }).check();
    await row.getByRole("button").click();
    await expect(row.getByRole("button")).toHaveText("Press your button (J cancels)");
    await page.keyboard.press("KeyJ");
    await expect(page.getByRole("status")).toHaveText("Button not changed");
    await expect(row.locator("kbd")).toHaveText(["J"]);
  });

  test("no buttons on screen unless the player asks for them", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("canvas")).toBeVisible();

    await expect(page.locator("#action-bar")).toBeHidden();
    await expect(page.locator("#dwell")).toBeHidden();
  });
});

test.describe("eye-gaze mode", () => {
  test("plays with a free pointer: resting on a button clicks it", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);
    await page.getByRole("switch", { name: "Eye-gaze mode" }).check();
    await expect(page.locator("body")).toHaveClass(/gaze-mode/);
    await expect(page.locator("#controls-hint")).toContainText("screen edges");

    // The pointer rests on Play: a frame shows the wait, then the game starts.
    await page.locator("#play").scrollIntoViewIfNeeded();
    const playBox = await page.locator("#play").boundingBox();
    expect(playBox).not.toBeNull();
    await page.mouse.move(playBox!.x + 20, playBox!.y + 20, { steps: 4 });
    await expect(page.locator("#dwell")).toBeVisible();
    await expect(page.locator("body")).toHaveClass(/is-playing/);
    // The mouse is not locked: an eye tracker moves the system pointer.
    expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();

    // The game's actions are on screen as big buttons: resting on one does it.
    const back = page.locator("#action-bar").getByRole("button", { name: "Back to the panel" });
    const backBox = await back.boundingBox();
    expect(backBox).not.toBeNull();
    expect(backBox!.height).toBeGreaterThanOrEqual(64);
    await page.mouse.move(backBox!.x + 20, backBox!.y + 20, { steps: 4 });
    await expect(page.locator("body")).not.toHaveClass(/is-playing/);
  });

  test("the problem list follows the mode", async ({ page }) => {
    await page.goto("/");
    const problem = page.locator("#ready-list > li", { hasText: "Mouse locked to look around" });
    await expect(problem.locator(".state")).toHaveText("Off");

    await openSettings(page);
    await page.getByRole("switch", { name: "Eye-gaze mode" }).check();
    await page.getByRole("tab", { name: "Problems" }).click();

    await expect(problem.locator(".state")).toHaveText("On");
  });
});

test.describe("webcam head-tracking", () => {
  /** Everything head-tracking downloads: the library (its own file), its wasm, the face model. */
  const HEAD_FILES = /vision_bundle|tasks-vision|face_landmarker/;
  const status = (page: Page) => page.locator(".head-status");

  /** Records head-tracking downloads, and keeps the test off the internet. */
  async function watchDownloads(page: Page): Promise<string[]> {
    const urls: string[] = [];
    page.on("request", (request) => {
      if (HEAD_FILES.test(request.url())) {
        urls.push(request.url());
      }
    });
    await page.route(/cdn\.jsdelivr\.net|storage\.googleapis\.com/, (route) => route.abort());
    return urls;
  }

  test("nothing is downloaded while it is off", async ({ page }) => {
    const urls = await watchDownloads(page);
    await page.goto("/");
    await openSettings(page);
    await expect(page.getByRole("switch", { name: "Webcam head-tracking" })).not.toBeChecked();
    await expect(status(page)).toBeHidden();
    await expect(page.locator(".head-preview")).toBeHidden();

    await page.locator("#play").click();
    await page.waitForTimeout(500);

    expect(urls).toEqual([]);
  });

  test("a refused camera downloads nothing, and the game says what to do", async ({ page }) => {
    const urls = await watchDownloads(page);
    // The player answers "Block" to the browser's camera question.
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
    });
    await page.goto("/");
    await openSettings(page);

    await page.getByRole("switch", { name: "Webcam head-tracking" }).check();

    await expect(status(page)).toContainText("The camera is blocked");
    await expect(page.locator(".head-preview")).toBeHidden();
    expect(urls).toEqual([]);

    // Off again: the message goes away.
    await page.getByRole("switch", { name: "Webcam head-tracking" }).uncheck();
    await expect(status(page)).toBeHidden();
  });

  // The test browser has a fake camera that is always allowed (see playwright.config.ts).
  test("the face tracker is downloaded once the player turns it on", async ({ page }) => {
    const urls = await watchDownloads(page);
    await page.goto("/");
    await openSettings(page);
    expect(urls).toEqual([]);

    await page.getByRole("switch", { name: "Webcam head-tracking" }).check();

    // The library comes as its own file, then asks for the wasm of the same version. The
    // test blocks the internet, so the game ends up saying it could not load.
    await expect(status(page)).toContainText("could not load");
    expect(urls.some((url) => /\/assets\/vision_bundle[^/]*\.js$/.test(url))).toBe(true);
    expect(urls.some((url) => url.includes("/npm/@mediapipe/tasks-vision@1.5.0/wasm/"))).toBe(true);
    // The camera is let go.
    await expect(page.locator(".head-preview")).toBeHidden();
  });

  test("head movements are listed with the keys of the look actions", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);

    const row = page.locator(".key-field", { hasText: "Look left" });
    await expect(row.locator("kbd")).toHaveText([
      "Left arrow",
      "Right stick left",
      "Turn head left",
    ]);
  });
});
