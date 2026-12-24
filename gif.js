import { GIFEncoder, quantize, nearestColorIndex } from "gifenc";
import { toSvg } from "html-to-image";
import { sceneRenderer, gifTime, gifFrames, gifDelay } from "./terminal";

const context = (width, height) =>
  Object.assign(document.createElement("canvas"), {
    width,
    height,
  }).getContext("2d", { willReadFrequently: true });
// Lets the page repaint. Unlike a timeout this is not slowed down in background tabs.
const pause = () =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });

export async function renderGif(card, scene, color, progress) {
  const art =
    card.querySelector(".panorama img") ||
    card.querySelector(".panorama canvas");
  const width = card.offsetWidth * 2;
  const height = card.offsetHeight * 2;
  const frame = document.createElement("canvas");
  frame.width = art.width;
  frame.height = art.height;
  const draw = await sceneRenderer(frame, scene, color);

  // Snapshot the card once, with a placeholder for the artwork.
  const dot = context(1, 1);
  dot.fillStyle = "#123456";
  dot.fillRect(0, 0, 1, 1);
  const marker = dot.canvas.toDataURL();
  const svg = await toSvg(card, {
    style: { transform: "none" },
    onCloneNode(original, copy) {
      if (original === art) copy.src = marker;
      else if (original.matches?.(".panorama canvas"))
        copy.style.display = "none";
    },
  });
  const parts = svg.split(encodeURIComponent(marker));
  if (parts.length !== 2) throw Error("Missing animation layer");

  // The artwork sits under fades and text. Drawing the card with a clear, a black and a
  // white artwork shows how much of it each pixel lets through, so frames can be blended
  // here instead of drawing the whole card again for each one.
  const ctx = context(width, height);
  const box = art.getBoundingClientRect();
  const outer = card.getBoundingClientRect();
  const zoom = width / outer.width;
  const area = {
    x: (box.left - outer.left) * zoom,
    y: (box.top - outer.top) * zoom,
    width: box.width * zoom,
    height: box.height * zoom,
  };
  const left = Math.max(0, Math.floor(area.x));
  const top = Math.max(0, Math.floor(area.y));
  const w = Math.min(width, Math.ceil(area.x + area.width)) - left;
  const h = Math.min(height, Math.ceil(area.y + area.height)) - top;
  async function layer(fill) {
    const solid = context(frame.width, frame.height);
    solid.fillStyle = fill;
    solid.fillRect(0, 0, frame.width, frame.height);
    const image = new Image();
    image.src = parts.join(encodeURIComponent(solid.canvas.toDataURL()));
    await image.decode();
    ctx.drawImage(image, 0, 0, width, height);
    return ctx.getImageData(left, top, w, h).data;
  }
  const black = await layer("#000");
  const white = await layer("#fff");
  const clear = await layer("transparent");
  const card0 = ctx.getImageData(0, 0, width, height).data;

  const fit = (
    getComputedStyle(art).objectFit === "cover" ? Math.max : Math.min
  )(area.width / frame.width, area.height / frame.height);
  const scaled = context(w, h);
  scaled.imageSmoothingQuality = "high";
  const mixed = new Uint8ClampedArray(w * h * 4).fill(255);
  function compose(i) {
    draw(gifTime(scene, i));
    scaled.clearRect(0, 0, w, h);
    scaled.drawImage(
      frame,
      area.x - left + (area.width - frame.width * fit) / 2,
      area.y - top + (area.height - frame.height * fit) / 2,
      frame.width * fit,
      frame.height * fit,
    );
    const { data } = scaled.getImageData(0, 0, w, h);
    for (let p = 0; p < data.length; p += 4) {
      const a = data[p + 3] / 255;
      for (let c = p; c < p + 3; c++) {
        const shown = black[c] + ((white[c] - black[c]) * data[c]) / 255;
        mixed[c] = clear[c] + (shown - clear[c]) * a;
      }
    }
    return mixed;
  }

  // One palette for every frame keeps the static charts and type from flickering. It is
  // picked from moments across the whole animation, so later flashes keep their color.
  const samples = 6;
  const seen = new Uint8Array(card0.length + mixed.length * samples);
  seen.set(card0);
  for (let i = 0; i < samples; i++)
    seen.set(
      compose(Math.floor((i * gifFrames) / samples)),
      card0.length + i * mixed.length,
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
  for (let i = 0; i < shown.length; i++) shown[i] = nearest(card0, i * 4);
  const changes = new Uint8Array(width * height).fill(same);
  for (let i = 0; i < gifFrames; i++) {
    if (!card.isConnected) throw new DOMException("Closed", "AbortError");
    const data = compose(i);
    for (let y = 0, p = 0; y < h; y++)
      for (let x = 0, at = (top + y) * width + left; x < w; x++, at++, p += 4) {
        const index = nearest(data, p);
        changes[at] = index === shown[at] ? same : index;
        shown[at] = index;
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
