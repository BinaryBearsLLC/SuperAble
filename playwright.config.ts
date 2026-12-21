import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests. Run with `npm run test:e2e` (builds sdk/ and demo/ first).
 * - sdk:  real-browser checks of the SDK on a fixture page (sdk/test/browser).
 * - demo: smoke tests of the built hostile demo served by `vite preview` (demo/e2e).
 */
const DEMO_URL = "http://localhost:4173";

export default defineConfig({
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    trace: "off",
  },
  projects: [
    { name: "sdk", testDir: "sdk/test/browser" },
    {
      name: "demo",
      testDir: "demo/e2e",
      use: {
        baseURL: DEMO_URL,
        // Software WebGL so the Three.js demo renders on machines without a GPU (CI), and a
        // fake camera that needs no permission prompt for the head-tracking tests.
        launchOptions: {
          args: [
            "--use-gl=swiftshader",
            "--enable-unsafe-swiftshader",
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
          ],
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
