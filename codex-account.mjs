// Daily Codex totals kept by the user's own account. They cover deleted logs and other
// computers. Codex itself makes the request with its saved login. Nothing is uploaded.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const windows = process.platform === "win32";

// Every Codex program that could answer, best first. The desktop app and the editor
// extensions bring their own, which is not on the PATH.
async function codexPrograms(homes, extra) {
  if (process.env.TOKENFLEX_CODEX_BIN) return [process.env.TOKENFLEX_CODEX_BIN];
  const exe = windows ? "codex.exe" : "codex";
  const under = async (dir, pattern, ...rest) =>
    (await readdir(dir).catch(() => []))
      .filter((name) => pattern.test(name))
      .sort()
      .reverse()
      .map((name) => join(dir, name, ...rest));
  const apps = ["/Applications", join(homedir(), "Applications")];
  const files = [
    ...extra,
    ...apps.flatMap((dir) =>
      ["Codex", "ChatGPT"].map((name) =>
        join(dir, name + ".app", "Contents", "Resources", exe),
      ),
    ),
    "/usr/lib/chatgpt/resources/codex",
    ...homes.flatMap((home) => [
      join(home, "packages", "standalone", "current", "bin", exe),
      join(home, "packages", "standalone", "current", exe),
      join(home, "plugins", ".plugin-appserver", exe),
    ]),
  ];
  if (process.env.LOCALAPPDATA) {
    const bin = join(process.env.LOCALAPPDATA, "OpenAI", "Codex", "bin");
    files.push(join(bin, exe), ...(await under(bin, /./, exe)));
  }
  for (const editor of [".vscode", ".vscode-insiders", ".cursor", ".windsurf"])
    for (const bin of await under(
      join(homedir(), editor, "extensions"),
      /^openai\.chatgpt-/,
      "bin",
    ))
      files.push(...(await under(bin, /./, exe)));
  return ["codex", ...new Set(files.filter((file) => existsSync(file)))];
}

// Resolves to [{ startDate, tokens }], or null when this program cannot answer.
function readAccount(program, home, timeout) {
  return new Promise((resolve) => {
    const child = spawn(program, ["app-server"], {
      env: { ...process.env, CODEX_HOME: home },
      stdio: ["pipe", "pipe", "ignore"],
      shell: windows && program === "codex", // npm installs codex.cmd there
      windowsHide: true,
    });
    const finish = (days) => {
      clearTimeout(timer);
      child.stdin.end();
      child.kill();
      resolve(Array.isArray(days) ? days : null);
    };
    const timer = setTimeout(finish, timeout);
    child.on("error", () => finish());
    child.on("close", () => finish());
    child.stdin.on("error", () => {});
    const send = (message) => child.stdin.write(JSON.stringify(message) + "\n");
    createInterface({ input: child.stdout }).on("line", (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (message.id === 1) {
        if (message.error) return finish();
        send({ method: "initialized" });
        send({ id: 2, method: "account/usage/read", params: {} });
      } else if (message.id === 2)
        finish(message.result && (message.result.dailyUsageBuckets ?? []));
    });
    const clientInfo = { name: "tokenflex", title: "AI Wrapped", version: "1" };
    send({ id: 1, method: "initialize", params: { clientInfo } });
  });
}

// Tokens per UTC day over all signed-in accounts, and whether any account did not answer.
export async function codexAccountDays(homes, extra = [], timeout = 20_000) {
  const signedIn = homes.filter((home) => existsSync(join(home, "auth.json")));
  if (!signedIn.length) return { days: new Map(), unanswered: false };
  const programs = await codexPrograms(homes, extra);
  const accounts = await Promise.all(
    signedIn.map(async (home) => {
      const deadline = Date.now() + 2 * timeout;
      for (const program of programs) {
        if (Date.now() > deadline) break;
        const days = await readAccount(program, home, timeout);
        if (days) return days;
      }
      return null;
    }),
  );
  const days = new Map();
  const seen = new Set();
  for (const account of accounts.filter(Boolean)) {
    // Two folders can share one account. Only today's total may differ between reads.
    const key = JSON.stringify(account.slice(0, -1));
    if (account.length > 1 && seen.has(key)) continue;
    seen.add(key);
    for (const { startDate, tokens } of account)
      if (/^\d{4}-\d{2}-\d{2}$/.test(startDate) && Number(tokens) > 0)
        days.set(startDate, (days.get(startDate) ?? 0) + Number(tokens));
  }
  return { days, unanswered: accounts.includes(null) };
}

// What the account has beyond the local logs. Both sides count in UTC days.
export const missingCodexDays = (known, account) =>
  [...account]
    .map(([date, tokens]) => [date, tokens - (known.get(date) ?? 0)])
    .filter(([, tokens]) => tokens > 0);
