// Usage of Grok Build, which was called Cursor until December 2026. It is kept online, so this
// asks cursor.com for it, with the login the app saved on this computer. The login is sent
// nowhere else and never changed. Logins the app encrypted are left alone.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { querySqlite } from "./sqlite.mjs";

const DAY = 86_400_000;
// Accounts on the subscription shared with Grok are in a newer list, which starts here.
const LIST_START = Date.UTC(2026, 9, 1);

// The account a login belongs to, or nothing when it is encrypted or not a login.
function readLogin(token) {
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return;
  try {
    const { sub, exp } = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString(),
    );
    const account = sub.split("|").pop();
    if (/^[\w-]+$/.test(account))
      return { account, token, expires: exp * 1000 };
  } catch {}
}

// One login per account. `problem` is why there is none although the app is signed in.
export async function savedLogins(settings, roots, grokHomes) {
  const tokens = [];
  let failure;
  for (const dir of settings) {
    const file = join(dir, "Cursor", "User", "globalStorage", "state.vscdb");
    if (!existsSync(file)) continue;
    try {
      const [row] = await querySqlite(
        file,
        "SELECT hex(value) AS value FROM ItemTable WHERE key = 'cursorAuth/accessToken'",
      );
      // Some versions save it with two bytes per letter.
      const text = Buffer.from(row?.value ?? "", "hex").toString();
      tokens.push(text.replaceAll("\0", ""));
    } catch (error) {
      failure = error;
    }
  }
  const json = (path) =>
    readFile(path, "utf8")
      .then(JSON.parse)
      .catch(() => null);
  for (const path of [
    ...settings.flatMap((dir) => [join(dir, "cursor"), join(dir, "Cursor")]),
    ...roots.map((root) => join(root, ".cursor")),
  ])
    tokens.push((await json(join(path, "auth.json")))?.accessToken);
  for (const path of grokHomes)
    tokens.push(
      (await json(join(path, "auth.json")))?.["cursor::session"]?.key,
    );

  const saved = tokens.filter((token) => token && typeof token === "string");
  const readable = saved.map(readLogin).filter(Boolean);
  const accounts = new Map();
  for (const login of readable.sort((a, b) => a.expires - b.expires))
    if (!(login.expires < Date.now() + 60_000))
      accounts.set(login.account, login);
  const problem = accounts.size
    ? undefined
    : saved.length > readable.length
      ? "encrypted"
      : saved.length
        ? "expired"
        : failure && "unreadable";
  return { logins: [...accounts.values()], problem, failure };
}

async function ask(login, path, params) {
  const url = `https://cursor.com/api/dashboard/${path}?${new URLSearchParams(params)}`;
  for (let attempt = 0; ; attempt++) {
    let response, text;
    try {
      response = await fetch(url, {
        headers: {
          cookie: `WorkosCursorSessionToken=${login.account}%3A%3A${login.token}`,
          "user-agent": "tokenflex (+https://tokenflex.codes)",
          "x-cursor-dashboard-surface": "v2",
        },
        redirect: "error", // never forward the login to another host
        signal: AbortSignal.timeout(120_000),
      });
      text = await response.text();
      if (response.ok) return text;
    } catch {}
    if (response?.status === 401)
      throw Object.assign(Error("not signed in"), { rejected: true });
    const again = !response || response.status === 429 || response.status > 499;
    if (!again || attempt === 2) throw Error("no usage received");
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
  }
}

// The values in one line of a CSV file.
const cells = (line) =>
  [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(
    ([, quoted, plain]) => quoted ?? plain,
  );

// The file people can download from their dashboard.
async function exported(login, from, to) {
  const text = await ask(login, "export-usage-events-csv", {
    startDate: from,
    endDate: to - 1,
    strategy: "tokens",
  });
  const [fields, ...lines] = text.trim().split(/\r?\n/).map(cells);
  const [date, kind, model, total] = [
    "Date",
    "Kind",
    "Model",
    "Total Tokens",
  ].map((name) => fields.indexOf(name));
  if (date < 0 || model < 0 || total < 0) throw Error("unknown file");
  return lines
    .filter((line) => !/errored/i.test(line[kind]))
    .map((line) => ({
      time: Date.parse(line[date]),
      model: line[model],
      tokens: Number(line[total]?.replaceAll(",", "")) || 0,
    }));
}

// The newer list, in pages.
async function listed(login, from, to) {
  const found = new Map();
  for (let cursor; ;) {
    const page = JSON.parse(
      await ask(login, "v2/query-billing-items", {
        scope: "user",
        product: "cursor",
        pageSize: 500,
        startTime: new Date(from).toISOString(),
        endTime: new Date(to - 1).toISOString(),
        ...(cursor && { cursor }),
      }),
    );
    if (!Array.isArray(page?.data)) throw Error("unknown list");
    for (const item of page.data) {
      if (item.product !== "cursor" || item.chargeCategory !== "usage")
        continue;
      const tokens = [
        "prompt-text-tokens",
        "cached-prompt-text-tokens",
        "cache-write-text-tokens",
        "completion-text-tokens",
      ].reduce((sum, kind) => sum + (Number(item.usage?.[kind]) || 0), 0);
      found.set(item.billingItemId, {
        time: Date.parse(item.eventTime),
        model: item.displayExtras?.model,
        tokens,
      });
    }
    const next = page.pagination?.nextCursor;
    if (!next) return [...found.values()];
    if (next === cursor) throw Error("unknown list");
    cursor = next;
  }
}

// Every request of an account between two times. A long history takes minutes in one piece,
// so it is loaded in several. `failure` is set when some of them are missing.
export async function accountUsage(login, start, end) {
  const events = [];
  let failure;
  async function load(read, from, days) {
    const parts = [];
    for (; from < end; from += days * DAY)
      parts.push([from, Math.min(from + days * DAY, end)]);
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let part; !failure?.rejected && (part = parts.shift());)
          try {
            for (const event of await read(login, ...part))
              if (event.time >= part[0] && event.time < part[1])
                events.push(event);
          } catch (error) {
            failure = error;
          }
      }),
    );
  }
  await load(exported, start, 30);
  // An account that moved to the shared subscription has nothing in the file after that.
  const last = events.reduce((n, e) => (e.tokens ? Math.max(n, e.time) : n), 0);
  const known = failure;
  await load(listed, Math.max(start, LIST_START, last + 1000), 7);
  // Accounts that did not move may not have the list.
  if (last > end - 3 * DAY) failure = known;
  return { events, failure };
}
