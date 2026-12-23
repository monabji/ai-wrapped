import { chromium } from "playwright";
import { createServer } from "vite";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";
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
  p.on("pageerror", (e) => errors.push(e));
  p.on("console", (m) => m.type() === "error" && console.log(m.text()));
  await p.goto(server.resolvedUrls.local[0], { waitUntil: "networkidle" });

  assert.equal(
    await p.locator("main .metrics,select[aria-label=Year]").count(),
    0,
  );
  assert.equal(await p.getByText("Export card").count(), 0);
  assert.match(await p.getByLabel("Agent prompt").inputValue(), /2026/);
  // The default is a still scene; move to an animated one.
  while ((await p.locator(".sceneNav span").innerText()) !== "Planet")
    await p.getByRole("button", { name: "Next scene" }).click();
  const art = p.locator(".gallery canvas");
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
  await p.reload();
  await p.getByLabel("Monthly metric").selectOption("Active days");
  await p.getByLabel("Provider", { exact: true }).selectOption("cursor");
  await p.getByLabel("Provider", { exact: true }).selectOption("");
  const grid = p.locator("main .grid i");
  assert.equal(await grid.count(), 365);
  async function square(locator) {
    const rect = await locator.first().boundingBox();
    assert.ok(
      rect.width > 0 && Math.abs(rect.width - rect.height) < 0.1,
      JSON.stringify(rect),
    );
  }
  await square(grid);
  assert.equal(await p.locator("main .rank").count(), 3);
  await p.getByLabel("Monthly Start month").selectOption("8");
  assert.equal(await p.locator("main .point").count(), 4);
  await p.getByRole("button", { name: "Bar chart" }).click();
  assert.equal(await p.locator("main .columns b").count(), 4);
  await p.getByRole("button", { name: "Line chart" }).click();
  assert.equal(await p.locator(".leaders>div>div").count(), 12);
  assert.equal(await p.locator("main .timing").count(), 1);
  const totals = await p.locator("main .metrics").innerText();
  await p.getByLabel("Start month", { exact: true }).selectOption("7");
  assert.equal(await grid.count(), 153);
  assert.equal(await p.locator("main .weekday>div").count(), 7);
  assert.equal(await p.locator("main .metrics").innerText(), totals);
  await p.getByLabel("End month", { exact: true }).selectOption("7");
  assert.equal(await grid.count(), 31);
  await square(grid);
  await p.getByLabel("End month", { exact: true }).selectOption("11");
  await p.getByText("Customize", { exact: true }).click({ timeout: 3000 });
  assert.equal(await p.locator("article footer").innerText(), "tokenflex.codes");
  await p
    .locator(".options")
    .getByLabel("Start month", { exact: true })
    .selectOption("11");
  assert.equal(await p.locator("article .grid i").count(), 31);
  await p
    .locator(".options")
    .getByLabel("Start month", { exact: true })
    .selectOption("7");
  await square(p.locator("article .grid i"));
  await p.locator(".options").getByLabel("Monthly End month").selectOption("8");
  assert.equal(await p.locator("article .point").count(), 1);
  await p
    .locator(".options")
    .getByLabel("Monthly End month")
    .selectOption("11");
  assert.equal(await p.locator("article .rank").count(), 3);
  await p.getByLabel("Card chart").selectOption("time");
  assert.equal(await p.locator("article .timing>div").count(), 4);
  await p.getByLabel("Card chart").selectOption("month");
  assert.ok(
    await p
      .locator("article")
      .evaluate((el) => el.scrollHeight === el.clientHeight),
  );
  await p.getByRole("button", { name: "Kyoto dusk" }).click();
  await p.getByLabel("Tagline ideas").selectOption({ index: 1 });
  assert.equal(await p.locator("article .grid i").count(), 153);
  assert.equal(
    await p.locator("article .caption").innerText(),
    "I came. I saw. I prompted.",
  );
  await p.getByRole("checkbox", { name: "Requests" }).uncheck();
  const download = p.waitForEvent("download", { timeout: 8000 });
  await p.getByText("Download PNG").click();
  const png = await readFile(await (await download).path());
  assert.equal(png.readUInt32BE(16), 1080);
  assert.equal(png.readUInt32BE(20), 1920);
  await p.keyboard.press("Escape");
  const quick = p.waitForEvent("download", { timeout: 8000 });
  await p.getByText("Export card").click();
  await quick;
  await p.setViewportSize({ width: 390, height: 844 });
  await square(grid);
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.getByText("Manage providers").click();
  await p.getByLabel("Remove Cursor").click();
  assert.equal(await p.locator("main .metrics").count(), 0);
  await p.getByText("Connect providers").click();
  await p.locator(".source button").nth(2).click();
  await p.locator("input[type=file]").setInputFiles({
    name: "usage.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "date,tokens,requests,model\n" + 2026 + "-01-01,999,3,Test",
    ),
  });
  await p.getByText("999", { exact: true }).first().waitFor({ timeout: 2500 });
  await p.reload();
  await p.getByText("Your data").waitFor({ timeout: 2500 });
  assert.equal(await p.locator(".timing").count(), 0);
  assert.equal(await p.locator(".leaders b").first().innerText(), "Test");
  await browser.close();
  assert.deepEqual(errors, []);
} finally {
  await server.close();
}
