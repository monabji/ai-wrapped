// The color scenes, drawn live. Each one is fetched only when it plays.
// Scenes newer than the ascii.rest npm release are copied into vendor/.
export const pieces = {
  "aurora-fjord": () => import("ascii.rest/pieces/aurora-fjord"),
  earthrise: () => import("ascii.rest/pieces/earthrise"),
  "kyoto-dusk": () => import("ascii.rest/pieces/kyoto-dusk"),
  "tokyo-rain": () => import("ascii.rest/pieces/tokyo-rain"),
  "lantern-lake": () => import("ascii.rest/pieces/lantern-lake"),
  "night-coast": () => import("ascii.rest/pieces/night-coast"),
  "misty-forest": () => import("ascii.rest/pieces/misty-forest"),
  "alpine-dawn": () => import("ascii.rest/pieces/alpine-dawn"),
  "desert-night": () => import("ascii.rest/pieces/desert-night"),
  "ocean-sunset": () => import("ascii.rest/pieces/ocean-sunset"),
  "deep-reef": () => import("ascii.rest/pieces/deep-reef"),
  "storm-plains": () => import("ascii.rest/pieces/storm-plains"),
  "taj-dawn": () => import("ascii.rest/pieces/taj-dawn"),
  "varanasi-ghats": () => import("ascii.rest/pieces/varanasi-ghats"),
  "marine-drive": () => import("ascii.rest/pieces/marine-drive"),
  "lake-pichola": () => import("./vendor/ascii.rest/pieces/lake-pichola.ts"),
  "jungle-falls": () => import("./vendor/ascii.rest/pieces/jungle-falls.ts"),
  "kite-festival": () => import("./vendor/ascii.rest/pieces/kite-festival.ts"),
  "saturn-rise": () => import("./vendor/ascii.rest/pieces/saturn-rise.ts"),
  "snow-train": () => import("./vendor/ascii.rest/pieces/snow-train.ts"),
  "jal-mahal": () => import("./vendor/ascii.rest/pieces/jal-mahal.ts"),
  "volcano-night": () => import("./vendor/ascii.rest/pieces/volcano-night.ts"),
  "winter-night": () => import("./vendor/ascii.rest/pieces/winter-night.ts"),
  "amer-fort": () => import("./vendor/ascii.rest/pieces/amer-fort.ts"),
  "gangaur-ghat": () => import("./vendor/ascii.rest/pieces/gangaur-ghat.ts"),
  "cloud-sea": () => import("./vendor/ascii.rest/pieces/cloud-sea.ts"),
  "night-highway": () => import("./vendor/ascii.rest/pieces/night-highway.ts"),
  "black-prism": () => import("./vendor/ascii.rest/pieces/black-prism.ts"),
  "edge-orbit": () => import("./vendor/ascii.rest/pieces/edge-orbit.ts"),
  "prism-city": () => import("./vendor/ascii.rest/pieces/prism-city.ts"),
  "planet-scale": () => import("./vendor/ascii.rest/pieces/planet-scale.ts"),
  "salt-flat": () => import("./vendor/ascii.rest/pieces/salt-flat.ts"),
  "green-storm": () => import("./vendor/ascii.rest/pieces/green-storm.ts"),
  "lava-wall": () => import("./vendor/ascii.rest/pieces/lava-wall.ts"),
  "clawd-dawn": () => import("./clawdScenes.js").then((m) => m.dawn),
  "clawd-terminal": () => import("./clawdScenes.js").then((m) => m.terminal),
  "ocean-palms": () => import("./magicScenes.js").then((m) => m.oceanSunset()),
  "retro-synth": () => import("./magicScenes.js").then((m) => m.retroSynth),
  "sea-torii": () => import("./magicScenes.js").then((m) => m.seaTorii),
  "wireframe-city": () =>
    import("./magicScenes.js").then((m) => m.wireframeCity),
  "nebula-drift": () => import("./magicScenes.js").then((m) => m.nebula),
  "julia-color": () => import("./magicScenes.js").then((m) => m.julia),
  "lorenz-butterfly": () => import("./magicScenes.js").then((m) => m.lorenz),
  "mandelbrot-zoom": () => import("./magicScenes.js").then((m) => m.mandelbrot),
  "pipe-flyer": () => import("./magicScenes.js").then((m) => m.pipeFlyer),
};

// These scenes only use three dots. Their pixels are fixed here (6 × 6, opacity in
// hex), so playback matches the saved stills whatever fonts the device has.
const size = 6;
const dots = {
  "·": "00000000000000007e8100000000b9b90000000000000000000000000000000000000000",
  "•": "0000666600000030ffff2e000013ebea1100000000000000000000000000000000000000",
  "●": "98ffffffff92f7fffffffff3ffffffffffffd3ffffffffce45f5fffff243001650501600",
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export async function colorRenderer(canvas, scene) {
  const { meta, default: create } = await pieces[scene]();
  const { cols, rows, palette } = meta;
  const frame = create();
  const color = new (palette.length > 256 ? Uint16Array : Uint8Array)(
    cols * rows,
  );
  canvas.width = cols * size;
  canvas.height = rows * size;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(canvas.width, canvas.height);
  const pixels = new Uint32Array(image.data.buffer);
  const ground = rgb(meta.ground);
  const pack = ([r, g, b]) => (255 << 24) | (b << 16) | (g << 8) | r;
  const tiles = Object.fromEntries(Object.keys(dots).map((ch) => [ch, []]));
  const tile = (ch, index) =>
    (tiles[ch][index] ??= Uint32Array.from({ length: size * size }, (_, i) => {
      const a = parseInt(dots[ch].slice(i * 2, i * 2 + 2), 16) / 255;
      const ink = rgb(palette[index]);
      return pack(ground.map((g, c) => Math.round(g + (ink[c] - g) * a)));
    }));
  return (t) => {
    pixels.fill(pack(ground));
    const text = frame(t, { color });
    for (let y = 0, at = 0; y < rows; y++, at++)
      for (let x = 0; x < cols; x++, at++) {
        if (!dots[text[at]]) continue;
        const dot = tile(text[at], color[y * cols + x]);
        for (let row = 0; row < size; row++)
          pixels.set(
            dot.subarray(row * size, (row + 1) * size),
            (y * size + row) * canvas.width + x * size,
          );
      }
    ctx.putImageData(image, 0, 0);
  };
}
