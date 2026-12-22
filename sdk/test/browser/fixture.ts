import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";

/**
 * Serves a fixture "game" page to the test browser: the page's HTML, the built SDK at
 * /superable.js and Three.js (the installed one, or another folder) under /three/. Put
 * `IMPORT_MAP` in the page's head so that the SDK's `import ... from "three"` resolves.
 */

const SDK_BUNDLE = fileURLToPath(new URL("../../dist/index.js", import.meta.url));
const require = createRequire(import.meta.url);
/** Folder of an installed Three.js package: "three", or "three-oldest" (start of the peer range). */
export const getThreeFolder = (packageName = "three"): string =>
  dirname(dirname(require.resolve(packageName)));
export const THREE_FOLDER = getThreeFolder();

export const ORIGIN = "http://superable.test";

export const IMPORT_MAP = `<script type="importmap">
  { "imports": { "three": "/three/build/three.module.js", "three/addons/": "/three/examples/jsm/" } }
</script>`;

export async function serveFixture(
  page: Page,
  html: string,
  threeFolder = THREE_FOLDER,
  query = ""
): Promise<void> {
  await page.route(`${ORIGIN}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/superable.js") {
      return route.fulfill({ contentType: "text/javascript", body: readFileSync(SDK_BUNDLE) });
    }
    if (pathname.startsWith("/three/")) {
      const file = normalize(join(threeFolder, pathname.slice("/three/".length)));
      if (!file.startsWith(threeFolder)) {
        return route.fulfill({ status: 403, body: "" });
      }
      if (!existsSync(file)) {
        return route.fulfill({ status: 404, body: "" });
      }
      return route.fulfill({ contentType: "text/javascript", body: readFileSync(file) });
    }
    return route.fulfill({ contentType: "text/html", body: html });
  });
  await page.goto(`${ORIGIN}/${query}`);
}
