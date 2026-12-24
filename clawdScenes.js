// Clawd scenes, drawn on a canvas and reduced to the same 200 × 100 dot grid as the
// ascii.rest pieces. They follow that library's piece format, but need a browser.
const W = 200,
  H = 100,
  Z = 8,
  loop = 12;
const claude =
  "M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z";
// Every color with four bits per channel.
const palette = Array.from(
  { length: 4096 },
  (_, i) =>
    "#" + [...i.toString(16).padStart(3, "0")].map((v) => v + v).join(""),
);
export const meta = { cols: W, rows: H, loop, ground: "#05070c", palette };

const create = (id) => () => {
  const canvas = document.createElement("canvas");
  canvas.width = W * Z;
  canvas.height = H * Z;
  const c = canvas.getContext("2d", { willReadFrequently: true });
  c.scale(Z, Z);
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  const mirror = copy.getContext("2d", { willReadFrequently: true });
  let t = 0,
    seed = 7;
  // Whole numbers of turns, so that every movement ends where it started.
  const wave = (turns) => Math.cos((turns * 2 * Math.PI * t) / loop);
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const rect = (x, y, w, h, fill) => {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  };
  const disc = (x, y, r, fill) => {
    c.fillStyle = fill;
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fill();
  };
  const sky = (y0, y1, ...stops) => {
    const g = c.createLinearGradient(0, y0, 0, y1);
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
    rect(0, y0, W, y1 - y0, g);
  };
  // rgb is "r,g,b"; the light adds to whatever is already there
  const glow = (x, y, r, rgb, a = 1) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${a})`);
    g.addColorStop(0.4, `rgba(${rgb},${a * 0.35})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    c.save();
    c.globalCompositeOperation = "lighter";
    rect(x - r, y - r, 2 * r, 2 * r, g);
    c.restore();
  };
  const stars = (n, bottom) => {
    for (let i = 0; i < n; i++) {
      const v = (90 + rnd() * 165) * (0.7 + 0.3 * wave(1 + (i % 4)));
      rect(
        Math.floor(rnd() * W),
        Math.floor(rnd() * bottom),
        1,
        1,
        `rgb(${v},${v},${v + 20})`,
      );
    }
  };
  const land = (y, fill, waves) => {
    c.fillStyle = fill;
    c.beginPath();
    c.moveTo(0, H);
    for (let x = 0; x <= W; x++)
      c.lineTo(
        x,
        y - waves.reduce((s, [a, f, p]) => s + a * Math.sin(x * f + p), 0),
      );
    c.lineTo(W, H);
    c.fill();
  };
  const sun = (x, y, size, fill) => {
    c.save();
    c.translate(x, y);
    c.rotate(0.2 * Math.sin((2 * Math.PI * t) / loop));
    c.scale(size / 24, size / 24);
    c.translate(-12, -12);
    c.fillStyle = fill;
    c.fill(new Path2D(claude), "evenodd");
    c.restore();
  };
  // Clawd, on the pixel grid of the Claude Code welcome screen. Pixels are twice as
  // tall as they are wide; x, y is the top-left of the 16 × 5 sprite. The last two
  // values move the arms.
  const clawd = (x, y, left, right) => {
    const u = 4;
    const [top, body, low] = ["#ff9a70", "#f5865e", "#e87048"];
    const px = (a, b, w, fill, dy = 0, h = 2 * u) =>
      rect(x + a * u, y + b * 2 * u + dy, w * u, h, fill);
    for (const a of [3, 5, 10, 12]) px(a, 4, 1, low);
    const bob = t % 2 >= 1 ? 1 : 0;
    px(2, 0, 12, top, bob);
    px(2, 1, 12, body, bob);
    px(2, 2, 12, body, bob);
    px(0, 2, 2, body, bob + left);
    px(14, 2, 2, body, bob + right);
    px(2, 3, 12, low, bob);
    const blink = t % 4 >= 3.7;
    for (const a of [4, 11])
      px(a, 1, 1, "#000", bob + (blink ? 3 : 0), blink ? 2 : 2 * u);
  };
  // Mirror everything above the waterline, broken into ripples
  const water = (line, strength, tint) => {
    mirror.drawImage(canvas, 0, 0);
    rect(0, line, W, H - line, tint);
    for (let y = line; y < H; y++) {
      const d = y - line;
      const src = line - 1 - d * 1.6;
      if (src < 0) break;
      const shift = Math.sin(y * 1.7) * (0.6 + d * 0.09);
      c.globalAlpha =
        strength *
        (1 - d / (H - line + 14)) *
        (0.72 + 0.28 * Math.sin(y * 2.4));
      c.drawImage(copy, 0, src * Z, W * Z, Z, shift, y, W, 1);
    }
    c.globalAlpha = 1;
  };

  const draw = {
    "clawd-dawn"() {
      sky(0, 74, "#0d0a18", "#241427", "#5a2a2c", "#a14f35");
      stars(45, 34);
      glow(142, 40, 62, "255,140,80", 0.55 + 0.05 * wave(3));
      sun(142, 38, 50, "#ffd0a0");
      land(72, "#54262a", [
        [4, 0.045, 1],
        [2, 0.09, 0],
      ]);
      land(80, "#2c1520", [
        [3, 0.035, 4],
        [1, 0.12, 2],
      ]);
      glow(142, 78, 45, "255,120,70", 0.22);
      // Stands, breathes, and waves for a while.
      const waving = t >= 4 && t < 7 && Math.floor(t * 4) % 2 === 0;
      clawd(38, 41, 0, waving ? -8 : 0);
      land(83, "#1b0e17", [[1.5, 0.05, 2]]);
      for (let i = 0; i < 90; i++)
        rect(rnd() * W, 84 + rnd() * 15, 1 + rnd() * 3, 0.8, "#75382f");
    },
    "clawd-terminal"() {
      sky(0, 82, "#08080d", "#11101a");
      rect(0, 82, W, 18, "#15111a");
      glow(66, 44, 85, "90,120,190", 0.32);
      c.fillStyle = "#4a5270";
      c.beginPath();
      c.roundRect(18, 12, 98, 66, 3);
      c.fill();
      rect(20, 20, 94, 56, "#0a0c14");
      ["#ff5f57", "#febc2e", "#28c840"].forEach((f, i) =>
        disc(24 + i * 6, 16, 1.7, f),
      );
      const ink = ["#e8845f", "#7fb4ff", "#8be0a4", "#c9a2ff", "#c4cbe0"];
      const rows = [
        [0, 4, 0, 26, 4],
        [6, 14, 1, 20, 4],
        [6, 9, 3, 30, 2],
        [12, 22, 2, 12, 4],
        [12, 12, 4, 24, 1],
        [6, 18, 3, 9, 0],
        [0, 8, 1, 34, 4],
      ];
      // The finished code shows first, then clears and is typed out again.
      const typing = t >= 2.5 && t < 11;
      let typed = typing ? (t - 3) * 32 : Infinity;
      rows.forEach(([indent, a, ca, b, cb], i) => {
        const y = 24 + i * 6;
        const first = Math.min(a, Math.max(0, Math.floor(typed)));
        const second = Math.min(b, Math.max(0, Math.floor(typed - a)));
        rect(25 + indent, y, first, 2, ink[ca]);
        rect(28 + indent + a, y, second, 2, ink[cb]);
        typed -= a + b;
      });
      c.strokeStyle = "#ff9a70";
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(26, 67);
      c.lineTo(29, 69.5);
      c.lineTo(26, 72);
      c.stroke();
      if (typing || t % 1 < 0.5) rect(33, 67, 4, 5, "#ffffff");
      glow(152, 62, 48, "230,120,80", 0.28);
      const tap = typing ? (Math.floor(t * 5) % 2 ? 3 : -3) : 0;
      clawd(124, 42, tap, -tap);
      water(82, 0.55, "#0d0b12");
    },
  }[id];

  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
    (v) => v / 16 - 0.47,
  );
  const COVER = [0, 0.3, 0.6, 1];
  return (time, { color }) => {
    t = time % loop;
    seed = 7;
    draw();
    // Average each cell, then trade brightness for dot size with ordered dither
    const { data } = c.getImageData(0, 0, canvas.width, canvas.height);
    const sums = new Float64Array(W * H * 3);
    for (let y = 0, k = 0; y < H * Z; y++)
      for (let x = 0; x < W * Z; x++, k += 4) {
        const at = (((y / Z) | 0) * W + ((x / Z) | 0)) * 3;
        sums[at] += data[k];
        sums[at + 1] += data[k + 1];
        sums[at + 2] += data[k + 2];
      }
    let text = "";
    for (let y = 0, at = 0; y < H; y++) {
      if (y) text += "\n";
      for (let x = 0; x < W; x++, at++) {
        const rgb = [0, 1, 2].map((n) => sums[at * 3 + n] / (Z * Z * 255));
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
  };
};
export const dawn = { meta, default: create("clawd-dawn") };
export const terminal = { meta, default: create("clawd-terminal") };
