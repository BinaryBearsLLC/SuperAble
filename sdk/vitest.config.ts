import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // happy-dom provides window, document and localStorage.
    environment: "happy-dom",
    include: ["test/unit/**/*.test.ts"],
    restoreMocks: true,
  },
});
