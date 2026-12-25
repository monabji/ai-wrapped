// The dot grid shared by the scenes drawn here: 200 × 100 cells, like ascii.rest.
export const W = 200,
  H = 100;
// Every color with four bits per channel.
const palette = Array.from(
  { length: 4096 },
  (_, i) =>
    "#" + [...i.toString(16).padStart(3, "0")].map((v) => v + v).join(""),
);
export const meta = {
  cols: W,
  rows: H,
  loop: 12,
  ground: "#05070c",
  palette,
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (v) => v / 16 - 0.47,
);
const COVER = [0, 0.3, 0.6, 1];
// Trades brightness for dot size with ordered dither. `light` holds red, green and
// blue from 0 to 1 for each cell. Fills `color` and returns the dots.
export function halftone(light, color) {
  let text = "";
  for (let y = 0, at = 0; y < H; y++) {
    if (y) text += "\n";
    for (let x = 0; x < W; x++, at++) {
      const rgb = [light[at * 3], light[at * 3 + 1], light[at * 3 + 2]];
      const peak = Math.max(...rgb, 1e-4);
      const level = Math.min(1, Math.pow(peak, 0.9) * 1.12);
      const step = Math.max(
        0,
        Math.min(3, Math.round(level * 3 + BAYER[(y & 3) * 4 + (x & 3)])),
      );
      const gain =
        (0.3 + 0.7 * (step ? Math.min(1, (level + 0.06) / COVER[step]) : 0)) /
        peak;
      color[at] = rgb.reduce(
        (sum, v) => sum * 16 + Math.round(Math.min(1, v * gain) * 15),
        0,
      );
      text += " ·•●"[step];
    }
  }
  return text;
}
