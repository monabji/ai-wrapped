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

  await p.getByLabel("Monthly metric").selectOption("Active days");
  await p.getByLabel("Provider", { exact: true }).selectOption("cursor");
  await p.getByLabel("Provider", { exact: true }).selectOption("");
  await p.getByText("Customize", { exact: true }).click({ timeout: 3000 });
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
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.getByText("Connect providers").click();
  await p.locator(".source button").nth(2).click();
  await p.locator("input[type=file]").setInputFiles({
    name: "usage.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "date,tokens,requests,model\n" +
        new Date().getUTCFullYear() +
        "-01-01,999,3,Test",
    ),
  });
  await p.getByText("999", { exact: true }).first().waitFor({ timeout: 2500 });
  await p.reload();
  await p.getByText("Your data").waitFor({ timeout: 2500 });
  await browser.close();
  assert.deepEqual(errors, []);
} finally {
  await server.close();
}
