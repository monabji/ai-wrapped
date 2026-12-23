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

const animated = {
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
};
export const artworks = {
  ...animated,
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
};
export const isAnimated = (scene) => Object.hasOwn(animated, scene);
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

// Shown as stills at the moment each one looks best (seconds in).
const stillAt = 5;
export const gifFrames = 30;
export const gifDelay = 100;
export const gifTime = (index) => 2 + ((index % gifFrames) * gifDelay) / 1000;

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

export function Artifact({ scene, color, live, thumb }) {
  const ref = useRef();
  const frame = useRef(isAnimated(scene) ? gifTime(0) : stillAt);
  const previewIndex = useRef(0);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const paint = artifactRenderer(canvas, scene, color);
    const start = performance.now() - frame.current * 1000;
    const draw = (t) => {
      frame.current = t;
      paint(t);
    };
    draw(frame.current);
    if (!live || !isAnimated(scene)) return;
    const preview = live === "preview";
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const timer = setInterval(() => {
      if (
        (preview || !motion.matches) &&
        !document.hidden &&
        canvas.getBoundingClientRect().bottom > 0
      ) {
        draw(
          preview
            ? gifTime(++previewIndex.current)
            : (performance.now() - start) / 1000,
        );
      }
    }, gifDelay);
    return () => clearInterval(timer);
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
