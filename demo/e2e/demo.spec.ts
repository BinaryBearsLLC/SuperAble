import { expect, test } from "@playwright/test";

/**
 * Smoke tests of the hostile demo, consuming "superable" exactly like a third-party game.
 * They catch integration breakage: broken package exports, runtime errors, a menu that
 * cannot be reached, settings that do not persist.
 */

test("loads without errors and mounts the SuperAble overlay", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });

  await page.goto("/");

  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: /accessibility settings/i })).toBeVisible();
  expect(errors).toEqual([]);
});

test("Alt+A opens the accessibility menu over the game", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("canvas")).toBeVisible();

  await page.keyboard.press("Alt+KeyA");

  await expect(page.getByRole("dialog", { name: "Accessibility" })).toBeVisible();
});

test("settings chosen in the menu survive a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /accessibility settings/i }).click();
  const lowVision = page.getByRole("switch", { name: "Low vision" });

  await lowVision.click();
  await expect(lowVision).toBeChecked();
  await page.reload();
  await page.getByRole("button", { name: /accessibility settings/i }).click();

  await expect(page.getByRole("switch", { name: "Low vision" })).toBeChecked();
  await expect(
    page.getByRole("radiogroup", { name: "Menu size" }).getByRole("radio", { name: "150%" })
  ).toBeChecked();
});

test.describe("test bench on the pause screen", () => {
  test("lists every built-in problem with its fix", async ({ page }) => {
    await page.goto("/");

    const problems = page.locator("#problem-list > li");
    await expect(problems).toHaveCount(7);
    await expect(problems.first()).toContainText("White flash every 5 seconds");
    await expect(problems.first()).toContainText("Milestone 4");
  });

  test("tabs work with the arrow keys", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Problems" }).focus();

    await page.keyboard.press("ArrowRight");

    const settingsTab = page.getByRole("tab", { name: "Player settings" });
    await expect(settingsTab).toBeFocused();
    await expect(settingsTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: "Player settings" })).toBeVisible();
    await expect(page.getByRole("tabpanel", { name: "Problems" })).toBeHidden();
  });

  test("player settings update live from the SuperAble menu", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Player settings" }).click();
    const row = page.locator(".readout-row", { hasText: "Photosensitivity" });
    await expect(row.locator("dd")).toHaveText("Off");

    await page.keyboard.press("Alt+KeyA");
    await page.getByRole("switch", { name: "Photosensitivity" }).click();

    await expect(row.locator("dd")).toHaveText("On");
    await expect(page.locator("#raw-config")).toContainText('"photosensitivity": true');
  });

  test("shows the integration snippet", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Integration" }).click();

    await expect(page.locator("#integration-code")).toContainText(
      "new SuperAble({ renderer, scene, camera })"
    );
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

  test("game speed chosen in the menu shows in the readout", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Player settings" }).click();
    const speed = page.locator(".readout-row", { hasText: "Speed" }).locator("dd");
    await expect(speed).toHaveText("100%");

    await page.keyboard.press("Alt+KeyA");
    await page
      .getByRole("radiogroup", { name: "Speed" })
      .getByRole("radio", { name: "25%", exact: true })
      .locator("..")
      .click();

    await expect(speed).toHaveText("25%");
  });
});

test("No sound preset turns the beep into a caption and a radar marker", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("canvas")).toBeVisible();
  await page.keyboard.press("Alt+KeyA");
  await page.getByRole("switch", { name: "No sound" }).click();
  await page.keyboard.press("Escape");

  await page.keyboard.press("KeyB");

  // Captions and radar are visual only (aria-hidden), so they are found by class.
  const overlay = page.locator("[data-superable-ui]");
  await expect(overlay.locator(".sa-caption-label")).toHaveText("Beep");
  await expect(overlay.locator(".sa-caption-where")).toHaveText(/left|right/);
  await expect(overlay.locator(".sa-marker")).toBeVisible();
});
