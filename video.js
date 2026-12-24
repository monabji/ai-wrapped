import {
  Output,
  Mp4OutputFormat,
  WebMOutputFormat,
  BufferTarget,
  CanvasSource,
  canEncodeVideo,
} from "mediabunny";
import { gifFrames, gifDelay } from "./terminal";
import { cardFrames, context, pause } from "./frames";

const fps = 30;
const count = (gifFrames * gifDelay * fps) / 1000;

export async function renderVideo(card, scene, color, progress) {
  const { width, height, left, top, w, h, still, compose } = await cardFrames(
    card,
    scene,
    color,
  );
  const options = { width, height, bitrate: 8e6 };
  // Social apps want H.264. Browsers built without it can still save a WebM.
  const mp4 = await canEncodeVideo("avc", options);
  if (!mp4 && !(await canEncodeVideo("vp9", options)))
    throw new DOMException("No video encoder", "NotSupportedError");

  const ctx = context(width, height);
  ctx.putImageData(new ImageData(still, width, height), 0, 0);
  const output = new Output({
    format: mp4
      ? new Mp4OutputFormat({ fastStart: "in-memory" })
      : new WebMOutputFormat(),
    target: new BufferTarget(),
  });
  const source = new CanvasSource(ctx.canvas, {
    codec: mp4 ? "avc" : "vp9",
    bitrate: options.bitrate,
    keyFrameInterval: 2,
  });
  output.addVideoTrack(source, { frameRate: fps });
  try {
    await output.start();
    for (let i = 0; i < count; i++) {
      if (!card.isConnected) throw new DOMException("Closed", "AbortError");
      ctx.putImageData(new ImageData(compose(i / fps), w, h), left, top);
      await source.add(i / fps, 1 / fps);
      progress(Math.round(((i + 1) / count) * 100));
      await pause();
    }
    await output.finalize();
  } catch (error) {
    if (output.state !== "finalized") await output.cancel();
    throw error;
  }
  const type = mp4 ? "mp4" : "webm";
  return new File([output.target.buffer], "video." + type, {
    type: "video/" + type,
  });
}
