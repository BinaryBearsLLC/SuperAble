import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  {
    ignores: [
      "**/dist/",
      "site/",
      "playwright-report/",
      "test-results/",
      "blob-report/",
      "coverage/",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        projectService: {
          allowDefaultProject: ["*.js", "playwright.config.ts", "playwright.firefox.config.ts"],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { ...globals.node } },
  },

  // --- AGENTS.md golden rules, enforced automatically ---
  {
    files: ["sdk/src/**/*.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/demo", "**/demo/**"],
              message: "sdk/ must never import from demo/ (AGENTS.md rule 1).",
            },
          ],
          paths: [
            {
              name: "@mediapipe/tasks-vision",
              allowTypeImports: true,
              message:
                "Load @mediapipe/tasks-vision with a dynamic import() only when webcam head-tracking is turned on: 0 bytes when off (AGENTS.md rule 3).",
            },
          ],
        },
      ],
      // The SDK must not write to the host game's console unless asked (debug option).
      "no-console": ["error", { allow: ["info", "warn", "error"] }],
    },
  },
  {
    files: ["demo/**/*.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/sdk", "**/sdk/**", "superable/*"],
              message:
                'demo/ must import the SDK only through its public entry: import { SuperAble } from "superable" (AGENTS.md rule 1).',
            },
          ],
        },
      ],
    },
  }
);
