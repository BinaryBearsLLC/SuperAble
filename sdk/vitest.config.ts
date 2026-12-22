import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The bridge file in skills/ imports the package by its name, as a game does.
  resolve: { alias: { superable: fileURLToPath(new URL("src/index.ts", import.meta.url)) } },
  test: {
    // happy-dom provides window, document and localStorage.
    environment: "happy-dom",
    include: ["test/unit/**/*.test.ts"],
    restoreMocks: true,
  },
});
