// Daily Codex totals kept by the user's own account. They cover deleted logs and other
// computers. Codex itself makes the request with its saved login. Nothing is uploaded.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

// Resolves to [{ startDate, tokens }], or [] whenever Codex cannot answer.
function readAccount(home, timeout) {
  return new Promise((resolve) => {
    const child = spawn("codex", ["app-server"], {
      env: { ...process.env, CODEX_HOME: home },
      stdio: ["pipe", "pipe", "ignore"],
      shell: process.platform === "win32", // npm installs codex.cmd there
      windowsHide: true,
    });
    const finish = (days) => {
      clearTimeout(timer);
      child.stdin.end();
      child.kill();
      resolve(Array.isArray(days) ? days : []);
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
      } else if (message.id === 2) finish(message.result?.dailyUsageBuckets);
    });
    const clientInfo = { name: "tokenflex", title: "AI Wrapped", version: "1" };
    send({ id: 1, method: "initialize", params: { clientInfo } });
  });
}

// Tokens per day over all signed-in accounts.
export async function codexAccountDays(homes, timeout = 10_000) {
  const signedIn = homes.filter((home) => existsSync(join(home, "auth.json")));
  const accounts = await Promise.all(
    signedIn.map((home) => readAccount(home, timeout)),
  );
  const days = new Map();
  const seen = new Set();
  for (const account of accounts) {
    // Two folders can share one account. Only today's total may differ between reads.
    const key = JSON.stringify(account.slice(0, -1));
    if (account.length > 1 && seen.has(key)) continue;
    seen.add(key);
    for (const { startDate, tokens } of account)
      if (/^\d{4}-\d{2}-\d{2}$/.test(startDate) && Number(tokens) > 0)
        days.set(startDate, (days.get(startDate) ?? 0) + Number(tokens));
  }
  return days;
}

// What the account has beyond the local logs. Its days can start at another hour than local
// ones, so next to days with local usage, a gap may only be shifted usage. There the extra is
// capped at the difference over all those days, then spread over the ones that lack it.
export function missingCodexDays(known, account) {
  const near = (date) =>
    [-1, 0, 1].some((step) =>
      known.has(
        new Date(Date.parse(date) + step * 86400000).toISOString().slice(0, 10),
      ),
    );
  const missing = [];
  const gaps = [];
  let surplus = 0,
    lacking = 0;
  for (const [date, tokens] of account) {
    if (!near(date)) {
      missing.push([date, tokens]);
      continue;
    }
    const gap = tokens - (known.get(date) ?? 0);
    surplus += gap;
    if (gap <= 0) continue;
    lacking += gap;
    gaps.push([date, gap]);
  }
  if (surplus > 0)
    for (const [date, gap] of gaps)
      missing.push([date, Math.round((gap * surplus) / lacking)]);
  return missing.filter(([, tokens]) => tokens);
}
