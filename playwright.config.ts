import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests. Run with `npm run test:e2e` (builds sdk/ and demo/ first).
 * - sdk:  real-browser checks of the SDK on a fixture page (sdk/test/browser).
 * - sdk-oldest-three: the visual checks again, with the oldest supported Three.js.
 * - demo: smoke tests of the built hostile demo served by `vite preview` (demo/e2e).
 */
const DEMO_URL = "http://localhost:4173";
/** Software WebGL, so Three.js draws on machines without a graphics card (CI). */
const WEBGL = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"];

export default defineConfig({
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    trace: "off",
  },
  projects: [
    {
      name: "sdk",
      testDir: "sdk/test/browser",
      use: { launchOptions: { args: WEBGL } },
    },
    {
      // The same pixels with the oldest Three.js the package accepts (its peer range).
      name: "sdk-oldest-three",
      testDir: "sdk/test/browser",
      testMatch: "visual.spec.ts",
      metadata: { three: "three-oldest" },
      use: { launchOptions: { args: WEBGL } },
    },
    {
      name: "demo",
      testDir: "demo/e2e",
      use: {
        baseURL: DEMO_URL,
        // A fake camera that needs no permission prompt, for the head-tracking tests.
        launchOptions: {
          args: [...WEBGL, "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
        },
      },
    },
  ],
  webServer: {
    command: "npm run preview --workspace=demo -- --port 4173 --strictPort",
    url: DEMO_URL,
    reuseExistingServer: !process.env.CI,
  },
});
