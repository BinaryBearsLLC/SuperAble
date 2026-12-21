import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

/**
 * Real-browser checks for captions, the sound radar and the Sound / Game menu controls.
 * The fixture camera stands at the origin looking down -z (identity view matrix).
 */

const SDK_BUNDLE = fileURLToPath(new URL("../../dist/index.js", import.meta.url));
const ORIGIN = "http://superable.test";

const FIXTURE = `<!doctype html>
<html>
  <body>
    <script type="module">
      import { SuperAble } from "/superable.js";
      const camera = { matrixWorldInverse: { elements: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] } };
      window.sdk = new SuperAble({ renderer: {}, scene: {}, camera });
    </script>
  </body>
</html>`;

interface FixtureSdk {
  updateConfig(patch: unknown): void;
  audio: {
    emitCue(cue: unknown): void;
    getGain(channel: string): number;
  };
  pace: { isPaused(): boolean; getDelta(raw: number): number };
}

/** Runs in the page (page.evaluate serializes callbacks, so no outer variables). */
type FixtureWindow = Window & { sdk: FixtureSdk };

test.beforeEach(async ({ page }) => {
  await page.route(`${ORIGIN}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    return pathname === "/superable.js"
      ? route.fulfill({ contentType: "text/javascript", body: readFileSync(SDK_BUNDLE) })
      : route.fulfill({ contentType: "text/html", body: FIXTURE });
  });
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction(() => "sdk" in window);
});

test("a cue shows a caption and a radar marker on the side of its source", async ({ page }) => {
  await page.evaluate(() => {
    const a11y = (window as unknown as FixtureWindow).sdk;
    a11y.updateConfig({ paceAudio: { captionsEnabled: true, soundRadarEnabled: true } });
    a11y.audio.emitCue({
      label: "Door creaks",
      position: { x: 6, y: 0, z: 0 },
      category: "environment",
    });
  });

  const caption = page.locator(".sa-caption");
  await expect(caption).toBeVisible();
  await expect(caption).toContainText("Door creaks");
  await expect(caption.locator(".sa-caption-where")).toHaveText("right");

  const marker = await page.locator(".sa-marker").boundingBox();
  const viewport = page.viewportSize()!;
  expect(marker!.x).toBeGreaterThan(viewport.width / 2);
  expect(Math.abs(marker!.y + marker!.height / 2 - viewport.height / 2)).toBeLessThan(60);

  // Gone after its lifetime (captions last the longest: 4 s).
  await expect(caption).toHaveCount(0, { timeout: 6000 });
  await expect(page.locator(".sa-marker")).toHaveCount(0);
});

test("Sound and Game controls drive getGain and the pause", async ({ page }) => {
  await page.keyboard.press("Alt+KeyA");

  await page.getByRole("slider", { name: "Effects" }).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("slider", { name: "Effects" })).toHaveAttribute(
    "aria-valuetext",
    "90%"
  );
  expect(
    await page.evaluate(() => (window as unknown as FixtureWindow).sdk.audio.getGain("sfx"))
  ).toBeCloseTo(0.9);

  await page
    .getByRole("radiogroup", { name: "Speed" })
    .getByRole("radio", { name: "50%", exact: true })
    .locator("..")
    .click();
  expect(
    await page.evaluate(() => (window as unknown as FixtureWindow).sdk.pace.getDelta(0.02))
  ).toBeCloseTo(0.01);

  await page.getByRole("switch", { name: "Pause game" }).click();
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).sdk.pace.isPaused())).toBe(
    true
  );
});
