// Produce deterministic, offline frames for both the editor and the exported PNG.
// Scenes newer than the npm release need a checkout of github.com/bas3line/ascii:
// ASCII_SRC=/path/to/ascii npm run scenes. Without it their saved images are kept.
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tints } from "./scenes.js";
// Moments that look better than the default three seconds in.
const moments = { "black-prism": 9, "cloud-sea": 9, "snow-train": 9 };
async function load(id) {
  try {
    return await import("ascii.rest/pieces/" + id);
  } catch (error) {
    if (!process.env.ASCII_SRC) return null;
    return import(
      pathToFileURL(join(process.env.ASCII_SRC, "src/pieces", id + ".ts"))
    );
  }
}
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
});
try {
  const page = await browser.newPage();
  await mkdir("public/scenes/thumb", { recursive: true });
  for (const id of Object.keys(tints)) {
    const piece = await load(id);
    if (!piece) {
      console.warn("Kept " + id + ": set ASCII_SRC to render it again.");
      continue;
    }
    const { meta, default: create } = piece;
    const color = new Uint8Array(meta.cols * meta.rows);
    const lines = create()(moments[id] ?? meta.still ?? 3, { color }).split(
      "\n",
    );
    const uris = await page.evaluate(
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
        const thumb = document.createElement("canvas");
        thumb.width = 320;
        thumb.height = 160;
        const small = thumb.getContext("2d");
        small.imageSmoothingQuality = "high";
        small.drawImage(canvas, 0, 0, 320, 160);
        return [
          canvas.toDataURL("image/webp", 0.93),
          thumb.toDataURL("image/webp", 0.8),
        ];
      },
      { lines, meta, color: [...color] },
    );
    for (const [i, dir] of ["", "thumb/"].entries())
      await writeFile(
        "public/scenes/" + dir + id + ".webp",
        Buffer.from(uris[i].split(",")[1], "base64"),
      );
  }
} finally {
  await browser.close();
}
