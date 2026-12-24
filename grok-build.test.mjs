// Grok Build (formerly Cursor) usage, with made-up logins and a stand-in for cursor.com.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { importFiles } from "./imports.js";
import { accountUsage } from "./grok-build.mjs";
import { scanHistory } from "./server.mjs";

const home = await mkdtemp(join(tmpdir(), "grok-build-"));
process.env.HOME = process.env.USERPROFILE = home;
for (const name of ["XDG_CONFIG_HOME", "GROK_HOME", "WSL_DISTRO_NAME"])
  delete process.env[name];
after(() => rm(home, { recursive: true }));

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 20, 12);
const jwt = (sub, expires = now + 30 * DAY) =>
  ["{}", JSON.stringify({ sub, exp: expires / 1000 }), "sign"]
    .map((part) => Buffer.from(part).toString("base64url"))
    .join(".");
async function app(value) {
  const file = join(home, ".config/Cursor/User/globalStorage/state.vscdb");
  await mkdir(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE ItemTable (key TEXT UNIQUE, value BLOB)");
  if (value)
    db.prepare("INSERT INTO ItemTable VALUES (?, ?)").run(
      "cursorAuth/accessToken",
      value,
    );
  db.close();
}
async function json(path, value) {
  await mkdir(dirname(join(home, path)), { recursive: true });
  await writeFile(join(home, path), JSON.stringify(value));
}

const header =
  "Date,Cloud Agent ID,Automation ID,Kind,Model,Max Mode,Input (w/ Cache Write),Input (w/o Cache Write),Cache Read,Output Tokens,Total Tokens,Cost";
const line = (date, model, tokens, kind = "Included") =>
  `"${date}","","","${kind}","${model}","No","0","1","2","3","${tokens}","0.1"`;
const item = (id, eventTime, tokens, more) => ({
  billingItemId: id,
  eventTime,
  product: "cursor",
  chargeCategory: "usage",
  displayExtras: { model: "grok-x" },
  usage: {
    "prompt-text-tokens": tokens,
    "cached-prompt-text-tokens": "20",
    "cache-write-text-tokens": 3,
    "completion-text-tokens": 4,
  },
  ...more,
});

// Answers like cursor.com: only what is inside the requested time.
let site;
beforeEach(async (t) => {
  await rm(home, { recursive: true });
  await mkdir(home);
  site = { requests: [], lines: [], items: [], answer: () => {} };
  t.mock.timers.enable({ apis: ["Date"], now });
  t.mock.method(globalThis, "fetch", async (address, init) => {
    const url = new URL(address);
    site.requests.push({ url, init });
    const special = site.answer(url, init);
    if (special) return special;
    const within = (time, from, to) => time >= from && time <= to;
    const { searchParams: q } = url;
    if (url.pathname === "/api/dashboard/export-usage-events-csv")
      return new Response(
        [
          header,
          ...site.lines.filter((text) =>
            within(
              Date.parse(text.split('"')[1]),
              +q.get("startDate"),
              +q.get("endDate"),
            ),
          ),
        ].join("\n"),
      );
    assert.equal(url.pathname, "/api/dashboard/v2/query-billing-items");
    const data = site.items.filter(
      (i) =>
        (i.product !== "grok-bot") === (q.get("product") === "cursor") &&
        within(
          Date.parse(i.eventTime),
          Date.parse(q.get("startTime")),
          Date.parse(q.get("endTime")),
        ),
    );
    const page = Number(q.get("cursor") ?? 0); // one item per page
    return Response.json({
      data: data.slice(page, page + 1),
      pagination: { nextCursor: data[page + 1] ? String(page + 1) : null },
    });
  });
});
const scan = async (notes) =>
  (await scanHistory("grokbuild-local", 2026, notes)).map((r) => [
    r.date,
    r.model,
    r.tokens,
    r.requests,
  ]);

test("loads the year with the app's login and sends it to cursor.com only", async () => {
  await app(jwt("auth0|user_1"));
  site.lines = [
    line("2025-12-31T23:59:59.999Z", "old", 9),
    line("2026-01-01T00:00:00.000Z", "auto", "1,000"),
    line("2026-01-30T23:59:59.999Z", "auto", 5), // the ends of two parts
    line("2026-01-31T00:00:00.000Z", "auto", 6),
    line("2026-12-20T08:00:00.000Z", "auto", 7),
    line("2026-12-20T08:00:00.000Z", "auto", 7), // two equal requests
    line("2026-12-20T09:00:00.000Z", "auto", 8, "Errored, No Charge"),
  ];
  const notes = [];
  const rows = await scanHistory("grokbuild-local", 2026, notes);
  assert.deepEqual(notes, []);
  assert.deepEqual(
    rows.map((r) => [r.date, r.tokens, r.requests]),
    [
      ["2026-01-01", 1000, 1],
      ["2026-01-30", 5, 1],
      ["2026-01-31", 6, 1],
      ["2026-12-20", 14, 2],
    ],
  );
  for (const { url, init } of site.requests) {
    assert.equal(url.origin, "https://cursor.com");
    assert.equal(init.redirect, "error");
    assert.equal(
      init.headers.cookie,
      `WorkosCursorSessionToken=user_1%3A%3A${jwt("auth0|user_1")}`,
    );
  }
  // Importing the downloaded file gives the same days, so it replaces them exactly.
  const file = {
    name: "usage.csv",
    text: async () => [header, ...site.lines].join("\n"),
  };
  assert.deepEqual(
    await importFiles([file], "grokbuild-local", 2026),
    rows.map(({ date, tokens, requests, model }) => ({
      date,
      tokens,
      requests,
      model,
    })),
  );
});

test("continues in the newer list after an account moved to the shared subscription", async () => {
  await app(jwt("grok|user_1"));
  site.lines = [line("2026-10-10T10:00:00.000Z", "auto", 100)];
  site.items = [
    item("a", "2026-10-10T10:00:00.000Z", 73), // in the file as well
    item("b", "2026-11-30T10:00:00.000Z", 10),
    item("c", "2026-11-30T11:00:00.000Z", 20),
    item("d", "2026-11-30T12:00:00.000Z", 5, { product: "other" }),
    item("e", "2026-11-30T12:00:00.000Z", 5, { chargeCategory: "plan" }),
  ];
  assert.deepEqual(await scan(), [
    ["2026-10-10", "auto", 100, 1],
    ["2026-11-30", "grok-x", 84, 2],
  ]);
});

test("counts Grok Bot once, from the list where it has it", async () => {
  await app(jwt("auth0|user_1"));
  const bot = (id, time, more) =>
    item(id, time, 10, {
      product: "grok-bot",
      displayExtras: { model: "grok-bot-default" },
      ...more,
    });
  site.lines = [
    line("2026-09-01T10:00:00.000Z", "sand-default", 50),
    line("2026-10-05T10:00:00.000Z", "grok-bot-default", 30), // in the list as well
    line("2026-10-20T10:00:00.000Z", "grok-bot-default", 0),
    line("2026-10-20T10:00:00.000Z", "auto", 7),
  ];
  site.items = [
    bot("a", "2026-10-05T10:00:00.000Z"),
    bot("b", "2026-12-05T10:00:00.000Z", {
      usage: { "Prompt text tokens": "5" },
    }),
    item("c", "2026-11-05T10:00:00.000Z", 1), // Grok Build after the file ends
  ];
  const expected = [
    ["2026-09-01", "sand-default", 50, 1],
    ["2026-10-05", "grok-bot-default", 37, 1],
    ["2026-10-20", "auto", 7, 1],
    ["2026-11-05", "grok-x", 28, 1],
    ["2026-12-05", "grok-bot-default", 5, 1],
  ];
  assert.deepEqual(await scan(), expected);

  // Without the list, the file is used.
  site.answer = (url) =>
    url.pathname.includes("/v2/") &&
    Response.json({ availability: "missing_team_id" });
  const notes = [];
  assert.deepEqual(
    (await scan(notes)).map((r) => r[2]),
    [50, 30, 7, 0],
  );
  assert.match(notes.join(), /no token counts/);

  // A part that fails keeps what the file has.
  site.answer = (url) =>
    url.searchParams.get("product") === "grok-bot" &&
    url.searchParams.get("startTime") < "2026-10-06" &&
    url.searchParams.get("endTime") > "2026-10-05T10" &&
    new Response("", { status: 400 });
  site.items.push(bot("z", "2026-09-20T10:00:00.000Z"));
  notes.length = 0;
  const rows = await scan(notes);
  assert.deepEqual(rows.find((r) => r[0] === "2026-10-05").slice(2), [30, 1]);
  assert.match(notes.join(), /may be missing/);
});

test("keeps the pages it read and notices an incomplete list", async () => {
  await app(jwt("grok|user_1"));
  const day = "2026-12-05T10:00:00.000Z";
  site.items = [
    item("a", day, 10, { displayExtras: undefined, chargeCategory: undefined }),
    item(undefined, day, 0, { usage: { other: 1 }, totalTokens: 900 }),
    item(undefined, day, 0, { usage: { other: 1 }, totalTokens: 900 }),
  ];
  const notes = [];
  assert.deepEqual(await scan(notes), [
    ["2026-12-05", "cursor", 37, 1],
    ["2026-12-05", "grok-x", 1800, 2],
  ]);
  assert.deepEqual(notes, []);
  for (const { url } of site.requests.filter((r) =>
    r.url.pathname.includes("v2"),
  )) {
    const q = url.searchParams;
    assert.ok(q.get("pageSize") <= 500);
    assert.ok(
      Date.parse(q.get("endTime")) - Date.parse(q.get("startTime")) <= 31 * DAY,
    );
  }
  site.answer = (url) =>
    url.searchParams.get("cursor") === "1" && new Response("", { status: 400 });
  assert.deepEqual(await scan(notes), [["2026-12-05", "cursor", 37, 1]]);
  assert.match(notes.join(), /may be missing/);
  site.answer = (url) =>
    url.searchParams.get("product") === "cursor" &&
    Response.json({
      data: site.items.slice(0, 1),
      pagination: { hasMore: true },
    });
  notes.length = 0;
  await scan(notes);
  assert.match(notes.join(), /may be missing/);
});

test("stops at the time limit and asks an old plan for the list only briefly", async () => {
  const login = { account: "user_1", token: "a.b.c" };
  const range = [Date.UTC(2026, 0, 1), now];
  site.answer = (url) =>
    url.pathname.includes("/v2/") &&
    Response.json({ availability: "missing_team_id" });
  await accountUsage(login, ...range);
  const lists = site.requests.filter((r) => r.url.pathname.includes("/v2/"));
  assert.ok(lists.length <= 8, String(lists.length));
  const { failure } = await accountUsage(login, ...range, 0);
  assert.match(failure.message, /out of time/);
});

test("finds the logins of the command-line tools and counts each account once", async () => {
  await app(Buffer.from(jwt("auth0|user_1"), "utf16le"));
  await json(".config/cursor/auth.json", { accessToken: jwt("auth0|user_1") });
  await json(".grok/auth.json", {
    "https://auth.x.ai::1": { key: jwt("other") },
    "cursor::session": { key: jwt("grok|user_2") },
  });
  site.lines = [line("2026-05-01T10:00:00.000Z", "auto", 10)];
  assert.deepEqual(await scan(), [["2026-05-01", "auto", 20, 2]]);
  assert.deepEqual(
    [...new Set(site.requests.map((r) => r.init.headers.cookie.split("%")[0]))],
    ["WorkosCursorSessionToken=user_1", "WorkosCursorSessionToken=user_2"],
  );
});

test("never sends a login it cannot use, and says what to do", async () => {
  await assert.rejects(scan(), { status: 404 });
  await app();
  await assert.rejects(scan(), { status: 404 });
  await rm(join(home, ".config"), { recursive: true });
  await app("cursor-safe-storage:v1:djEwAAAA");
  await assert.rejects(scan(), /encrypts its login.*dashboard\/usage/);
  await rm(join(home, ".config"), { recursive: true });
  await app(jwt("auth0|user_1", now - DAY));
  await assert.rejects(scan(), /old login/);
  assert.equal(site.requests.length, 0);
});

test("reports a refused login and usage that could not be loaded", async () => {
  await app(jwt("auth0|user_1"));
  site.answer = () => Response.json({}, { status: 401 });
  await assert.rejects(scan(), /did not accept/);
  assert.ok(site.requests.length <= 8);

  site.answer = () => new Response("<html>Signing in</html>");
  await assert.rejects(scan(), /could not be loaded/);

  site.lines = [
    line("2026-02-10T10:00:00.000Z", "auto", 1),
    line("2026-12-20T10:00:00.000Z", "auto", 2),
  ];
  site.answer = (url) =>
    url.searchParams.get("startDate") === String(Date.UTC(2026, 0, 31)) &&
    new Response("", { status: 400 });
  const notes = [];
  assert.deepEqual(await scan(notes), [["2026-12-20", "auto", 2, 1]]);
  assert.match(notes.join(), /may be missing/);

  // An account without the newer list is complete when the file is up to date.
  site.answer = (url) =>
    url.pathname.includes("/v2/") &&
    Response.json({ availability: "missing_team_id" });
  notes.length = 0;
  assert.equal((await scan(notes)).length, 2);
  assert.deepEqual(notes, []);
});

test("tries again when the site is busy", async () => {
  await app(jwt("auth0|user_1"));
  site.lines = [line("2026-05-01T10:00:00.000Z", "auto", 10)];
  let busy = 1;
  site.answer = () => busy-- > 0 && new Response("", { status: 500 });
  assert.deepEqual(await scan(), [["2026-05-01", "auto", 10, 1]]);
});
