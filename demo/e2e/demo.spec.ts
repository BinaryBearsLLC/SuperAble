import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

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

async function openSettings(page: Page): Promise<void> {
  await page.getByRole("button", { name: /accessibility settings/i }).click();
  await expect(page.getByRole("tabpanel", { name: "Accessibility" })).toBeVisible();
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

  test("presets SuperAble cannot deliver yet are shown as coming soon", async ({ page }) => {
    await page.goto("/");
    await openSettings(page);

    const preset = page.getByRole("switch", { name: "Photosensitivity" });
    await expect(preset).toBeDisabled();
    await expect(preset).not.toBeChecked();
    await expect(preset).toHaveAccessibleDescription(/Coming soon/);
    for (const name of ["One hand", "No sound"]) {
      await expect(page.getByRole("switch", { name, exact: true })).toBeEnabled();
    }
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

    await expect(page.locator("#ready-list > li")).toHaveCount(6);
    const planned = page.locator("#planned-list > li");
    await expect(planned).toHaveCount(3);
    await expect(planned.first()).toContainText("White flash every 5 seconds");
    await expect(planned.first()).toContainText("Milestone 4");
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
    await expect(page.getByRole("button", { name: "Copy code" })).toBeVisible();
  });

  test("F triggers the white flash on demand", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("canvas")).toBeVisible();
    // Record the brightest flash frame: it fades out within a fraction of a second.
    await page.evaluate(() => {
      const overlay = document.getElementById("flash-overlay");
      const state = window as unknown as { maxFlash: number };
      state.maxFlash = 0;
      new MutationObserver(() => {
        state.maxFlash = Math.max(state.maxFlash, Number(overlay?.style.opacity ?? 0));
      }).observe(overlay as Node, { attributes: true, attributeFilter: ["style"] });
    });

    await page.keyboard.press("KeyF");

    await expect
      .poll(() => page.evaluate(() => (window as unknown as { maxFlash: number }).maxFlash))
      .toBeGreaterThan(0.5);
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
});

test.describe("one-switch scanning", () => {
  /** Resolves in the frame an action lights up, so the switch is pressed early in its turn. */
  async function waitUntilLit(page: Page, action: string): Promise<void> {
    await page.waitForFunction(
      (label) => document.querySelector("#action-bar .is-lit .action-name")?.textContent === label,
      action,
      { timeout: 15_000 }
    );
  }

  test("one button starts the game, plays it and leaves it", async ({ page }) => {
    test.slow();
    await page.goto("/");
    await openSettings(page);
    await page.getByRole("switch", { name: "One-switch scanning" }).check();
    await expect(page.locator("#action-bar .action-name")).toHaveText(["Play"]);
    await waitUntilLit(page, "Play");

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
