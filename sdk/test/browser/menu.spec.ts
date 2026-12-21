import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Real-browser checks for behavior happy-dom cannot reproduce: CSS cascade across the
 * Shadow DOM boundary, real keyboard input and focus. A fixture page plays the "game":
 * it records every key event its window and document listeners receive.
 */

const SDK_BUNDLE = fileURLToPath(new URL("../../dist/index.js", import.meta.url));
const ORIGIN = "http://superable.test";

const FIXTURE = `<!doctype html>
<html>
  <head>
    <style>
      /* Hostile host page CSS that used to hide or displace the overlay. */
      div { position: relative !important; display: none !important; opacity: 0 !important; transform: scale(0.2) !important; }
      div:empty { display: none; }
    </style>
  </head>
  <body>
    <input id="chat" aria-label="Chat" />
    <script type="module">
      import { SuperAble } from "/superable.js";
      window.gameEvents = [];
      window.addEventListener("keydown", (e) => gameEvents.push("down:" + e.code));
      window.addEventListener("keyup", (e) => gameEvents.push("up:" + e.code));
      document.addEventListener("keydown", (e) => gameEvents.push("document-capture:" + e.code), true);
      window.sdk = new SuperAble({ renderer: {}, scene: {}, camera: {} });
    </script>
  </body>
</html>`;

interface FixtureWindow {
  gameEvents: string[];
  sdk: { isMenuOpen(): boolean; togglePreset(id: string, force?: boolean): void };
}

async function openFixture(page: Page): Promise<void> {
  await page.route(`${ORIGIN}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    return pathname === "/superable.js"
      ? route.fulfill({ contentType: "text/javascript", body: readFileSync(SDK_BUNDLE) })
      : route.fulfill({ contentType: "text/html", body: FIXTURE });
  });
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction(() => "sdk" in window);
}

/** Returns and clears the key events the fixture "game" received. */
function takeGameEvents(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as FixtureWindow).gameEvents.splice(0));
}

function isMenuOpen(page: Page): Promise<boolean> {
  return page.evaluate(() => (window as unknown as FixtureWindow).sdk.isMenuOpen());
}

const trigger = (page: Page) => page.getByRole("button", { name: /accessibility settings/i });

test.beforeEach(async ({ page }) => {
  await openFixture(page);
});

test("overlay stays visible and in its corner despite hostile page CSS", async ({ page }) => {
  await expect(trigger(page)).toBeVisible();
  const box = await trigger(page).boundingBox();
  const viewport = page.viewportSize()!;

  expect(box).not.toBeNull();
  expect(box!.x + box!.width).toBeGreaterThan(viewport.width - 40);
  expect(box!.y + box!.height).toBeGreaterThan(viewport.height - 40);
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

test("game receives the release of a key held when the menu opens", async ({ page }) => {
  await page.keyboard.down("KeyW");
  await trigger(page).click();
  await page.keyboard.up("KeyW");

  expect(await isMenuOpen(page)).toBe(true);
  expect(await takeGameEvents(page)).toContain("up:KeyW");
});

test("game receives no keys while the menu is open", async ({ page }) => {
  await trigger(page).click();
  await takeGameEvents(page);

  await page.keyboard.press("KeyS");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");

  expect(await isMenuOpen(page)).toBe(false);
  expect(await takeGameEvents(page)).toEqual([]);
});

test("Alt+A toggles the menu and the game never sees the A key", async ({ page }) => {
  await page.keyboard.press("Alt+KeyA");
  expect(await isMenuOpen(page)).toBe(true);
  await expect(page.getByRole("dialog", { name: "Accessibility" })).toBeVisible();

  await page.keyboard.press("Alt+KeyA");
  expect(await isMenuOpen(page)).toBe(false);
  expect((await takeGameEvents(page)).filter((event) => event.endsWith("KeyA"))).toEqual([]);
});

test("closing returns focus to the trigger only when it opened the menu", async ({ page }) => {
  await trigger(page).click();
  await page.keyboard.press("Escape");
  await expect(trigger(page)).toBeFocused();

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Alt+KeyA");
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

  // Gameplay keys reach the game instead of re-activating the trigger.
  await takeGameEvents(page);
  await page.keyboard.press("Space");
  expect(await takeGameEvents(page)).toEqual(["document-capture:Space", "down:Space", "up:Space"]);
});

test("shortcut is ignored while the player types in a page text field", async ({ page }) => {
  await page.getByRole("textbox", { name: "Chat" }).focus();
  await page.keyboard.press("Alt+KeyA");

  expect(await isMenuOpen(page)).toBe(false);
});

test("menu controls change settings and big targets stay usable", async ({ page }) => {
  await trigger(page).click();

  const preset = page.getByRole("switch", { name: "No sound" });
  await preset.click();
  await expect(preset).toBeChecked();

  // Menu size is a native radio group: arrow keys move the choice.
  const sizes = page.getByRole("radiogroup", { name: "Menu size" });
  await sizes.getByRole("radio", { name: "100%" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(sizes.getByRole("radio", { name: "125%" })).toBeChecked();

  const font = page.getByRole("switch", { name: "Readable font" });
  await font.click();
  await expect(font).toBeChecked();

  // Players click the corner drawing (the label); the native radio itself is invisible.
  const topLeft = page.getByRole("radio", { name: "Top left" });
  await topLeft.locator("..").click();
  await expect(topLeft).toBeChecked();
  await page.getByRole("button", { name: "Reset all settings" }).click();
  await expect(page.getByRole("radio", { name: "Bottom right" })).toBeChecked();
  await expect(page.getByRole("status")).toHaveText("All settings reset");

  const dialog = page.getByRole("dialog");
  for (const control of [
    ...(await dialog.getByRole("button").all()),
    ...(await dialog.getByRole("switch").all()),
  ]) {
    const box = await control.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});

test("presets the SDK cannot deliver yet are greyed out, not offered", async ({ page }) => {
  await trigger(page).click();
  const oneHand = page.getByRole("switch", { name: "One hand" });
  const photosensitivity = page.getByRole("switch", { name: "Photosensitivity" });

  for (const preset of [oneHand, photosensitivity]) {
    await expect(preset).toBeDisabled();
    await expect(preset).not.toBeChecked();
    await expect(preset).toHaveAccessibleDescription(/^Coming soon/);
  }
  await expect(page.getByRole("switch", { name: "Low vision" })).toBeEnabled();
  await expect(page.getByRole("switch", { name: "No sound" })).toBeEnabled();

  // Turned on through the API (or saved earlier): the player can still turn it off.
  await page.evaluate(() => {
    (window as unknown as FixtureWindow).sdk.togglePreset("oneHand", true);
  });
  await expect(oneHand).toBeEnabled();
  await oneHand.focus();
  await page.keyboard.press("Space");

  await expect(oneHand).not.toBeChecked();
  await expect(oneHand).toBeDisabled();
  await expect(page.getByRole("switch", { name: "Low vision" })).toBeFocused();
});
