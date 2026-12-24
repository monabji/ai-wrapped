import { cp, mkdir, writeFile, readFile, copyFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { build } from "vite";
const dir = resolve("dist/agent");
await mkdir(dir, { recursive: true });
for (const file of [
  "flex.mjs",
  "antigravity.js",
  "gemini.js",
  "grok.js",
  "grok-build.mjs",
  "logs.mjs",
  "mistral.js",
  "sqlite.mjs",
  "t3-code.mjs",
  "tools.mjs",
  "zstd.js",
  "claude-stats.js",
  "codex-account.mjs",
  "server.mjs",
  "imports.js",
  "stats.js",
  "scenes.js",
])
  await copyFile(file, dir + "/" + file);
await cp("dist/hosted", dir + "/site", {
  recursive: true,
  filter: (path) => !path.endsWith(".tgz"),
});
const dependencies = {};
for (const dep of ["playwright-core", "papaparse", "fzstd"])
  dependencies[dep] = JSON.parse(
    await readFile("node_modules/" + dep + "/package.json", "utf8"),
  ).version;
await writeFile(
  dir + "/package.json",
  JSON.stringify({
    name: "tokenflex-local",
    version: "1.0.0",
    type: "module",
    bin: { tokenflex: "flex.mjs" },
    files: ["*.mjs", "*.js", "site"],
    dependencies,
  }),
);
const file = execFileSync(
  process.platform === "win32" ? "npm.cmd" : "npm",
  ["pack", "--silent"],
  { cwd: dir, encoding: "utf8" },
).trim();
await copyFile(dir + "/" + file, "dist/hosted/tokenflex.tgz");
await copyFile("skills/tokenflex/SKILL.md", "dist/hosted/skill.md");
await build({
  configFile: false,
  publicDir: false,
  logLevel: "warn",
  ssr: { noExternal: true },
  build: {
    ssr: "connect.mjs",
    outDir: "dist/hosted",
    emptyOutDir: false,
    minify: false,
    rolldownOptions: {
      output: { entryFileNames: "connect.mjs", codeSplitting: false },
    },
  },
});
const connector = await readFile("dist/hosted/connect.mjs", "utf8");
// Windows PowerShell pipes ASCII only.
if (/[^\x00-\x7f]/.test(connector))
  throw Error("connect.mjs must stay ASCII-only");
// It runs from a pipe, where nothing else can be loaded.
const loaded = [
  ...connector.matchAll(/^import\b[^;]*?["']([^"']+)["'];?$/gm),
  ...connector.matchAll(/\bimport\(["']([^"']+)["']\)/g),
].map(([, name]) => name);
if (!loaded.length || !loaded.every((name) => name.startsWith("node:")))
  throw Error("connect.mjs must contain everything it needs: " + loaded);
