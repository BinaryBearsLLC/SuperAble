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
  const lowVision = page.getByRole("button", { name: /low vision/i });

  await lowVision.click();
  await expect(lowVision).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await page.getByRole("button", { name: /accessibility settings/i }).click();

  await expect(page.getByRole("button", { name: /low vision/i })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(page.getByRole("slider", { name: "UI Scale" })).toHaveValue("1.5");
});
