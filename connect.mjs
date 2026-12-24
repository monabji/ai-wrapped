// The one-line connector: scans local usage, then opens the site with the totals in the URL fragment.
// Bundled to /connect.mjs and piped into Node, so it must stay dependency-free and ASCII-only.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { scanHistory } from "./server.mjs";
import { encodeHandoff } from "./handoff.js";
import { sources, compact, wrappedYear as year } from "./stats.js";

const all = ["claude", "codex", "gemini", "opencode"];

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

async function run() {
  const args = process.argv.slice(2);
  const site = args.find((arg) => /^https?:\/\//.test(arg));
  const origin = new URL(site ?? "https://tokenflex.codes").origin;
  const only = args.filter((arg) => arg !== site);
  const unknown = only.find((arg) => !all.includes(arg));
  if (unknown) throw Error("Unknown source. Choose from: " + all.join(", "));

  console.log(`Looking for ${year} AI usage on this computer...\n`);
  const data = {};
  for (const name of only.length ? only : all) {
    const id = name + "-local";
    let result = "none found";
    try {
      const rows = await scanHistory(id, year);
      if (rows.length) {
        data[id] = rows;
        const days = new Set(rows.map((r) => r.date)).size;
        result = `${compact(rows.reduce((n, r) => n + r.tokens, 0))} tokens on ${days} ${days === 1 ? "day" : "days"}`;
      }
    } catch (error) {
      if (error.status !== 404)
        result = error.status ? error.message : "could not be read";
    }
    console.log("  " + sources[id][0].padEnd(12) + result);
  }
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 15))
    console.log(
      "\nNode 22.15 or newer also reads OpenCode and compressed Codex logs.",
    );
  const claude = data["claude-local"];
  const deleted = (rows, test) =>
    new Set(rows.filter(test).map((r) => r.date)).size;
  const rows = Object.values(data).flat();
  const estimates = deleted(rows, (r) => r.estimated);
  const activeOnly = deleted(rows, (r) => !r.tokens);
  if (estimates)
    console.log(
      `\nLogs for ${estimates} of these days were deleted. Their totals are estimates from Claude Code's saved stats.`,
    );
  if (activeOnly)
    console.log(
      `\nLogs for ${activeOnly} of these days were deleted, but the prompt history remains.\nThey count for streaks and active days. Their tokens are lost.`,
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
