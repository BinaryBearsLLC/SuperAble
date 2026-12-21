import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

/**
 * Real-browser checks of the built bundle on a fixture "game" page: SuperAble draws nothing
 * and adds nothing to the page, its settings survive a reload, and its cues come back as
 * data the game can draw. The fixture camera stands at the origin looking down -z.
 */

const SDK_BUNDLE = fileURLToPath(new URL("../../dist/index.js", import.meta.url));
const ORIGIN = "http://superable.test";

const FIXTURE = `<!doctype html>
<html>
  <body>
    <canvas id="game"></canvas>
    <script type="module">
      import { SuperAble } from "/superable.js";
      window.pageBefore = document.documentElement.outerHTML;
      const camera = { matrixWorldInverse: { elements: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] } };
      window.sdk = new SuperAble({ renderer: {}, scene: {}, camera });
    </script>
  </body>
</html>`;

interface FixtureCue {
  label: string;
  direction: { word: string } | null;
}

interface FixtureSdk {
  getConfig(): { ui: { uiScale: number }; presets: Record<string, boolean> };
  updateConfig(patch: unknown): void;
  togglePreset(id: string, force?: boolean): void;
  audio: { emitCue(cue: unknown): void; getCues(): FixtureCue[] };
}

/** Runs in the page (page.evaluate serializes callbacks, so no outer variables). */
type FixtureWindow = Window & { sdk: FixtureSdk; pageBefore: string };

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

test("adds nothing to the page and keeps settings across a reload", async ({ page }) => {
  const unchanged = await page.evaluate(() => {
    const win = window as unknown as FixtureWindow;
    win.sdk.updateConfig({ ui: { uiScale: 1.5 } });
    win.sdk.togglePreset("noAudio");
    return document.documentElement.outerHTML === win.pageBefore;
  });
  expect(unchanged).toBe(true);

  await page.reload();
  await page.waitForFunction(() => "sdk" in window);

  const config = await page.evaluate(() => (window as unknown as FixtureWindow).sdk.getConfig());
  expect(config.ui.uiScale).toBe(1.5);
  expect(config.presets.noAudio).toBe(true);
});

test("cues come back as data with their direction, then expire", async ({ page }) => {
  const cues = await page.evaluate(() => {
    const { sdk } = window as unknown as FixtureWindow;
    sdk.togglePreset("noAudio");
    sdk.audio.emitCue({
      label: "Door creaks",
      position: { x: 6, y: 0, z: 0 },
      category: "environment",
      durationMs: 300,
    });
    sdk.audio.emitCue({ label: "Footsteps", position: { x: 0, y: 0, z: 5 }, category: "danger" });
    return sdk.audio.getCues();
  });
  expect(cues.map((cue) => [cue.label, cue.direction?.word])).toEqual([
    ["Door creaks", "right"],
    ["Footsteps", "behind"],
  ]);

  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as FixtureWindow).sdk.audio.getCues().length)
    )
    .toBe(1);
});
