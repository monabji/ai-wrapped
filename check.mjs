import { chromium } from "playwright";
import { createServer } from "vite";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";
import { encodeHandoff } from "./handoff.js";
const server = await createServer({ server: { port: 0 } });
await server.listen();
const errors = [];
try {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM ||
      (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  });
  const p = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e));
  p.on("console", (m) => m.type() === "error" && console.log(m.text()));
  await p.goto(server.resolvedUrls.local[0], { waitUntil: "networkidle" });

  assert.equal(
    await p.locator("main > .metrics,select[aria-label=Year]").count(),
    0,
  );
  assert.equal(await p.getByText("Share card").count(), 0);
  // The start page shows an example card, marked as such.
  assert.equal(await p.locator(".heroCard article.wide").count(), 1);
  assert.equal(await p.locator(".exampleTag").count(), 1);
  assert.match(await p.getByLabel("Agent prompt").inputValue(), /2026/);
  // The card's accent follows the scene. The rest of the site keeps its own.
  const siteAccent = () =>
    p.evaluate(() =>
      ["header", "main", ".startPath"]
        .map((sel) =>
          getComputedStyle(document.querySelector(sel)).getPropertyValue(
            "--accent",
          ),
        )
        .join(),
    );
  const site = await siteAccent();
  const accent = () =>
    p
      .locator(".heroCard article")
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--accent"));
  const seen = [await accent()];
  for (let i = 0; i < 3; i++) {
    await p.getByRole("button", { name: "Next scene" }).click();
    seen.push(await accent());
  }
  assert.equal(new Set(seen).size, 4, seen.join());
  assert.equal(await siteAccent(), site);
  await p.getByRole("button", { name: "Customize your card" }).click();
  await p.getByLabel("Search providers").waitFor();
  assert.equal(await p.getByLabel("Card caption").count(), 0);
  await p.keyboard.press("Escape");
  // Color scenes play over their saved still.
  const overlay = p.locator(".gallery .panorama canvas.overlay");
  const colorFrame = () => overlay.evaluate((canvas) => canvas.toDataURL());
  await p.waitForFunction(
    () => document.querySelector(".gallery canvas.overlay").width !== 300,
  );
  const before = await colorFrame();
  await p.waitForTimeout(500);
  assert.notEqual(before, await colorFrame());
  while ((await p.locator(".sceneNav span").innerText()) !== "Planet")
    await p.getByRole("button", { name: "Next scene" }).click();
  const art = p.locator(".gallery .panorama canvas");
  const frame = () => art.evaluate((canvas) => canvas.toDataURL());
  await p.getByRole("button", { name: "Pause animation" }).click();
  const still = await frame();
  await p.waitForTimeout(300);
  assert.equal(still === (await frame()), true);
  await p.getByRole("button", { name: "Play animation" }).click();
  await p.waitForTimeout(400);
  assert.equal(still !== (await frame()), true);
  await p.emulateMedia({ reducedMotion: "reduce" });
  const reduced = await frame();
  await p.waitForTimeout(300);
  assert.equal(reduced === (await frame()), true);
  await p.emulateMedia({ reducedMotion: "no-preference" });
  for (const scene of [
    "Black hole",
    "Bonsai",
    "Sleeping cat",
    "Landscape",
    "Synthwave",
    "Sunset",
  ]) {
    await p.getByRole("button", { name: "Next scene" }).click();
    assert.equal(await p.locator(".sceneNav span").innerText(), scene);
    assert.ok(
      await art.evaluate((c) =>
        c
          .getContext("2d")
          .getImageData(0, 0, c.width, c.height)
          .data.some((x) => x > 0),
      ),
    );
  }
  await p.getByRole("button", { name: "Previous scene" }).click();
  await p.evaluate(() => {
    localStorage.wrapped = JSON.stringify({
      2026: {
        cursor: ["A", "B", "C"].map((model, i) => ({
          date: "2026-08-01",
          tokens: 100 + i,
          requests: 1,
          model,
          timeBands: [100 + i, 0, 0, 0],
        })),
      },
    });
  });
  // The slow exports run next to the other checks, each on a page of its own.
  const usage = await p.evaluate(() => localStorage.wrapped);
  async function exported(format) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1050 },
    });
    page.on("pageerror", (e) => errors.push(e));
    await page.addInitScript((usage) => {
      localStorage.wrapped = usage;
      localStorage.design = JSON.stringify({
        scene: "kyoto-dusk",
        size: "story",
      });
    }, usage);
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByText("Customize", { exact: true }).click();
    await page
      .getByLabel("File type")
      .getByRole("button", { name: format })
      .click();
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 60000 }),
      page.getByText("Download " + format, { exact: true }).click(),
    ]);
    const file = await readFile(await download.path());
    await page.close();
    return file;
  }
  const animations = Promise.all([exported("GIF"), exported("video")]);
  animations.catch(() => {}); // reported where it is awaited
  await p.reload();
  await p.getByLabel("Monthly metric").selectOption("Active days");
  await p
    .getByLabel("Provider", { exact: true })
    .selectOption("grokbuild-local");
  await p.getByLabel("Provider", { exact: true }).selectOption("");
  const grid = p.locator("main > .activity .grid i");
  assert.equal(await grid.count(), 365);
  async function square(locator) {
    const rect = await locator.first().boundingBox();
    assert.ok(
      rect.width > 0 && Math.abs(rect.width - rect.height) < 0.1,
      JSON.stringify(rect),
    );
  }
  await square(grid);
  assert.equal(await p.locator("main > .bottom .rank").count(), 3);
  await p.getByLabel("Monthly Start month").selectOption("8");
  assert.equal(await p.locator("main > .bottom .point").count(), 4);
  await p.getByRole("button", { name: "Bar chart" }).click();
  assert.equal(await p.locator("main > .bottom .columns b").count(), 4);
  await p.getByRole("button", { name: "Line chart" }).click();
  assert.equal(await p.locator(".leaders>div>div").count(), 12);
  assert.equal(await p.locator("main > .insights .timing").count(), 1);
  const totals = await p.locator("main > .metrics").innerText();
  await p.getByLabel("Start month", { exact: true }).selectOption("7");
  assert.equal(await grid.count(), 153);
  assert.equal(await p.locator("main > .activity .weekday>div").count(), 7);
  assert.equal(await p.locator("main > .metrics").innerText(), totals);
  await p.getByLabel("End month", { exact: true }).selectOption("7");
  assert.equal(await grid.count(), 31);
  await square(grid);
  await p.getByLabel("End month", { exact: true }).selectOption("11");
  await p.getByText("Customize", { exact: true }).click({ timeout: 3000 });
  assert.equal(await p.locator(".exampleTag").count(), 0);
  const size = (name) =>
    p.getByLabel("Card size").getByRole("button", { name }).click();
  const choices = p.getByLabel("Card size").getByRole("button");
  assert.deepEqual(
    (await choices.allInnerTexts()).map((text) => text.trim()),
    ["Story", "Post", "Wide"],
  );
  assert.equal(await choices.first().getAttribute("aria-pressed"), "true");
  await size(/Story/);
  assert.equal(
    await p.locator("dialog article footer").innerText(),
    "tokenflex.codes",
  );
  const tab = (name) => p.getByRole("tab", { name }).click();
  const month = (name, strip = "Months on your card") =>
    p
      .getByRole("group", { name: strip })
      .getByRole("button", { name: new RegExp("^" + name) });
  const cells = p.locator("dialog article .grid i");
  const points = p.locator("dialog article .point");
  // The page has different months for its two charts, and so does the card.
  await tab(/^Months/);
  await month("Dec", "Activity months").click();
  assert.equal(await cells.count(), 31);
  assert.equal(await points.count(), 4);
  // A second click extends the first one.
  await month("Aug", "Activity months").click();
  assert.equal(await cells.count(), 153);
  await square(cells);
  await month("Sep", "Monthly usage months").click();
  assert.equal(await points.count(), 1);
  await p.getByRole("checkbox", { name: "Same months" }).check();
  assert.equal(await points.count(), 5);
  await p.getByRole("button", { name: "Full year" }).click();
  assert.equal(await cells.count(), 365);
  assert.equal(await points.count(), 12);
  // Dragging an end of the selection moves it.
  const [from, to] = [
    await month("Jan").boundingBox(),
    await month("Aug").boundingBox(),
  ];
  await p.mouse.move(from.x + 5, from.y + 20);
  await p.mouse.down();
  await p.mouse.move(to.x + 5, to.y + 20, { steps: 6 });
  await p.mouse.up();
  assert.equal(await cells.count(), 153);
  assert.equal(await points.count(), 5);
  assert.equal(await p.locator("dialog article .rank").count(), 3);
  // A click on the card opens the settings of that part.
  await p.locator("dialog article .models").click();
  const style = p.getByRole("group", { name: "Chart style" });
  await style.getByRole("button", { name: "Time of day" }).click();
  assert.equal(await p.locator("dialog article .timing>div").count(), 4);
  await style.getByRole("button", { name: "Line" }).click();
  assert.ok(
    await p
      .locator("dialog article")
      .evaluate((el) => el.scrollHeight === el.clientHeight),
  );
  // Nothing in the editor scrolls, on a large screen or a small laptop, even with
  // separate months for both charts.
  await tab(/^Months/);
  await p.getByRole("checkbox", { name: "Same months" }).uncheck();
  for (const height of [680, 1050]) {
    await p.setViewportSize({ width: 1280, height });
    for (const name of [/^Background/, /^Months/, /^Stats/, /^Text/]) {
      await tab(name);
      if (name.test("Months"))
        await month("Oct", "Monthly usage months").click();
      assert.deepEqual(
        await p
          .locator("dialog, dialog .editor *:not(.cardFrame *)")
          .evaluateAll((all) =>
            all
              .filter(
                (el) =>
                  el.scrollHeight > el.clientHeight + 1 &&
                  /auto|scroll/.test(getComputedStyle(el).overflowY),
              )
              .map((el) => el.className),
          ),
        [],
        height + " " + name,
      );
    }
  }
  await p.setViewportSize({ width: 1440, height: 1050 });
  await tab(/^Background/);
  // It opened on the line art the page was showing.
  const type = p.getByRole("group", { name: "Background type" });
  await type.getByRole("button", { name: "Color" }).click();
  const swatches = p.locator(".swatches button");
  assert.equal(await swatches.count(), 12);
  const names = new Set();
  for (let i = 0; i < 4; i++) {
    for (const label of await swatches.evaluateAll((all) =>
      all.map((el) => el.ariaLabel),
    ))
      names.add(label);
    await p.getByRole("button", { name: "Next backgrounds" }).click();
  }
  assert.equal(names.size, 45);
  await p.getByRole("button", { name: "Kyoto dusk" }).click();
  const formats = p.getByLabel("File type").getByRole("button");
  assert.deepEqual(
    (await formats.allInnerTexts()).map((text) => text.trim()),
    ["GIF", "PNG", "Video"],
  );
  assert.equal(await formats.first().getAttribute("aria-pressed"), "true");
  assert.equal(
    await p.getByRole("button", { name: "Pause", exact: true }).count(),
    1,
  );
  await formats.nth(1).click();
  await tab(/^Text/);
  await p.getByRole("button", { name: "I came. I saw. I prompted." }).click();
  assert.equal(await cells.count(), 153);
  assert.equal(
    await p.locator("dialog article .caption").innerText(),
    "I came. I saw. I prompted.",
  );
  await tab(/^Stats/);
  await p.getByRole("checkbox", { name: "Requests" }).uncheck();
  const download = p.waitForEvent("download", { timeout: 8000 });
  await p.getByText("Download PNG").click();
  const png = await readFile(await (await download).path());
  assert.equal(png.readUInt32BE(16), 1080);
  assert.equal(png.readUInt32BE(20), 1920);
  const context = p.context();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await context.route(/x\.com|instagram\.com/, (route) =>
    route.fulfill({ body: "ok" }),
  );
  const clipboard = () =>
    p.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const image = await createImageBitmap(await item.getType("image/png"));
      return [image.width, image.height];
    });
  await size(/Wide/);
  await p.getByRole("button", { name: "Copy image" }).click();
  await p.getByText("Image copied.").waitFor({ timeout: 8000 });
  assert.deepEqual(await clipboard(), [1600, 900]);
  await size(/Post/);
  const popup = p.waitForEvent("popup", { timeout: 8000 });
  await p.getByRole("button", { name: "Post to X" }).click();
  const post = new URL((await popup).url());
  assert.equal(post.pathname, "/intent/post");
  assert.equal(post.searchParams.get("url"), "https://tokenflex.codes");
  assert.match(post.searchParams.get("text"), /303 tokens, 1 active day/);
  await p.bringToFront();
  assert.deepEqual(await clipboard(), [1080, 1350]);
  // Hidden numbers stay out of the post.
  await p.getByRole("checkbox", { name: "Total tokens" }).uncheck();
  const secret = p.waitForEvent("popup", { timeout: 8000 });
  await p.getByRole("button", { name: "Post to X" }).click();
  assert.doesNotMatch(
    new URL((await secret).url()).searchParams.get("text"),
    /303/,
  );
  await p.bringToFront();
  await size(/Wide/);
  const saved = p.waitForEvent("download", { timeout: 8000 });
  await p.getByRole("button", { name: "Post to Instagram" }).click();
  const feed = await readFile(await (await saved).path());
  assert.deepEqual(
    [feed.readUInt32BE(16), feed.readUInt32BE(20)],
    [1080, 1350],
  );
  await p.bringToFront();
  await p.keyboard.press("Escape");
  await p.setViewportSize({ width: 390, height: 844 });
  await square(grid);
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.getByText("Manage providers").click();
  await p.getByLabel("Remove Grok Build + Bot").click();
  assert.equal(await p.locator("main > .metrics").count(), 0);
  await p.getByText("Connect providers").click();
  await p.locator(".source button").nth(2).click();
  await p.locator("input[type=file]").setInputFiles({
    name: "usage.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "date,tokens,requests,model\n" + 2026 + "-01-01,999,3,Test",
    ),
  });
  await p
    .locator("main > .metrics")
    .getByText("999", { exact: true })
    .waitFor({ timeout: 2500 });
  await p.reload();
  await p
    .locator("main > .metrics")
    .getByText("999", { exact: true })
    .waitFor({ timeout: 2500 });
  assert.equal(await p.locator("main > .insights .timing").count(), 0);
  assert.equal(await p.locator(".leaders b").first().innerText(), "Test");
  // The hosted site copies a command, then waits for the tab that the command opens.
  const hosted = await createServer({ mode: "hosted", server: { port: 0 } });
  await hosted.listen();
  try {
    const url = hosted.resolvedUrls.local[0];
    const visitor = await browser.newContext({
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const first = await visitor.newPage();
    first.on("pageerror", (e) => errors.push(e));
    await first.goto(url);
    await first.getByRole("button", { name: "Connect everything" }).click();
    await first.getByText("Waiting for your results").waitFor();
    assert.match(
      await first.evaluate(() => navigator.clipboard.readText()),
      /connect\.mjs \| node/,
    );
    const link = await encodeHandoff({
      "claude-local": [
        { date: "2026-02-10", model: "a", tokens: 5, requests: 1 },
      ],
    });
    const second = await visitor.newPage();
    await second.goto(url + link);
    await first.getByText("Your usage is on this page now").waitFor();
    assert.equal(await first.locator("main > .metrics").count(), 1);
    assert.equal(await first.locator(".working").count(), 0);
    await visitor.close();
  } finally {
    await hosted.close();
  }
  const [gif, video] = await animations;
  assert.equal(gif.toString("ascii", 0, 6), "GIF89a");
  assert.deepEqual([gif.readUInt16LE(6), gif.readUInt16LE(8)], [1080, 1920]);
  assert.ok(
    video.toString("latin1", 4, 8) === "ftyp" ||
      video.readUInt32BE(0) === 0x1a45dfa3,
  );
  await browser.close();
  assert.deepEqual(errors, []);
} finally {
  await server.close();
}
