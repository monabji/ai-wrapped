import { GIFEncoder, quantize, nearestColorIndex } from "gifenc";
import { gifFrames, gifDelay } from "./terminal";
import { cardFrames, pause } from "./frames";

export async function renderGif(card, scene, color, progress) {
  const { width, height, left, top, w, h, still, compose } = await cardFrames(
    card,
    scene,
    color,
  );
  const at = (i) => compose((i * gifDelay) / 1000);
  // One palette for every frame keeps the static charts and type from flickering. It is
  // picked from moments across the whole animation, so later flashes keep their color.
  const samples = 6;
  const seen = new Uint8Array(still.length + w * h * 4 * samples);
  seen.set(still);
  for (let i = 0; i < samples; i++)
    seen.set(
      at(Math.floor((i * gifFrames) / samples)),
      still.length + i * w * h * 4,
    );
  const palette = quantize(seen, 255);
  const same = palette.length;
  palette.push([0, 0, 0]);
  const colors = palette.slice(0, same);
  const known = new Int16Array(65536).fill(-1);
  const nearest = (data, p) => {
    const key =
      ((data[p] >> 3) << 11) | ((data[p + 1] >> 2) << 5) | (data[p + 2] >> 3);
    if (known[key] < 0)
      known[key] = nearestColorIndex(colors, [
        data[p],
        data[p + 1],
        data[p + 2],
      ]);
    return known[key];
  };

  const gif = GIFEncoder();
  const shown = new Uint8Array(width * height);
  for (let i = 0; i < shown.length; i++) shown[i] = nearest(still, i * 4);
  const changes = new Uint8Array(width * height).fill(same);
  for (let i = 0; i < gifFrames; i++) {
    if (!card.isConnected) throw new DOMException("Closed", "AbortError");
    const data = at(i);
    for (let y = 0, p = 0; y < h; y++)
      for (let x = 0, to = (top + y) * width + left; x < w; x++, to++, p += 4) {
        const index = nearest(data, p);
        changes[to] = index === shown[to] ? same : index;
        shown[to] = index;
      }
    // After the first frame only changed pixels are stored, which keeps the file small.
    gif.writeFrame(i ? changes : shown, width, height, {
      palette: i ? undefined : palette,
      transparent: i > 0,
      transparentIndex: same,
      dispose: 1,
      delay: gifDelay,
      repeat: 0,
    });
    progress(Math.round(((i + 1) / gifFrames) * 100));
    await pause();
  }
  gif.finish();
  return new Blob([gif.bytesView()], { type: "image/gif" });
}
