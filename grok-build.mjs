// Usage of Grok Build, which was called Cursor until December 2026, and of the Grok Bot app,
// which uses the same account. It is kept online, so this
// asks cursor.com for it, with the login the app saved on this computer. The login is sent
// nowhere else and never changed. Logins the app encrypted are left alone.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { querySqlite } from "./sqlite.mjs";

const DAY = 86_400_000;
// Accounts on the subscription shared with Grok are in a newer list, which starts here.
const LIST_START = Date.UTC(2026, 9, 1);
// Grok Bot came out that month.
const BOT_START = Date.UTC(2026, 7, 1);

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
    const left = login.until - performance.now();
    if (left < 1) throw Error("out of time");
    let response, text;
    try {
      response = await fetch(url, {
        headers: {
          cookie: `WorkosCursorSessionToken=${login.account}%3A%3A${login.token}`,
          "user-agent": "tokenflex (+https://tokenflex.codes)",
          "x-cursor-dashboard-surface": "v2",
        },
        redirect: "error", // never forward the login to another host
        signal: AbortSignal.timeout(Math.min(90_000, Math.ceil(left))),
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
async function exported(login, from, to, add) {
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
  for (const line of lines)
    if (!/errored/i.test(line[kind]))
      add({
        time: Date.parse(line[date]),
        model: line[model],
        tokens: Number(line[total]?.replaceAll(",", "")) || 0,
      });
}

const METERS = new Set([
  "prompt-text-tokens",
  "cached-prompt-text-tokens",
  "cache-write-text-tokens",
  "completion-text-tokens",
]);
// The newer list, in pages, for one product.
const listed = (product) => async (login, from, to, add) => {
  const seen = new Set();
  for (let cursor; ;) {
    const page = JSON.parse(
      await ask(login, "v2/query-billing-items", {
        scope: "user",
        product,
        pageSize: 500,
        startTime: new Date(from).toISOString(),
        endTime: new Date(to - 1).toISOString(),
        ...(cursor && { cursor }),
      }),
    );
    if (page?.availability === "missing_team_id")
      throw Object.assign(Error("no list"), { noList: true });
    if (!Array.isArray(page?.data)) throw Error("unknown list");
    for (const item of page.data) {
      if (item.product !== product) continue;
      if ((item.chargeCategory ?? "usage") !== "usage") continue;
      if (item.billingItemId && seen.has(item.billingItemId)) continue;
      seen.add(item.billingItemId);
      let tokens = 0;
      // Some are spelled "Prompt text tokens".
      for (const [name, count] of Object.entries(item.usage ?? {}))
        if (METERS.has(name.toLowerCase().replaceAll(" ", "-")))
          tokens += Number(count) || 0;
      add({
        time: Date.parse(item.eventTime),
        model: item.displayExtras?.model ?? product,
        tokens: tokens || Number(item.totalTokens) || 0,
      });
    }
    const { hasMore, nextCursor } = page.pagination ?? {};
    if (hasMore === false || (!hasMore && !nextCursor)) return;
    if (!nextCursor || nextCursor === cursor) throw Error("unknown list");
    cursor = nextCursor;
  }
};

const sum = (events) => events.reduce((n, e) => n + e.tokens, 0);
const latest = (events) => events.reduce((n, e) => Math.max(n, e.time), 0);

// Every request of an account between two times. A long history takes minutes in one piece,
// so it is loaded in several, the newest first in case time runs out. `failure` is set when
// some are missing, and `uncounted` when Grok Bot requests came without their tokens.
export async function accountUsage(login, start, end, limit = 300_000) {
  login = { ...login, until: performance.now() + limit };
  let rejected;
  async function load(read, from, days) {
    const parts = [];
    for (; from < end; from += days * DAY)
      parts.push({ from, to: Math.min(from + days * DAY, end), events: [] });
    const waiting = [...parts];
    let answered, noList, failure;
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (waiting.length && !rejected && (answered || !noList)) {
          const part = waiting.pop();
          try {
            await read(login, part.from, part.to, (event) => {
              if (event.time >= part.from && event.time < part.to)
                part.events.push(event);
            });
            answered = true;
          } catch (error) {
            part.failed = true;
            if (error.noList) noList = error;
            else failure = error;
            if (error.rejected) rejected = error;
          }
        }
      }),
    );
    // Accounts on an older plan have no list. The file has all of their usage.
    if (answered || failure) failure ??= noList;
    if (rejected) failure = rejected;
    return { parts, failure, events: parts.flatMap((part) => part.events) };
  }

  const [file, bot] = await Promise.all([
    load(exported, start, 30),
    load(listed("grok-bot"), Math.max(start, BOT_START), 7),
  ]);
  const isBot = (event) => /^(grok-bot|sand)-/.test(event.model);
  const build = file.events.filter((event) => !isBot(event));
  // An account that moved to the shared subscription has nothing in the file after that.
  const last = latest(build.filter((event) => event.tokens));
  const newer = await load(
    listed("cursor"),
    Math.max(start, LIST_START, last + 1000),
    7,
  );

  // The file lost the tokens of Grok Bot in October, so the list replaces it from its first
  // item. Where the list could not be read completely, the one with more tokens is used.
  const first =
    bot.events.reduce((n, e) => Math.min(n, e.time), Infinity) - 1000;
  const bots = file.events.filter((e) => isBot(e) && e.time < first);
  for (const part of bot.parts) {
    const same = file.events.filter(
      (e) =>
        isBot(e) && e.time >= Math.max(first, part.from) && e.time < part.to,
    );
    const useFile = part.failed && sum(same) > sum(part.events);
    bots.push(...(useFile ? same : part.events));
  }
  const counted = latest(bots.filter((event) => event.tokens));
  return {
    events: [...build, ...newer.events, ...bots],
    failure:
      file.failure ??
      bot.failure ??
      // Accounts that did not move may not have the list.
      (last > end - 3 * DAY ? undefined : newer.failure),
    uncounted: latest(bots) > counted + DAY,
  };
}
