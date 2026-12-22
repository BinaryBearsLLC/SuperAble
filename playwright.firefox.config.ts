import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

/**
 * The browser tests again, in Firefox: `npm run test:firefox`. CI runs them in a job of their own.
 *
 * They use Playwright's Firefox (`npx playwright install firefox`), or the one installed on the
 * machine: `FIREFOX_PATH=/path/to/firefox npm run test:firefox`. On Linux, Firefox has WebGL only
 * with a window: `xvfb-run -a npm run test:firefox -- --headed`.
 */
const installed = process.env.FIREFOX_PATH;

export default defineConfig({
  forbidOnly: base.forbidOnly,
  reporter: base.reporter,
  webServer: base.webServer,
  timeout: 60_000,
  // Each test needs the keyboard focus, which only one window has.
  workers: 1,
  use: {
    ...devices["Desktop Firefox"],
    browserName: "firefox",
    trace: "off",
    ...(installed ? { channel: "moz-firefox" } : {}),
    launchOptions: {
      ...(installed ? { executablePath: installed } : {}),
      firefoxUserPrefs: {
        // Also without a graphics card (CI).
        "webgl.force-enabled": true,
        // A fake camera that needs no permission prompt, for the head-tracking tests.
        "media.navigator.streams.fake": true,
        "media.navigator.permission.disabled": true,
      },
    },
  },
  projects: [
    { name: "sdk", testDir: "sdk/test/browser" },
    { name: "demo", testDir: "demo/e2e", use: { baseURL: "http://localhost:4173" } },
  ],
});
