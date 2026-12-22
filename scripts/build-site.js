/**
 * Puts everything a static host needs in `site/`: the demo at the root and, next to it, the
 * SDK for people and AI agents who want to try it without npm.
 *
 *   /                          the demo
 *   /llms.txt, /llms-full.txt  the guide for AI agents, and the same with every page inside
 *   /skills, /dist/index.d.ts  what llms.txt links to
 *   /superable-<version>.tgz   the package: npm install https://<host>/superable-<version>.tgz
 *
 * Run it with `npm run build:site`, which builds the SDK and the demo first.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const sdk = join(root, "sdk");
const site = join(root, "site");

rmSync(site, { recursive: true, force: true });
cpSync(join(root, "demo/dist"), site, { recursive: true });
cpSync(join(sdk, "llms.txt"), join(site, "llms.txt"));
cpSync(join(sdk, "skills"), join(site, "skills"), { recursive: true });
mkdirSync(join(site, "dist"));
cpSync(join(sdk, "dist/index.d.ts"), join(site, "dist/index.d.ts"));
execFileSync("npm", ["pack", "--pack-destination", site], { cwd: sdk, stdio: "inherit" });

const pages = [
  "llms.txt",
  "skills/superable/SKILL.md",
  "skills/superable/retrofit.md",
  "skills/superable/react-three-fiber.md",
  "skills/superable/a11yBridge.ts",
  "dist/index.d.ts",
];
const full = pages.map((page) => {
  const text = readFileSync(join(site, page), "utf8").trim();
  const body = page.endsWith(".ts") ? `\`\`\`ts\n${text}\n\`\`\`` : text;
  return `<!-- ${page} -->\n\n${body}\n`;
});
writeFileSync(join(site, "llms-full.txt"), full.join("\n"));
