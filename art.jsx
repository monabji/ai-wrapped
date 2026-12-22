import React, { useLayoutEffect, useRef } from "react";

const glyphs = {
  A: [14, 27, 27, 31, 27, 27, 27],
  I: [7, 2, 2, 2, 2, 2, 7],
  W: [99, 99, 99, 107, 127, 119, 99],
  R: [30, 27, 27, 30, 28, 30, 27],
  P: [30, 27, 27, 30, 24, 24, 24],
  E: [31, 24, 24, 30, 24, 24, 31],
  D: [30, 27, 27, 27, 27, 27, 30],
};
export function Title() {
  let x = 0,
    path = "";
  for (const c of "AI WRAPPED") {
    if (c === " ") {
      x += 2;
      continue;
    }
    const w = c === "I" ? 3 : c === "W" ? 7 : 5;
    glyphs[c].forEach((v, y) => {
      for (let i = 0; i < w; i++)
        if (v & (1 << (w - 1 - i)))
          path += "M" + (x + i) + " " + y + "h1v1h-1Z";
    });
    x += w + 1;
  }
  return (
    <svg
      role="img"
      aria-label="AI Wrapped"
      className="title"
      viewBox={"0 0 " + x + " 8"}
    >
      <path d={path} transform="translate(.28 .45)" fill="#68625d" />
      <path d={path} fill="currentColor" />
      {Array.from({ length: 24 }, (_, i) => (
        <path
          key={i}
          d={"M0 " + i * 0.32 + "h" + x}
          stroke="#101011"
          strokeWidth=".07"
          opacity=".36"
        />
      ))}
    </svg>
  );
}
export function Scene({ color = "#ff783e" }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const ctx = ref.current.getContext("2d");
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, 740, 228);
    let seed = 279;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const draw = (x, y, ch, a, ink = color) => {
      ctx.globalAlpha = Math.min(1, Math.max(0, a * Math.min(1, x / 155)));
      ctx.fillStyle = ink;
      ctx.fillText(ch, x, y);
    };
    ctx.font = "bold 7px monospace";
    const ridge = (x, pts) => {
      const i = Math.floor(x / 40);
      return (
        pts[i] +
        (pts[i + 1] - pts[i]) * (x / 40 - i) +
        3 * Math.sin(x * 0.12) +
        2 * Math.sin(x * 0.31) +
        rand() * 4
      );
    };
    for (let x = 0; x < 740; x += 4) {
      const a = ridge(
        x,
        [
          120, 118, 125, 98, 116, 86, 119, 94, 113, 127, 114, 138, 112, 120,
          102, 92, 120, 89, 117, 118,
        ],
      );
      const b = ridge(
        x,
        [
          169, 148, 150, 127, 99, 128, 101, 70, 108, 135, 145, 151, 135, 113,
          78, 52, 91, 114, 68, 94,
        ],
      );
      const c = ridge(
        x,
        [
          180, 159, 145, 157, 140, 155, 127, 136, 156, 159, 165, 170, 158, 152,
          130, 143, 120, 110, 90, 76,
        ],
      );
      for (let y = 4; y < 228; y += 6) {
        const d = Math.hypot(x - 435, y - 100);
        const r = rand();
        if (
          y > c &&
          (y < 169 || Math.abs(x - 423) > 245 - (y - 170) * 2.5 + rand() * 40)
        ) {
          draw(
            x,
            y,
            "..::+*#"[Math.floor(rand() * 7)],
            (0.16 + r * 0.46) * Math.min(1, (225 - y) / 50),
          );
        } else if (y > 168) {
          let light = Math.max(0, 1 - Math.abs(x - 432) / (48 + rand() * 65));
          draw(
            x,
            y,
            r > 0.73 ? "=" : r > 0.4 ? "-" : ".",
            ((light * 0.91 + r * 0.37) * (226 - y)) / 58,
          );
        } else if (y > b) {
          const lit = x < 420 ? Math.sin(x * 0.048) : Math.cos(x * 0.055);
          draw(
            x,
            y,
            "..::+x%#@"[Math.floor(r * 9)],
            (0.3 + 0.48 * r + 0.16 * lit) * (1 - (y - b) / 140),
          );
        } else if (y > a) draw(x, y, r > 0.45 ? "+" : "#", 0.35 + r * 0.48);
        else if (d < 65)
          draw(
            x,
            y,
            y > 98 && y % 12 === 4 ? "-" : r > 0.48 ? "@" : "#",
            1,
            y < 80 && color === "#ff783e" ? "#ffad68" : color,
          );
        else if (r > 0.967 || (d < 107 && r > 0.72))
          draw(x, y, r > 0.996 ? "+" : ".", 0.22 + rand() * 0.67);
      }
    }
    for (const [x, y] of [
      [170, 58],
      [326, 33],
      [539, 53],
      [666, 24],
      [95, 91],
    ]) {
      draw(x, y, "+", 1, "#ffddbb");
      draw(x - 4, y, "-", 0.7);
      draw(x + 4, y, "-", 0.7);
      draw(x, y - 6, "|", 0.7);
      draw(x, y + 6, "|", 0.7);
    }
  }, [color]);
  return <canvas aria-hidden ref={ref} width="1480" height="456" />;
}
