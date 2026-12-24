#!/usr/bin/env node
import { parseArgs } from "node:util";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { scanHistory } from "./server.mjs";
import { importFiles } from "./imports.js";
import {
  analyze,
  localTools as ids,
  sources,
  wrappedYear as year,
} from "./stats.js";
import { scenes, isColor } from "./scenes.js";

const sizes = {
  story: [1080, 1920],
  post: [1080, 1350],
  wide: [1600, 900],
};

async function run() {
  const { values: args } = parseArgs({
    options: Object.fromEntries(
      ["year", "provider", "cursor", "file", "scene", "size", "output"].map(
        (k) => [
          k,
          // --file and --cursor repeat, one export per account.
          { type: "string", multiple: k === "file" || k === "cursor" },
        ],
      ),
    ),
  });
  if (/^(cursor|grokbot)$/.test(args.provider)) args.provider = "grokbuild";
  if (args.year !== undefined && Number(args.year) !== year)
    throw Error("AI Wrapped only supports 2026.");
  if (args.scene && !Object.hasOwn(scenes, args.scene))
    throw Error("Choose a scene: " + Object.keys(scenes).join(", "));
  const size = args.size ?? "story";
  if (!Object.hasOwn(sizes, size))
    throw Error("Choose a size: " + Object.keys(sizes).join(", "));
  if (
    args.provider &&
    !ids.includes(args.provider) &&
    !Object.hasOwn(sources, args.provider)
  )
    throw Error("Unknown provider");
  if (
    args.provider &&
    !ids.includes(args.provider) &&
    !args.file &&
    !args.cursor
  )
    throw Error("Supply --file with a usage export");
  const out = resolve(args.output || "ai-wrapped-" + year + ".png");
  if (!out.endsWith(".png") || existsSync(out))
    throw Error("Choose a new PNG path with --output");
  const data = {};
  const exports = (paths) =>
    paths.map((path) => ({
      name: basename(path),
      text: () => readFile(path, "utf8"),
    }));
  const notes = [];
  for (const id of ids) {
    if (args.file || (args.provider && args.provider !== id)) continue;
    if (args.cursor && id === "grokbuild") continue; // use the file instead
    try {
      const rows = await scanHistory(id + "-local", year, notes);
      if (rows.length) data[id + "-local"] = rows;
      else if (args.provider) console.warn("No " + id + " usage in " + year);
    } catch (e) {
      // Most people use a few of these tools, so the others are not worth a line.
      if (args.provider || e.status !== 404)
        console.warn(
          "Skipped " +
            id +
            ": " +
            (e.status ? e.message : "could not read local history"),
        );
    }
  }
  for (const note of notes) console.warn(note);
  if (args.cursor && (!args.provider || args.provider === "grokbuild")) {
    const id = "grokbuild-local";
    data[id] = await importFiles(exports(args.cursor), id, year);
  }
  if (args.file) {
    const id = ids.includes(args.provider)
      ? args.provider + "-local"
      : args.provider || "other";
    data[id] = await importFiles(exports(args.file), id, year);
  }
  const stats = analyze(data, year);
  if (!stats.active) throw Error("No 2026 usage found.");
  const root = fileURLToPath(new URL("./site/", import.meta.url));
  const executablePath = [
    process.env.CHROMIUM,
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    join(
      process.env.PROGRAMFILES || "C:/Program Files",
      "Google/Chrome/Application/chrome.exe",
    ),
    chromium.executablePath(),
  ].find((p) => p && existsSync(p));
  if (!executablePath)
    throw Error("Set CHROMIUM to a Chrome or Chromium executable.");
  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    // Serve bundled files from memory-intercepted routes. No listening port or live website.
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== "https://tokenflex.codes") return route.abort();
      const path = resolve(
        root,
        "." + (u.pathname === "/" ? "/index.html" : u.pathname),
      );
      if (!path.startsWith(root) || !existsSync(path)) return route.abort();
      return route.fulfill({ path });
    });
    await page.addInitScript(
      ({ data, year }) =>
        (localStorage.wrapped = JSON.stringify({ [year]: data })),
      { data, year },
    );
    await page.goto("https://tokenflex.codes/");

    await page.locator("main > .metrics").waitFor({ timeout: 5000 });
    await page.getByText("Customize", { exact: true }).click();
    await page
      .getByRole("group", { name: "Card size" })
      .getByRole("button", { name: new RegExp("^" + size, "i") })
      .click();
    if (args.scene) {
      await page
        .getByRole("tab", {
          name: isColor(args.scene) ? "Color" : "Monochrome",
        })
        .click();
      await page
        .getByRole("button", { name: scenes[args.scene], exact: true })
        .click();
    }
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 15000 }),
      page.getByText("Download PNG", { exact: true }).click(),
    ]);
    const png = await readFile(await download.path());
    if (
      png.toString("ascii", 1, 4) !== "PNG" ||
      png.readUInt32BE(16) !== sizes[size][0] ||
      png.readUInt32BE(20) !== sizes[size][1]
    )
      throw Error("PNG export verification failed");
    await writeFile(out, png, { flag: "wx" });
    console.log(
      JSON.stringify({
        file: out,
        year,
        providers: Object.keys(data),
        tokens: stats.tokens,
        activeDays: stats.active,
      }),
    );
  } finally {
    await browser.close();
  }
}
run().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
