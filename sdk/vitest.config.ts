import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // happy-dom provides window, document, localStorage and Shadow DOM.
    environment: "happy-dom",
    include: ["test/unit/**/*.test.ts"],
    restoreMocks: true,
  },
});
