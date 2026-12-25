// Scenes from ASCII Magic (ascii-magic.com, MIT), redrawn for the 200 × 100 dot grid.
// The originals are text pieces in other shapes. Scaling them would blur the dots or cut
// the picture, so each one is drawn at this size. All of them repeat after 12 seconds,
// the length of an export.
import { halftone, meta, W, H } from "./halftone.js";
import {
  clamp,
  fbm,
  lerp,
  noise2,
  rng,
  TAU,
} from "./vendor/ascii-magic/kit.js";

const { loop } = meta;
// Whole turns per loop, so that every movement ends where it started.
const turn = (t, turns = 1) => (turns * TAU * t) / loop;
const mod = (v, n) => ((v % n) + n) % n;
const rgb = (hex) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const mix = (a, b, t) => [0, 1, 2].map((i) => lerp(a[i], b[i], t));
// Colors spread evenly over 0 to 1, or placed with [position, color].
function gradient(...stops) {
  const at = stops.map((s, i) =>
    Array.isArray(s) ? [s[0], rgb(s[1])] : [i / (stops.length - 1), rgb(s)],
  );
  const steps = Array.from({ length: 257 }, (_, n) => {
    const v = n / 256;
    const i = Math.max(
      1,
      at.findIndex(([p]) => p >= v),
    );
    const [[p, a], [q, b]] = [at[i - 1], at[i]];
    return mix(a, b, clamp((v - p) / (q - p)));
  });
  return (v) => steps[Math.round(clamp(v) * 256)];
}

// A canvas of light with one value per dot.
function stage() {
  const light = new Float32Array(W * H * 3);
  const put = (x, y, c, a = 1) => {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    for (let n = 0; n < 3; n++) light[i + n] = lerp(light[i + n], c[n], a);
  };
  const each = (fn) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) fn(x, y);
  };
  return { light, put, each };
}
// `setup` prepares a scene and returns the function that draws it at a given time.
const scene = (setup) => ({
  meta,
  default: () => {
    const s = stage();
    const draw = setup(s);
    return (time, { color }) => {
      draw(mod(time, loop));
      return halftone(s.light, color);
    };
  },
});

export const retroSynth = scene(({ light, put, each }) => {
  const HZ = 58,
    SX = 100,
    SY = 35,
    R = 27;
  const sky = gradient("#0a0420", "#1e0a44", "#4a0e6a", "#8a1a7a", "#d0307a");
  const sun = gradient("#ffe85a", "#ffb03a", "#ff6a4a", "#ff2a7a", "#d0108a");
  const grid = gradient("#6a1a8a", "#c02ad0", "#ff4af0", "#ffb0ff");
  const [ridge, wire, rock, floor, glow, white, horizon] = [
    "#ff4ad0",
    "#1f8fa8",
    "#14062a",
    "#160428",
    "#ff4a8a",
    "#ffe8ff",
    "#8af6ff",
  ].map(rgb);
  const r = rng(80);
  const stars = Array.from({ length: 60 }, () => [
    r() * W,
    r() * 32,
    r() * TAU,
    1 + Math.floor(r() * 4),
  ]);
  const peaks = Array.from({ length: W }, (_, x) => {
    const d = Math.abs(x - SX) / 2;
    const h = fbm(x * 0.035, 2, 4, 6) * 25 + Math.max(0, d - 18) * 0.34;
    return HZ - Math.max(0, h - Math.max(0, 24 - d) * 1.3);
  });
  return (t) => {
    light.fill(0);
    each((x, y) => {
      if (y < HZ) return put(x, y, sky((y / HZ) ** 1.4 * 0.9), 0.75);
      // The floor, a grid that rolls toward the viewer
      const near = (y - HZ) / (H - HZ);
      const depth = (row) => 64 / Math.max(0.3, row - HZ);
      const span = depth(y) - depth(y + 1);
      const roll = turn(t, 18) / TAU;
      const across =
        Math.floor(depth(y) + roll) !== Math.floor(depth(y + 1) + roll);
      const cell = (y - HZ + 0.5) / 1.5;
      const off = (x + 0.5 - SX) / cell;
      const side = Math.abs(off - Math.round(off)) * cell;
      const line = Math.max(
        span > 1.2 ? 0.3 : across ? clamp(1.25 - span * 0.5) : 0,
        clamp(1.4 - side) * clamp(cell / 6),
      );
      put(x, y, floor);
      const shine =
        Math.exp(-(((x - SX) / 30) ** 2)) * Math.exp(-(y - HZ) * 0.13);
      put(x, y, glow, shine * 0.6);
      put(x, y, grid(0.35 + near * 0.6), line);
    });
    for (const [x, y, phase, turns] of stars)
      put(x, y, white, 0.55 + 0.45 * Math.sin(turn(t, turns) + phase));
    for (let y = 0; y < HZ; y++)
      for (let x = SX - 40; x < SX + 40; x++) {
        const d = Math.hypot(x + 0.5 - SX, y + 0.5 - SY);
        if (d > R) {
          put(x, y, glow, 0.5 * clamp(1 - (d - R) / 12) ** 2);
          continue;
        }
        // Stripes sink through the sun and widen toward its base
        const u = (y - SY + R) / (2 * R);
        const gap = (u - 0.36) * 5.2;
        const cut = mod(y - turn(t, 4) * (6 / TAU), 6) < gap;
        put(x, y, cut ? sky(0.55) : sun(u), clamp(R - d));
      }
    for (let x = 0; x < W; x++) {
      const top = Math.round(peaks[x]);
      for (let y = top; y < HZ; y++) {
        const slope = (HZ - y) * (x < SX ? 1 : -1);
        put(x, y, mod(x + slope, 9) < 1 || mod(x - slope, 9) < 1 ? wire : rock);
      }
      // The ridge has no gaps, however steep it is
      const next = Math.round(peaks[Math.min(W - 1, x + 1)]);
      if (top < HZ)
        for (let y = Math.min(top, next); y <= Math.max(top, next); y++)
          put(x, Math.min(y, HZ - 1), ridge);
      put(x, HZ, horizon, 0.95 - Math.abs(x - SX) / 170);
    }
  };
});

export const seaTorii = scene(({ light, put, each }) => {
  const HZ = 55,
    CX = 100,
    BASE = 85,
    SUN = [CX, 48],
    SEA = 2,
    GATE = 3,
    ROCK = 4;
  const picture = new Float32Array(light.length);
  const layer = new Uint8Array(W * H);
  const draw = (x, y, c, on, a = 1) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x;
    for (let n = 0; n < 3; n++)
      picture[i * 3 + n] = lerp(picture[i * 3 + n], c[n], a);
    layer[i] = on;
  };
  const sky = gradient(
    [0, "#6a3866"],
    [0.2, "#8a4470"],
    [0.4, "#b05074"],
    [0.6, "#d86a74"],
    [0.8, "#f5886c"],
    [1, "#ffb060"],
  );
  const water = gradient(
    [0, "#ffb070"],
    [0.12, "#e88862"],
    [0.3, "#c06462"],
    [0.55, "#94485e"],
    [0.8, "#683252"],
    [1, "#482244"],
  );
  const [gold, path, bar, near, far, wood, rim, stone, moss, dark] = [
    "#ffc470",
    "#ffcf7a",
    "#ffd488",
    "#4a2248",
    "#74385a",
    "#1c070c",
    "#a03224",
    "#12070e",
    "#34121a",
    "#1a0a14",
  ].map(rgb);
  const [hot, warm, crest, foam, trough] = [
    "#fff6d8",
    "#ffe6a0",
    "#ffc89a",
    "#ffe8d0",
    "#5a2a4c",
  ].map(rgb);
  each((x, y) => {
    if (y < HZ) {
      const d = Math.hypot(x - SUN[0], (y - SUN[1]) * 1.6);
      return draw(x, y, mix(sky(y / HZ), gold, clamp(1 - d / 64) * 0.6), 0);
    }
    const k = (y - HZ) / (H - HZ);
    const side = Math.abs(x - CX) / (6 + k * 26);
    const shine = noise2(x / 7, y * 0.9, 3) > 0.4 ? 0.8 : 0.35;
    const a = clamp(1 - side * side) * shine * (1 - k * 0.4);
    draw(x, y, mix(water(k), path, a), SEA);
  });
  // Cloud bars
  for (const [cx, y, length] of [
    [42, 27, 46],
    [156, 21, 38],
    [123, 35, 30],
    [21, 41, 34],
    [177, 43, 26],
  ])
    for (let x = cx - length / 2; x < cx + length / 2; x++) {
      const a = clamp(1 - Math.abs(x - cx) / (length / 2));
      draw(x, y, bar, 0, a * 0.7);
      if (a > 0.4) draw(x, y + 1, bar, 0, a * 0.5);
    }
  // Islands on the horizon
  for (let x = 0; x < W; x++) {
    const d = Math.min(x, W - 1 - x);
    if (d > 60) continue;
    const top = HZ - 8 + (d / 52) ** 2 * 8 - 3 * fbm(x / 9, 3, 3, 5);
    for (let y = Math.floor(top); y < HZ; y++)
      draw(x, y, mix(far, near, clamp((y - top) / 5)), 1);
  }
  // The gate
  const box = (x0, y0, x1, y1) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) draw(x, y, wood, GATE);
  };
  const posts = [CX - 21, CX + 20];
  for (const post of posts)
    for (let y = 25; y <= BASE; y++) {
      const w = y > BASE - 5 ? 5 : 4;
      box(post - w, y, post + w, y);
    }
  box(CX - 35, 34, CX + 34, 36);
  box(CX - 3, 25, CX + 2, 34);
  for (let x = 0; x < 44; x++) {
    const lift = (x / 43) ** 3 * 5;
    for (const at of [CX + x, CX - 1 - x]) {
      box(at, Math.round(18 - lift), at, Math.round(22 - lift * 0.8));
      if (x < 38) box(at, 23, at, 25);
    }
  }
  // Light on the edges that face the sun
  const solid = layer.slice();
  each((x, y) => {
    const i = y * W + x;
    if (solid[i] !== GATE) return;
    if (solid[x < CX ? i + 1 : i - 1] !== GATE || solid[i + W] !== GATE)
      draw(x, y, rim, GATE, clamp(1.3 - Math.hypot(x - CX, y - SUN[1]) / 60));
  });
  // Its reflection, and rocks in both corners
  for (let y = BASE + 1; y < H; y++)
    for (const post of posts)
      for (let x = post - 4; x <= post + 4; x++)
        draw(x + Math.round(Math.sin(y * 1.3) * 1.2), y, dark, SEA, 0.65);
  for (let x = 0; x < W; x++) {
    const d = Math.min(x, W - 1 - x) * (x < CX ? 1 : 1.25);
    const top = 79 + d * 0.38 + 4 * fbm(x / 7, 2, 3, 11);
    if (d < 52)
      for (let y = Math.round(top); y < H; y++)
        draw(x, y, fbm(x / 4, y / 4, 3, 11) > 0.55 ? moss : stone, ROCK);
  }

  return (t) => {
    light.set(picture);
    const add = (x, y, c, a, on) => {
      x = Math.round(x);
      y = Math.round(y);
      if (x >= 0 && x < W && y >= 0 && y < H && layer[y * W + x] === on)
        put(x, y, c, a);
    };
    for (let y = SUN[1] - 10; y < HZ; y++)
      for (let x = CX - 10; x < CX + 10; x++) {
        const d = Math.hypot(x + 0.5 - CX, y - SUN[1]);
        add(x, y, d < 7 ? hot : warm, clamp(10 - d), 0);
      }
    // Crests roll in. The two halves of the set are alike, so the loop closes.
    for (let i = 0; i < 12; i++) {
      const p = mod(i / 12 + t / (2 * loop), 1);
      const seed = (i % 6) * 3.7;
      const line = HZ + 1 + (H - HZ) * p ** 1.7;
      for (let x = 0; x < W; x++) {
        if (noise2(x / (4 + p * 10), seed, 7) < 0.3) continue;
        const wave = Math.sin(x * (0.16 - p * 0.1) + seed + turn(t));
        const y = Math.round(line + wave * (0.3 + p * 2.2));
        const lit = clamp(1 - Math.abs(x - CX) / (10 + p * 30));
        for (let k = 0; k <= (p > 0.55 ? 1 : 0); k++)
          add(x, y - k, mix(crest, warm, lit), 0.4 + p * 0.3, SEA);
        add(x, y + 1, trough, 0.45 + p * 0.3, SEA);
      }
    }
    for (const post of posts)
      for (const half of [0, 0.5]) {
        const p = mod(t / 2 + half, 1);
        const r = 5 + p * 9;
        for (let x = -r; x <= r; x++)
          add(post + x, BASE + 1 + p * 2, foam, (1 - p) * 0.8, SEA);
      }
    for (let x = 0; x < W; x++) {
      const surf = 0.5 + 0.5 * Math.sin(turn(t, 2) + x * 0.05);
      for (let y = 76; y < H; y++)
        if (layer[y * W + x] === ROCK) {
          add(x, y - 1, foam, surf * 0.7, SEA);
          break;
        }
    }
    // Two flocks, half a crossing apart
    for (const half of [0, 0.5]) {
      const p = mod(t / (2 * loop) + half + 0.2, 1);
      for (let i = 0; i < 6; i++) {
        const x = lerp(W + 10, -60, p) + i * 7 + (i % 2) * 3;
        const y =
          20 +
          Math.sin(p * TAU) * 3 +
          (i % 3) * 3 -
          i +
          Math.sin(turn(t, 3) + i);
        const wing = Math.round(1.3 * Math.sin(turn(t, 13) + i * 1.1));
        for (const dx of [-2, -1, 0, 1, 2])
          add(
            x + dx,
            Math.round(y) - (dx ? wing * (dx % 2 ? 0.5 : 1) : 0),
            dark,
            1,
            0,
          );
      }
    }
  };
});

export const wireframeCity = scene(({ light, put, each }) => {
  const HZ = 38,
    FOCUS = 62,
    BLOCK = 8,
    BLOCKS = 12,
    LENGTH = BLOCK * BLOCKS; // flown once per loop
  const depth = new Float32Array(W * H);
  const cyan = gradient("#0a2a3a", "#0e5a6e", "#18a0b8", "#4ee6f0", "#c8ffff");
  const pink = gradient("#2a0a30", "#5a1468", "#a02ab8", "#e85ae8", "#ffc8ff");
  const sky = gradient("#02030a", "#060a1c", "#141640", "#3a1c58", "#7a2c74");
  const [ground, wall] = ["#04060e", "#060914"].map(rgb);
  const r = rng(12);
  const towers = [];
  for (let block = 0; block < BLOCKS; block++)
    for (const side of [-1, 1])
      for (let lane = 0; lane < 3; lane++) {
        const w = 2.2 + r() * 2;
        const d = 2.4 + r() * 2.8;
        const h = lane ? 6 + r() * 13 : 3 + r() * 8;
        const x = side * (5.4 + lane * 6.5 + r() * 1.5);
        const z = block * BLOCK + r() * 2;
        towers.push({ x, z, w, d, h, ink: r() < 0.3 ? pink : cyan });
      }
  const project = ([x, y, z]) => [
    W / 2 + (x / z) * FOCUS,
    HZ - (y / z) * FOCUS,
    1 / z,
  ];
  const plot = (x, y, z, c, a = 1) => {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= W || y >= H || z < depth[y * W + x]) return;
    if (a === 1) depth[y * W + x] = z;
    put(x, y, c, a);
  };
  const line = (from, to, c, bias = 0, a = 1) => {
    const [p, q] = [project(from), project(to)];
    // Only the part on screen is worth walking along
    let [start, end] = [0, 1];
    for (const [n, size] of [
      [0, W],
      [1, H],
    ]) {
      const d = q[n] - p[n];
      if (Math.abs(d) < 1e-9) {
        if (p[n] < 0 || p[n] >= size) return;
        continue;
      }
      const [u, v] = [-p[n] / d, (size - p[n]) / d];
      start = Math.max(start, Math.min(u, v));
      end = Math.min(end, Math.max(u, v));
    }
    if (start > end) return;
    const length = Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]));
    const steps = Math.ceil(length * (end - start) * 1.2) + 1;
    for (let i = 0; i <= steps; i++) {
      const f = lerp(start, end, i / steps);
      plot(
        lerp(p[0], q[0], f),
        lerp(p[1], q[1], f),
        lerp(p[2], q[2], f) + bias,
        c,
        a,
      );
    }
  };
  const triangle = (a, b, c) => {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-6) return;
    const range = (n, size) => [
      Math.max(0, Math.floor(Math.min(a[n], b[n], c[n]))),
      Math.min(size - 1, Math.ceil(Math.max(a[n], b[n], c[n]))),
    ];
    const [x0, x1] = range(0, W);
    const [y0, y1] = range(1, H);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const u =
          ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
        const v =
          ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
        const w = 1 - u - v;
        if (Math.min(u, v, w) >= 0)
          plot(x, y, u * a[2] + v * b[2] + w * c[2], wall);
      }
  };
  const faces = [
    [0, 1, 2, 3],
    [0, 1, 5, 4],
    [3, 2, 6, 7],
    [1, 2, 6, 5],
    [0, 3, 7, 4],
  ];
  const edges = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 4],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ];
  return (t) => {
    depth.fill(0);
    each((x, y) => {
      const i = (y * W + x) * 3;
      light.set(y < HZ ? sky((y / HZ) ** 1.5) : ground, i);
    });
    const flown = (t / loop) * LENGTH;
    const eyeX = 0.8 * Math.sin(turn(t));
    const eyeY = 3.2 + 0.6 * Math.sin(turn(t));
    // The street
    for (let k = 0; k < 40; k++) {
      const z = k * 2 + 2 - (flown % 2);
      line(
        [-90, -eyeY, z],
        [90, -eyeY, z],
        cyan(0.55),
        0,
        clamp(1 - z / 60) * 0.8,
      );
    }
    for (let x = -60; x <= 60; x += 4)
      line(
        [x - eyeX, -eyeY, 0.8],
        [x - eyeX, -eyeY, 70],
        x ? cyan(0.4) : pink(0.75),
        0,
        x ? 0.6 : 0.9,
      );
    for (const { x, z, w, d, h, ink } of towers) {
      const front = mod(z - flown + 8, LENGTH) - 8;
      if (front + d < 0.6) continue;
      const [x0, x1] = [x - eyeX - w / 2, x - eyeX + w / 2];
      const [y0, y1] = [-eyeY, h - eyeY];
      const [z0, z1] = [Math.max(0.5, front), front + d];
      const corners = [z0, z1].flatMap((z) => [
        [x0, y0, z],
        [x1, y0, z],
        [x1, y1, z],
        [x0, y1, z],
      ]);
      const flat = corners.map(project);
      for (const [a, b, c, e] of faces) {
        triangle(flat[a], flat[b], flat[c]);
        triangle(flat[a], flat[c], flat[e]);
      }
      const bright = clamp(1 - front / 88);
      for (const [a, b] of edges)
        line(corners[a], corners[b], ink(bright), 0.004);
      // Floors on the side that faces the street
      const side = x < 0 ? x1 : x0;
      if (front < 45)
        for (let y = 2.5; y < h - 0.5; y += 2.5)
          line(
            [side, y - eyeY, z0],
            [side, y - eyeY, z1],
            ink(bright * 0.55),
            0.002,
          );
    }
  };
});

export const nebula = scene(({ light, put, each }) => {
  const gas = [
    gradient("#03060e", "#06223a", "#0a4a5a", "#1a8a8a", "#5ad0c0", "#c8fff0"),
    gradient("#06030e", "#2a0a3a", "#6a1a6a", "#b8307a", "#f07a9a", "#ffd8e0"),
    gradient("#0a0604", "#3a1a0a", "#8a3a14", "#d8702a", "#ffb860", "#fff0c8"),
  ];
  const [blue, white] = ["#a8b8ff", "#ffffff"].map(rgb);
  const r = rng(97);
  const stars = Array.from({ length: 260 }, () => [
    r() * W,
    r() * H,
    r() * TAU,
    1 + Math.floor(r() * 4),
    r(),
  ]);
  const big = Array.from({ length: 7 }, (_, i) => [
    ((i + 0.25 + r() * 0.5) * W) / 7,
    12 + r() * 62,
    r() * TAU,
  ]);
  return (t) => {
    // It swirls out and back, faster near the middle, while drifting in a circle
    const swirl = 0.16 * Math.sin(turn(t));
    const [mx, my] = [0.22 * Math.cos(turn(t)), 0.22 * Math.sin(turn(t))];
    each((x, y) => {
      const [dx, dy] = [(x - W / 2) / W, (y - H / 2) / W];
      const a = 0.4 + swirl / (0.3 + Math.hypot(dx, dy));
      const [ca, sa] = [Math.cos(a), Math.sin(a)];
      const px = (dx * ca - dy * sa) * 5 + mx + 20;
      const py = (dx * sa + dy * ca) * 5 + my + 20;
      const qx = fbm(px, py, 3, 1);
      const qy = fbm(px + 5.2, py + 1.3, 3, 2);
      const d = fbm(px + 3 * qx, py + 3 * qy, 4, 3);
      const h = fbm(px * 0.6 + qx * 1.5 + 9, py * 0.6 + 4, 2, 4);
      const v = clamp((d - 0.3) * 2.1) * (0.8 + qy * 0.5);
      // The colors run into each other
      const c = mix(
        mix(gas[0](v), gas[1](v), clamp((h - 0.39) / 0.06)),
        gas[2](v),
        clamp((h - 0.53) / 0.06),
      );
      light.set(c, (y * W + x) * 3);
    });
    for (const [x, y, phase, turns, size] of stars) {
      const i = (Math.floor(y) * W + Math.floor(x)) * 3;
      if (Math.max(light[i], light[i + 1], light[i + 2]) > 0.5) continue;
      const shine = 0.5 + 0.5 * Math.sin(turn(t, turns) + phase);
      put(x, y, size > 0.5 ? white : blue, shine * (0.4 + size * 0.6));
    }
    for (const [x, y, phase] of big) {
      const shine = 0.6 + 0.4 * Math.sin(turn(t, 2) + phase);
      for (let k = 1; k < 6; k++)
        for (const [dx, dy] of [
          [k, 0],
          [-k, 0],
          [0, k],
          [0, -k],
        ])
          put(x + dx, y + dy, blue, clamp(shine * 1.3 - k * 0.2));
      for (const [dx, dy] of [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ])
        put(x + dx, y + dy, blue, shine * 0.7);
      put(x, y, white);
    }
  };
});

export const julia = scene(({ light, each }) => {
  const ramp = gradient(
    "#0c0216",
    "#3a0a5a",
    "#8a1a8a",
    "#e0408a",
    "#ff9a5a",
    "#ffe08a",
    "#fffbe8",
  );
  const inside = rgb("#1c0834");
  const most = 160;
  const step = 2.2 / H;
  return (t) => {
    // c swings along the edge of the main cardioid, where the sets are richest
    const a = 2.3 + 0.5 * Math.sin(turn(t));
    const r = 1.06 + 0.03 * Math.sin(turn(t, 2));
    const cr = r * (Math.cos(a) / 2 - Math.cos(2 * a) / 4);
    const ci = r * (Math.sin(a) / 2 - Math.sin(2 * a) / 4);
    each((x, y) => {
      let zr = (x - W / 2 + 0.5) * step,
        zi = (y - H / 2 + 0.5) * step,
        rr = zr * zr,
        ii = zi * zi,
        i = 0;
      while (i < most && rr + ii < 64) {
        zi = 2 * zr * zi + ci;
        zr = rr - ii + cr;
        rr = zr * zr;
        ii = zi * zi;
        i++;
      }
      const n = i + 1 - Math.log2(Math.log2(rr + ii) / 2);
      light.set(
        i >= most
          ? inside
          : ramp(
              clamp(Math.log(Math.max(1, n)) / Math.log(most)) ** 1.25 * 1.05,
            ),
        (y * W + x) * 3,
      );
    });
  };
});

export const lorenz = scene(({ light, put, each }) => {
  // A stretch of the orbit that comes back to within 0.03 of where it began, so the
  // comet can fly around it forever.
  const COUNT = 2819,
    TRAIL = 1000,
    dt = 0.0065;
  const flow = ([x, y, z]) => [
    10 * (y - x),
    x * (28 - z) - y,
    x * y - (8 / 3) * z,
  ];
  const ahead = (p, v, s) => p.map((n, i) => n + v[i] * s);
  let at = [-3.2091324100398637, -0.12733044835007745, 26.086000804866973];
  const orbit = Array.from({ length: COUNT }, () => {
    const now = at;
    at = ahead(at, flow(ahead(at, flow(at), dt / 2)), dt);
    return now;
  });
  const comet = gradient(
    "#3a1050",
    "#7a1a8a",
    "#c02a8a",
    "#f05a6a",
    "#ff9a4a",
    "#ffd27a",
    "#ffffff",
  );
  const faint = gradient("#1c2850", "#3a4c90", "#6a84cc");
  const [speck, white] = ["#1a2036", "#ffffff"].map(rgb);
  return (t) => {
    light.fill(0);
    each((x, y) => x % 6 === 2 && y % 6 === 2 && put(x, y, speck, 1));
    const a = 0.75 + 0.3 * Math.sin(turn(t));
    const [ca, sa] = [Math.cos(a), Math.sin(a)];
    const points = orbit.map(([x, y, z]) => {
      const near = y * ca - x * sa;
      // Wider than it is tall, like the picture
      return [W / 2 + (x * ca + y * sa) * 3.3, H / 2 - (z - 25) * 2.35, near];
    });
    const stroke = (i, c, a) => {
      const [p, q] = [points[i], points[(i + 1) % COUNT]];
      const steps = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]));
      for (let k = 0; k < steps; k++)
        put(lerp(p[0], q[0], k / steps), lerp(p[1], q[1], k / steps), c, a);
    };
    for (let i = 0; i < COUNT; i++)
      stroke(i, faint((points[i][2] + 14) / 28), 0.75);
    const head = Math.floor((t / loop) * COUNT);
    for (let k = TRAIL; k > 0; k--)
      stroke(mod(head - k, COUNT), comet(1 - k / TRAIL), 1);
    const [x, y] = points[head];
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++)
        put(x + dx, y + dy, white, clamp(3.2 - Math.hypot(dx, dy)));
  };
});

export const mandelbrot = scene(({ light, each }) => {
  const colors = gradient(
    [0, "#0a0a3a"],
    [0.12, "#1c3aa0"],
    [0.24, "#2fa8e0"],
    [0.34, "#bff4ff"],
    [0.4, "#fff6c0"],
    [0.5, "#ffc040"],
    [0.6, "#e0501a"],
    [0.7, "#7a1040"],
    [0.8, "#5a0a5a"],
    [0.9, "#2a0a6a"],
    [1, "#0a0a3a"],
  );
  const inside = rgb("#07071a");
  // The original dives into the seahorse valley, where a wide frame turns mostly black.
  // The branches at the edge keep it full.
  const TARGET = [-0.1011, 0.95629];
  const START = [-0.75, 0];
  const TALL = 1.2; // half the height at the start
  const deepest = Math.log(TALL / 0.025);
  return (t) => {
    const zoom = deepest * (0.5 - 0.5 * Math.cos(turn(t)));
    const k = Math.exp(-zoom);
    const step = (2 * TALL * k) / H;
    const [cx, cy] = TARGET.map((v, i) => v + (START[i] - v) * k);
    const most = Math.floor(80 + zoom * 30);
    const shift = turn(t, 3) / TAU;
    // Two samples a dot, or the fine filaments turn to noise
    const shade = (cr, ci) => {
      const q = (cr - 0.25) ** 2 + ci * ci;
      if (
        q * (q + cr - 0.25) < 0.25 * ci * ci ||
        (cr + 1) ** 2 + ci * ci < 0.0625
      )
        return inside;
      let [zr, zi, rr, ii, i] = [0, 0, 0, 0, 0];
      while (i < most && rr + ii < 256) {
        zi = 2 * zr * zi + ci;
        zr = rr - ii + cr;
        rr = zr * zr;
        ii = zi * zi;
        i++;
      }
      if (i >= most) return inside;
      const n = Math.max(0, i + 1 - Math.log2(Math.log2(rr + ii) / 2));
      return colors(mod(Math.log(n + 1) * 0.42 + shift, 1));
    };
    each((x, y) => {
      const cr = cx + (x - W / 2) * step;
      const ci = cy + (y - H / 2) * step;
      const [a, b] = [
        shade(cr + step * 0.25, ci + step * 0.25),
        shade(cr + step * 0.75, ci + step * 0.75),
      ];
      light.set(mix(a, b, 0.5), (y * W + x) * 3);
    });
  };
});

export const pipeFlyer = scene(({ light, put, each }) => {
  const GROUND = 86,
    BIRD = 50,
    SPACING = 58,
    WIDE = 18,
    GAP = 36,
    FIRST = 60,
    FPS = 60;
  const gaps = [26, 38, 20, 32, 44, 30]; // one loop of pipes
  const speed = (gaps.length * SPACING) / loop;
  const gapOf = (k) => gaps[mod(k, gaps.length)];
  // Flaps whenever the bird sinks below the next gap. With these numbers it settles into
  // a flight that repeats, so a few laps are flown before the one that is kept.
  const flight = [];
  let [y, fall] = [40, 0];
  for (let s = 0; s < loop * FPS * 10; s++) {
    const behind = (s % (loop * FPS)) * (speed / FPS) + BIRD - WIDE - 6 - FIRST;
    const next = gapOf(Math.floor(behind / SPACING) + 1);
    if (y > next + GAP * 0.62 && fall > -5) fall = -38;
    fall += 130 / FPS;
    y += fall / FPS;
    flight[s % (loop * FPS)] = [y, fall];
  }
  const sky = gradient("#123a5c", "#1c6484", "#3a9ab0", "#8accc8");
  const tube = gradient("#c8ff90", "#8ae048", "#4aa82a", "#24661a", "#184a12");
  const [cloud, shade, city, lamp, hedge, leaf, sand, stripe, dirt] = [
    "#74a8ba",
    "#447a90",
    "#2a7488",
    "#ffd98a",
    "#2c7a48",
    "#5ab070",
    "#dec890",
    "#c09a58",
    "#7a5a32",
  ].map(rgb);
  const [ink, body, belly, wing, beak, white] = [
    "#04080c",
    "#ffd23a",
    "#ffb01e",
    "#fff0a0",
    "#ff6a1a",
    "#ffffff",
  ].map(rgb);
  const r = rng(5);
  const homes = Array.from({ length: 12 }, () => 6 + Math.floor(r() * 14));
  const puffs = [
    [0, 0, 7],
    [-9, 2, 5],
    [9, 2, 5],
    [4, -3, 5],
  ];
  return (t) => {
    const flown = t * speed;
    each((x, y) => light.set(sky(y / GROUND), (y * W + x) * 3));
    // Each layer moves by whole repeats of its own pattern
    const drift = (t / loop) * 116;
    for (let k = 0; k < 5; k++) {
      const cx = k * 58 - (drift % 116) + 46;
      const cy = k % 2 ? 27 : 13;
      for (const [part, c] of [
        [1.5, shade],
        [0, cloud],
      ])
        for (const [dx, dy, size] of puffs)
          for (let y = -size; y <= 3 - dy; y++)
            for (let x = -size; x <= size; x++)
              if (Math.hypot(x, y) < size)
                put(cx + dx + x, cy + dy + y + part, c, 0.9);
    }
    for (let x = 0; x < W; x++) {
      const far = Math.floor(x + (t / loop) * 120);
      const h = homes[mod(Math.floor(far / 10), 12)];
      for (let k = 0; k < h; k++) {
        const window =
          k % 4 === 2 && k < h - 1 && [3, 6].includes(mod(far, 10));
        put(x, GROUND - 5 - k, window ? lamp : city, window ? 0.8 : 1);
      }
      const bush =
        5 + 2 * Math.abs(Math.sin(((x + (t / loop) * 200) * TAU) / 40));
      for (let k = 0; k < bush; k++)
        put(x, GROUND - 1 - k, k > bush - 1.5 ? leaf : hedge);
    }
    // The round light on the pipes follows the original's shaded columns
    for (let k = Math.floor((flown - FIRST) / SPACING) - 1; ; k++) {
      const left = Math.round(FIRST + k * SPACING - flown);
      if (left > W + 3) break;
      const top = gapOf(k);
      for (let y = 0; y < GROUND; y++) {
        if (y >= top && y < top + GAP) continue;
        const lip = y >= top - 6 && y < top + GAP + 6;
        const edge = [top - 6, top - 1, top + GAP, top + GAP + 5].includes(y);
        const [from, to] = lip ? [-2, WIDE + 2] : [0, WIDE];
        for (let x = from; x < to; x++) {
          const u = (x - from) / (to - from - 1);
          const rim = edge || x === from || x === to - 1;
          put(left + x, y, rim ? ink : tube(Math.abs(u - 0.25) * 1.3));
        }
      }
    }
    for (let y = GROUND; y < H; y++)
      for (let x = 0; x < W; x++) {
        const lane = mod(x + Math.floor(flown) + y, 12) < 6;
        const c =
          y === GROUND
            ? ink
            : y < GROUND + 5
              ? lane
                ? leaf
                : tube(0.3)
              : y < GROUND + 7
                ? stripe
                : mix(sand, dirt, (y - GROUND - 7) / 9);
        put(x, y, c);
      }
    // The bird leans into its climb and its fall
    const [at, sink] = flight[Math.floor(t * FPS) % flight.length];
    const lean = clamp(sink / 60, -0.45, 0.6);
    const flap = Math.sin(turn(t, 36)) * 2.5;
    const [ca, sa] = [Math.cos(lean), Math.sin(lean)];
    const oval = (x, y, cx, cy, rx, ry) =>
      ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
    for (let dy = -10; dy <= 10; dy++)
      for (let dx = -13; dx <= 13; dx++) {
        const x = dx * ca + dy * sa;
        const y = dy * ca - dx * sa;
        const c = oval(x, y, 4.5, -2, 1.3, 1.6)
          ? ink
          : oval(x, y, 4, -2, 2.8, 2.8)
            ? white
            : oval(x, y, -4, flap * 0.6, 4, 2.4)
              ? wing
              : oval(x, y, 8, 1.6, 3.6, 1.8)
                ? beak
                : oval(x, y, 0, 0, 7.6, 5.8)
                  ? y > 2.4
                    ? belly
                    : body
                  : oval(x, y, 0, 0, 9, 7.2) ||
                      oval(x, y, 8, 1.6, 5, 3.2) ||
                      oval(x, y, -4, flap * 0.6, 5.4, 3.8)
                    ? ink
                    : null;
        if (c) put(BIRD + dx, at + dy, c);
      }
  };
});

// The picture is a photo, so it is only loaded with its scene.
export async function oceanSunset() {
  const { data, meta: photo } =
    await import("./vendor/ascii-magic/ocean-sunset.js");
  const { cols, rows, palette } = photo;
  // 16:9 photo, 2:1 scene: the full width, without a strip of sky and one of sea
  const scale = cols / W;
  const cut = (rows - H * scale) / 2;
  const pixels = data.color.map((row, y) =>
    [...row].map((key, x) =>
      rgb(palette[key]).map((v) => v * (0.3 + 0.1 * data.level[y][x])),
    ),
  );
  const pixel = (x, y) => pixels[clamp(y, 0, rows - 1)][clamp(x, 0, cols - 1)];
  const sample = (x, y) => {
    const [sx, sy] = [(x + 0.5) * scale - 0.5, (y + 0.5) * scale - 0.5 + cut];
    const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
    return mix(
      mix(pixel(x0, y0), pixel(x0 + 1, y0), sx - x0),
      mix(pixel(x0, y0 + 1), pixel(x0 + 1, y0 + 1), sx - x0),
      sy - y0,
    );
  };
  return scene(({ light, put, each }) => {
    const still = new Float32Array(light.length);
    each((x, y) => still.set(sample(x, y), (y * W + x) * 3));
    const dark = rgb("#000002");
    const blob = (x, y, r) => {
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++)
          if (dx * dx + dy * dy <= r * r + 0.5) put(x + dx, y + dy, dark);
    };
    // Where each palm stands, its height, how it leans and the size of its crown
    const palms = [
      [0.03, 0.72, 0.08, 0.17],
      [0.13, 0.5, 0.045, 0.12],
      [0.97, 0.75, -0.085, 0.18],
      [0.875, 0.48, -0.05, 0.12],
    ];
    const curve = (a, b, c, u) =>
      (1 - u) ** 2 * a + 2 * (1 - u) * u * b + u * u * c;
    return (t) => {
      light.set(still);
      for (const [base, tall, lean, crown] of palms) {
        const x0 = base * W;
        const x1 = x0 + lean * W + Math.sin(turn(t) + base * 9) * 0.01 * W;
        const [y0, y1] = [H + 2, H - tall * H];
        for (let i = 0; i <= 120; i++) {
          const u = i / 120;
          blob(
            curve(x0, x0 + lean * W * 0.15, x1, u),
            curve(y0, (y0 + y1) / 2, y1, u),
            u < 0.35 ? 2 : u < 0.8 ? 1.5 : 1,
          );
        }
        for (let f = 0; f < 11; f++) {
          const spread = (f / 10) * Math.PI;
          const angle =
            Math.PI + spread + Math.sin(turn(t, 2) + f * 1.7 + base * 7) * 0.05;
          const length = crown * W * (0.75 + 0.3 * Math.sin(f * 2.3 + 1));
          for (let i = 0; i <= 60; i++) {
            const u = i / 60;
            const x = x1 + Math.cos(angle) * length * u;
            const y =
              y1 + length * (u * u * 0.62 - Math.sin(spread) * 0.55 * u * 0.7);
            blob(x, y, u < 0.5 ? 1 : 0);
            if (i % 3 || u < 0.12) continue;
            for (let k = Math.max(1, Math.round(3.4 * (1 - u))); k > 0; k--)
              put(x, y + k, dark);
          }
        }
        blob(x1, y1 + 1, 2);
        blob(x1 - 1.5, y1 + 3, 1);
        blob(x1 + 1.5, y1 + 3, 1);
      }
      // Two flocks, half a crossing apart
      for (const half of [0, 0.5]) {
        const p = mod(t / (2 * loop) + half + 0.2, 1);
        for (let i = 0; i < 9; i++) {
          const x = lerp(W + 10, -50, p) + ((i * 7) % 23) + i * 2;
          const y =
            22 +
            Math.sin(p * TAU) * 4 +
            ((i * 5) % 9) -
            4 +
            Math.sin(turn(t, 3) + i * 1.3);
          const up = Math.sin(turn(t, 15) + i * 1.3) > 0;
          put(x, y, dark);
          for (const side of [-1, 1]) {
            put(x + side, y - (up ? 1 : 0), dark);
            put(x + 2 * side, y + (up ? -2 : 1), dark);
          }
        }
      }
    };
  });
}
