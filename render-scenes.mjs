// Produce deterministic, offline frames for both the editor and the exported PNG.
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { scenes } from "./scenes.js";
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
});
try {
  const page = await browser.newPage();
  await mkdir("public/scenes", { recursive: true });
  for (const id of Object.keys(scenes).slice(1)) {
    const { meta, default: create } = await import("ascii.rest/pieces/" + id);
    const color = new Uint8Array(meta.cols * meta.rows);
    const lines = create()(meta.still ?? 3, { color }).split("\n");
    const uri = await page.evaluate(
      ({ lines, color, meta }) => {
        const canvas = document.createElement("canvas"),
          ctx = canvas.getContext("2d");
        const size = 6;
        canvas.width = size * meta.cols;
        canvas.height = size * meta.rows;
        ctx.fillStyle = meta.ground;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.font = "10px monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        lines.forEach((row, y) =>
          [...row].forEach((ch, x) => {
            if (ch === " ") return;
            ctx.fillStyle = meta.palette[color[y * meta.cols + x]];
            ctx.save();
            ctx.beginPath();
            ctx.rect(x * size, y * size, size, size);
            ctx.clip();
            ctx.fillText(ch, (x + 0.5) * size, (y + 0.5) * size);
            ctx.restore();
          }),
        );
        return canvas.toDataURL("image/webp", 0.93);
      },
      { lines, meta, color: [...color] },
    );
    await writeFile(
      "public/scenes/" + id + ".webp",
      Buffer.from(uri.split(",")[1], "base64"),
    );
  }
} finally {
  await browser.close();
}
