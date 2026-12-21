import { defineConfig } from "tsup";

export default defineConfig((options) => ({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: true,
  sourcemap: true,
  // In watch mode, keep the previous files until the new ones are written so the
  // demo dev server never sees a missing package.
  clean: !options.watch,
  // three is the game's; MediaPipe stays a separate package, loaded on demand (head-tracking).
  external: ["three", "@mediapipe/tasks-vision"],
}));
