// The one-line connector: scans local usage, then opens the site with the totals in the URL fragment.
// Bundled to /connect.mjs and piped into Node, so it must stay dependency-free and ASCII-only.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { scanHistory } from "./server.mjs";
import { encodeHandoff } from "./handoff.js";
import {
  compact,
  localTools as all,
  sources,
  wrappedYear as year,
} from "./stats.js";

function openBrowser(url) {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32" || process.env.WSL_DISTRO_NAME
        ? ["cmd.exe", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  const child = spawn(command, args, { stdio: "ignore", detached: true });
  child.on("error", () => {}); // the address is printed as well
  child.unref();
}

// The full link can exceed command-line limits, so the browser gets a short
// single-use loopback address that forwards it to the site.
async function handOver(link) {
  const path = "/" + randomBytes(16).toString("hex");
  const server = createServer((req, res) => {
    if (req.method !== "GET" || req.url !== path) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      connection: "close",
    });
    res.end(
      `<!doctype html><title>AI Wrapped</title><script>location.replace(${JSON.stringify(link)})</script>`,
      () => {
        clearTimeout(timer);
        server.close();
        server.closeIdleConnections?.();
      },
    );
  });
  const timer = setTimeout(() => {
    console.error("The browser did not open. Run the command again.");
    process.exit(1);
  }, 180_000);
  await new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const url = `http://127.0.0.1:${server.address().port}${path}`;
  console.log("\nOpening your browser. If nothing happens, visit:\n" + url);
  openBrowser(url);
}

// A line that keeps moving while files are read. Left out when the output is saved.
function spinner() {
  const live = process.stdout.isTTY;
  const started = Date.now();
  let name = "";
  let turn = 0;
  const clear = () => live && process.stdout.write("\r\x1b[K");
  const draw = () => {
    const seconds = Math.floor((Date.now() - started) / 1000);
    const at = turn++ % 10;
    const bar = "-".repeat(at) + "=>" + "-".repeat(10 - at);
    process.stdout.write(`\r\x1b[K  [${bar}] Reading ${name} (${seconds}s)`);
  };
  const timer = live && setInterval(draw, 120);
  return {
    show(next) {
      name = next;
      if (live) draw();
    },
    print(line) {
      clear();
      console.log(line);
      if (live) draw();
    },
    stop() {
      clearInterval(timer);
      clear();
    },
  };
}

// Node 22 and 23 announce that their SQLite support is experimental.
process.removeAllListeners("warning");

async function run() {
  const args = process.argv.slice(2);
  const site = args.find((arg) => /^https?:\/\//.test(arg));
  const origin = new URL(site ?? "https://tokenflex.codes").origin;
  const only = [
    ...new Set(
      args
        .filter((arg) => arg !== site)
        .map((arg) => (/^(cursor|grokbot)$/.test(arg) ? "grokbuild" : arg)),
    ),
  ];
  const unknown = only.find((arg) => !all.includes(arg));
  if (unknown) throw Error("Unknown source. Choose from: " + all.join(", "));

  console.log(
    `Looking for ${year} AI usage on this computer. A long history can take a minute.\n`,
  );
  const data = {};
  const notes = [];
  const scans = (only.length ? only : all).map((name) => {
    const id = name + "-local";
    const scan = scanHistory(id, year, notes);
    scan.catch(() => {}); // reported below, in order
    return [id, scan];
  });
  const status = spinner();
  const slow = setTimeout(
    () =>
      status.print("  Still reading. A large history takes a few minutes.\n"),
    15_000,
  );
  const missing = [];
  for (const [id, scan] of scans) {
    status.show(sources[id][0]);
    let result;
    try {
      const rows = await scan;
      if (rows.length) {
        data[id] = rows;
        const days = new Set(rows.map((r) => r.date)).size;
        result = `${compact(rows.reduce((n, r) => n + r.tokens, 0))} tokens on ${days} ${days === 1 ? "day" : "days"}`;
      }
    } catch (error) {
      if (error.status !== 404)
        result = error.status ? error.message : "could not be read";
    }
    if (result) status.print("  " + sources[id][0].padEnd(18) + result);
    else missing.push(sources[id][0]);
  }
  clearTimeout(slow);
  status.stop();
  if (missing.length)
    console.log("\nNothing found for " + missing.join(", ") + ".");
  if (
    only.includes("grokbuild") &&
    missing.includes(sources["grokbuild-local"][0])
  )
    notes.push(
      "To read Grok Build or Grok Bot usage, sign in to the Grok Build app on this computer. Grok Bot uses the same account.",
    );
  if (data["grokbuild-local"])
    notes.push(
      "Grok Build and Grok Bot keep your usage online. It came from cursor.com, with the login saved on this computer.",
    );
  for (const note of notes) console.log("\n" + note);
  const claude = data["claude-local"];
  const deleted = (rows, test) =>
    new Set(rows.filter(test).map((r) => r.date)).size;
  const rows = Object.values(data).flat();
  const estimates = deleted(rows, (r) => r.estimated);
  const { "grokbuild-local": online, ...logs } = data; // not from logs
  const activeOnly = deleted(Object.values(logs).flat(), (r) => !r.tokens);
  if (estimates)
    console.log(
      `\nLogs for ${estimates} of these days were deleted. Their totals are estimates from Claude Code's saved stats.`,
    );
  if (activeOnly)
    console.log(
      `\nLogs for ${activeOnly} of these days were deleted, but a record of the prompts remains.\nThey count for streaks and active days. Their tokens are lost.`,
    );
  if (
    !estimates &&
    !activeOnly &&
    claude &&
    Date.now() - Date.parse(claude[0].date) < 35 * 86400000
  )
    console.log(
      `\nClaude Code usage starts on ${claude[0].date}. It deletes logs after 30 days, and no older history was found on this computer.`,
    );
  if (!Object.keys(data).length) throw Error(`No ${year} usage found.`);

  const link = origin + "/" + (await encodeHandoff(data));
  console.log("\nOnly daily totals per model are passed to the page.");
  const headless =
    process.env.SSH_CONNECTION ||
    (process.platform === "linux" &&
      !process.env.DISPLAY &&
      !process.env.WAYLAND_DISPLAY &&
      !process.env.WSL_DISTRO_NAME);
  if (headless) console.log("\nOpen this link in your own browser:\n" + link);
  else await handOver(link);
}
run().catch((error) => {
  console.error("\n" + error.message);
  process.exitCode = 1;
});
