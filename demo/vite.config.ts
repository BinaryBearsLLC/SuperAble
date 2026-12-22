import { defineConfig } from "vite";

export default defineConfig({
  // Relative addresses: the built demo works in any folder of any static host.
  base: "./",
  server: {
    port: 5173,
  },
});
