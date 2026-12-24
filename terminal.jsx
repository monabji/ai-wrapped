import React, { useLayoutEffect, useRef } from "react";
import { banner } from "ascii.rest/banner";
import dividers from "ascii.rest/pieces/dividers";
import planet from "ascii.rest/pieces/planet";
import bonsai from "ascii.rest/pieces/bonsai";
import blackHole from "ascii.rest/pieces/black-hole";
import cat from "ascii.rest/pieces/cat";
import landscape from "ascii.rest/pieces/landscape";
import synthwave from "ascii.rest/pieces/synthwave";
import galaxy from "ascii.rest/pieces/galaxy";
import solarSystem from "ascii.rest/pieces/solar-system";
import eclipse from "ascii.rest/pieces/eclipse";
import rocket from "ascii.rest/pieces/rocket";
import torusKnot from "ascii.rest/pieces/torus-knot";
import lighthouse from "ascii.rest/pieces/lighthouse";
import skyline from "ascii.rest/pieces/skyline";
import earth from "ascii.rest/pieces/earth";
import moonPhases from "ascii.rest/pieces/moon-phases";
import aurora from "ascii.rest/pieces/aurora";
import owl from "ascii.rest/pieces/owl";
import campfire from "ascii.rest/pieces/campfire";
import hawaMahal from "ascii.rest/pieces/hawa-mahal";
import ferrisWheel from "ascii.rest/pieces/ferris-wheel";
import fractalTree from "ascii.rest/pieces/fractal-tree";
import vinyl from "ascii.rest/pieces/vinyl";
import butterfly from "ascii.rest/pieces/butterfly";
import juliaSet from "ascii.rest/pieces/julia-set";
import starfield from "ascii.rest/pieces/starfield";
import aquarium from "ascii.rest/pieces/aquarium";
import cherryBlossom from "ascii.rest/pieces/cherry-blossom";
import windmill from "ascii.rest/pieces/windmill";
import train from "ascii.rest/pieces/train";
import snowfall from "ascii.rest/pieces/snowfall";
import fireflies from "ascii.rest/pieces/fireflies";
import fireworks from "ascii.rest/pieces/fireworks";
import lightning from "ascii.rest/pieces/lightning";
import rain from "ascii.rest/pieces/rain";
import sunrise from "ascii.rest/pieces/sunrise";
import seaSwell from "ascii.rest/pieces/sea-swell";
import ruledMountains from "ascii.rest/pieces/ruled-mountains";
import whale from "ascii.rest/pieces/whale";
import jellyfish from "ascii.rest/pieces/jellyfish";
import fox from "ascii.rest/pieces/fox";
import kite from "ascii.rest/pieces/kite";
import coffee from "ascii.rest/pieces/coffee";
import candle from "ascii.rest/pieces/candle";
import lavaLamp from "ascii.rest/pieces/lava-lamp";
import hourglass from "ascii.rest/pieces/hourglass";
import donut from "ascii.rest/pieces/donut";
import heart from "ascii.rest/pieces/heart";
import dnaHelix from "ascii.rest/pieces/dna-helix";
import tesseract from "ascii.rest/pieces/tesseract";
import doomFire from "ascii.rest/pieces/doom-fire";
import matrixRain from "ascii.rest/pieces/matrix-rain";
import { isColor, stillAt } from "./scenes";
import { colorRenderer } from "./colorScenes";

export const artworks = {
  planet,
  bonsai,
  "black-hole": blackHole,
  cat,
  landscape,
  synthwave,
  galaxy,
  "solar-system": solarSystem,
  eclipse,
  rocket,
  "torus-knot": torusKnot,
  lighthouse,
  skyline: skyline,
  earth: earth,
  "moon-phases": moonPhases,
  aurora: aurora,
  owl: owl,
  campfire: campfire,
  "hawa-mahal": hawaMahal,
  "ferris-wheel": ferrisWheel,
  "fractal-tree": fractalTree,
  vinyl: vinyl,
  butterfly: butterfly,
  "julia-set": juliaSet,
  aquarium,
  "cherry-blossom": cherryBlossom,
  windmill,
  train,
  snowfall,
  fireflies,
  fireworks,
  lightning,
  rain,
  sunrise,
  "sea-swell": seaSwell,
  "ruled-mountains": ruledMountains,
  whale,
  jellyfish,
  fox,
  kite,
  coffee,
  candle,
  "lava-lamp": lavaLamp,
  hourglass,
  donut,
  heart,
  "dna-helix": dnaHelix,
  tesseract,
  "doom-fire": doomFire,
  "matrix-rain": matrixRain,
};
export const isAnimated = (scene) =>
  isColor(scene) || Object.hasOwn(artworks, scene);
const ornaments = dividers({ width: 41 })(0).split("\n");
export function Rule({ index = 11 }) {
  return (
    <div className="ornament" aria-hidden="true">
      {ornaments[index].trim()}
    </div>
  );
}
export function Glyph({ children }) {
  return <span className="glyph" aria-hidden="true" data-symbol={children} />;
}

export const gifFrames = 120;
export const gifDelay = 100;
export const gifTime = (scene, index) =>
  stillAt(scene) + ((index % gifFrames) * gifDelay) / 1000;

export const sceneRenderer = async (canvas, scene, color) =>
  isColor(scene)
    ? colorRenderer(canvas, scene)
    : artifactRenderer(canvas, scene, color);

export function artifactRenderer(canvas, scene, color) {
  const ctx = canvas.getContext("2d");
  const render = artworks[scene]();
  const stars = starfield({ stars: 50, speed: 0.14 });
  const [first, ...rest] = render(2).split("\n");
  const cw = Math.min(
    canvas.width / first.length,
    canvas.height / ((rest.length + 1) * 1.65),
  );
  const ch = cw * 1.65;
  const left = (canvas.width - first.length * cw) / 2;
  return (t) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = "600 " + cw * 1.65 + "px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    function paint(text, x0, y0, dx, dy, sky) {
      text.split("\n").forEach((line, y) =>
        [...line].forEach((c, x) => {
          if (c === " " || (sky && Math.hypot((x - 32) / 28, (y - 12) / 9) < 1))
            return;
          ctx.fillStyle = sky ? "#aaa9b7" : c === "@" ? "#ffedd6" : color;
          ctx.globalAlpha = sky ? 0.55 : ".,:".includes(c) ? 0.7 : 1;
          ctx.fillText(c, x0 + (x + 0.5) * dx, y0 + (y + 0.5) * dy);
        }),
      );
    }
    if (["planet", "black-hole"].includes(scene))
      paint(stars(t), 0, 0, canvas.width / 64, canvas.height / 24, true);
    paint(
      render(t),
      left,
      (canvas.height - ch * (rest.length + 1)) / 2,
      cw,
      ch,
      false,
    );
  };
}

// Draws at the GIF's own pace. The editor previews exactly the frames it will export.
function play(canvas, scene, live, from, draw) {
  const start = performance.now() - from * 1000;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let index = 0;
  const timer = setInterval(() => {
    if (document.hidden || canvas.getBoundingClientRect().bottom <= 0) return;
    if (live === "preview") draw(gifTime(scene, ++index));
    else if (!motion.matches) draw((performance.now() - start) / 1000);
  }, gifDelay);
  return () => clearInterval(timer);
}

export function Artifact({ scene, color, live, thumb }) {
  const ref = useRef();
  const frame = useRef(stillAt(scene));
  useLayoutEffect(() => {
    const paint = artifactRenderer(ref.current, scene, color);
    const draw = (t) => paint((frame.current = t));
    draw(frame.current);
    if (live) return play(ref.current, scene, live, frame.current, draw);
  }, [scene, color, live]);
  return (
    <canvas
      aria-hidden="true"
      ref={ref}
      width={thumb ? 320 : 1280}
      height={thumb ? 150 : 600}
    />
  );
}

// Shrinks a frame to the screen pixels it covers. Left to the browser, a canvas is
// shrunk by skipping pixels, which draws a grid over the fine dots.
function fitFrame(canvas, full) {
  const box = canvas.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const cover = Math.max(box.width / full.width, box.height / full.height);
  const scale = Math.min(1, cover * devicePixelRatio);
  const width = Math.round((box.width / cover) * scale);
  const height = Math.round((box.height / cover) * scale);
  if (canvas.width !== width || canvas.height !== height)
    Object.assign(canvas, { width, height });
  // Already the right size, so a second smoothing would only blur the dots.
  canvas.style.imageRendering = scale < 1 ? "pixelated" : "auto";
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  const w = full.width * scale;
  const h = full.height * scale;
  ctx.drawImage(full, (width - w) / 2, (height - h) / 2, w, h);
}

// Lies over the saved still and stays clear until its first frame is drawn.
export function ColorScene({ scene, live }) {
  const ref = useRef();
  const full = useRef();
  const frame = useRef(stillAt(scene));
  // A paused frame is fitted again when the card changes size.
  useLayoutEffect(() => {
    const canvas = ref.current;
    // One frame later, once the card has its new zoom.
    const refit = () =>
      requestAnimationFrame(
        () => ref.current && full.current && fitFrame(canvas, full.current),
      );
    const observer = new ResizeObserver(refit);
    observer.observe(canvas);
    observer.observe(canvas.closest(".cardFrame") || canvas);
    addEventListener("resize", refit);
    return () => {
      observer.disconnect();
      removeEventListener("resize", refit);
    };
  }, []);
  useLayoutEffect(() => {
    if (!live) return;
    let stop;
    let closed = false;
    const buffer = document.createElement("canvas");
    colorRenderer(buffer, scene).then(
      (paint) => {
        if (closed) return;
        const draw = (t) => {
          paint((frame.current = t));
          full.current = buffer;
          fitFrame(ref.current, buffer);
        };
        stop = play(ref.current, scene, live, frame.current, draw);
      },
      () => {}, // Offline: the still remains.
    );
    return () => {
      closed = true;
      stop?.();
    };
  }, [scene, live]);
  return <canvas className="overlay" aria-hidden="true" ref={ref} />;
}

export function Title() {
  const ref = useRef();
  useLayoutEffect(() => {
    const ctx = ref.current.getContext("2d");
    const rows = banner("AI WRAPPED", {
      font: "bold",
      pixel: 1,
      fill: "█",
      shadow: "double",
      effect: "still",
    })
      .default()(0)
      .split("\n");
    const w = ref.current.width / rows[0].length,
      h = ref.current.height / rows.length;
    ctx.clearRect(0, 0, ref.current.width, ref.current.height);
    ctx.font = w / 0.602 + "px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    rows.forEach((row, y) =>
      [...row].forEach((c, x) => {
        if (c === " ") return;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x * w, y * h, w, h);
        ctx.clip();
        ctx.fillStyle = c === "█" ? "#f4efe7" : "#bcada0";
        ctx.fillText(c, (x + 0.5) * w, (y + 0.46) * h, w + 0.6);
        ctx.restore();
      }),
    );
  }, []);
  return (
    <canvas
      role="img"
      aria-label="AI Wrapped"
      className="title"
      ref={ref}
      width="1520"
      height="240"
    />
  );
}

// Interpolate real monthly points, printing a character trace and a lighter dot fill.
export function Trace({ points }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const canvas = ref.current,
      ctx = canvas.getContext("2d");
    function render() {
      const ink = getComputedStyle(canvas).color;
      const width = canvas.offsetWidth,
        height = canvas.offsetHeight;
      canvas.width = width * 3;
      canvas.height = height * 3;
      ctx.scale(3, 3);
      ctx.fillStyle = ink;
      ctx.font = "bold 10px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const pts = points.map(([x, y]) => [
        (x * width) / 100,
        (y * height) / 100,
      ]);
      for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i - 1],
          [end, bottom] = pts[i],
          dx = end - x,
          dy = bottom - y;
        const steps = Math.ceil(Math.hypot(dx, dy) / 5);
        for (let j = 1; j < steps; j++) {
          const a = x + (dx * j) / steps,
            b = y + (dy * j) / steps;
          ctx.globalAlpha = 1;
          ctx.save();
          ctx.translate(a, b);
          ctx.rotate(Math.atan2(dy, dx));
          ctx.fillText("─", 0, 0);
          ctx.restore();
        }
        for (let a = Math.ceil(x / 6) * 6; a < end; a += 6) {
          const b = y + (dy * (a - x)) / dx;
          for (let yy = Math.ceil((b + 5) / 8) * 8; yy < height; yy += 8) {
            ctx.globalAlpha = 0.45 * (1 - yy / height) + 0.1;
            ctx.fillText("·", a, yy);
          }
        }
      }
    }
    render();
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    return () => observer.disconnect();
  });
  return <canvas ref={ref} className="trace" aria-hidden="true" />;
}
