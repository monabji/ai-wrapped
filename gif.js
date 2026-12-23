import { GIFEncoder, quantize, applyPalette } from "gifenc";
import { toSvg } from "html-to-image";
import { artifactRenderer } from "./terminal";

export async function renderGif(card, scene, color, progress) {
  const art = card.querySelector(".panorama canvas");
  const frame = art.cloneNode(false);
  const draw = artifactRenderer(frame, scene, color);
  const width = card.offsetWidth * 2;
  const height = card.offsetHeight * 2;

  // Snapshot the card once. Replacing only the embedded artwork preserves
  // the CSS fades and foreground text without cloning every chart per frame.
  const source = encodeURIComponent(art.toDataURL());
  const svg = await toSvg(card, { style: { transform: "none" } });
  const parts = svg.split(source);
  if (parts.length !== 2) throw Error("Missing animation layer");

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const gif = GIFEncoder();
  const image = new Image();
  const frames = 30;
  let palette;
  for (let i = 0; i < frames; i++) {
    if (!card.isConnected) throw new DOMException("Closed", "AbortError");
    draw(2 + i / 10);
    image.src = parts.join(encodeURIComponent(frame.toDataURL()));
    await image.decode();
    ctx.drawImage(image, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    // A shared palette keeps the static charts and type from flickering.
    palette ??= quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), width, height, {
      palette: i === 0 ? palette : undefined,
      delay: 100,
      repeat: 0,
    });
    progress(Math.round(((i + 1) / frames) * 100));
  }
  gif.finish();
  return new Blob([gif.bytesView()], { type: "image/gif" });
}
