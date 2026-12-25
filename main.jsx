import React, { useState, useEffect, useRef, useMemo } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Glyph, isAnimated, Title } from "./terminal";
import { Brand, Card, sizes } from "./card";
import { colors, Editor, fields, useMedia } from "./editor";
import { phone, SendToLaptop } from "./share";
import { sampleUsage } from "./sample";
import { scenes, tints } from "./scenes";
import {
  Activity,
  Highlights,
  Monthly,
  Models,
  Providers,
  Metrics,
  Logo,
} from "./charts";
import {
  compact,
  wrappedYear as year,
  sources,
  analyze,
  providerOf,
  accountNumber,
  accountsOf,
  newAccountKey,
  localTools,
  keepOlder,
  readSaved,
  sameUsage,
} from "./stats";
import { importFiles, importFolder } from "./imports";
import { decodeHandoff, handoffPrefix } from "./handoff";
import { sponsor, sponsorLink } from "./sponsors";
import { countVisit } from "./count";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "./style.css";
import "./terminal.css";
import "./card.css";
import "./editor.css";

const fileOnly = import.meta.env.MODE === "hosted";
countVisit();

function Sponsor() {
  return (
    <aside className="sponsor" aria-label="Sponsor">
      <small>Sponsored</small>
      <a href={sponsor.href} target="_blank" rel="sponsored noopener">
        <img src={sponsor.image} alt={sponsor.name} />
      </a>
    </aside>
  );
}
function Modal({ children, close, ...props }) {
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      {...props}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="inner">
        <button className="close" aria-label="Close" onClick={close}>
          <Glyph>{"×"}</Glyph>
        </button>
        {children}
      </div>
    </dialog>
  );
}
const windows = /Windows/.test(navigator.userAgent);
const mac = /Mac/.test(navigator.userAgent);
const autoSources = localTools.map((name) => name + "-local");
// The tools' own folders, for people without Node.
const folders = {
  "claude-local": "~/.claude",
  "codex-local": "~/.codex",
  "gemini-local": "~/.gemini",
  "mistral-local": "~/.vibe",
  "grok-local": "~/.grok",
};
// Reads every tool unless some are chosen.
function connectCommand(chosen) {
  const args = [
    ...(location.origin === "https://tokenflex.codes" ? [] : [location.origin]),
    ...chosen.map((id) => id.replace("-local", "")),
  ];
  return (
    (windows ? "irm " : "curl -fsSL ") +
    location.origin +
    "/connect.mjs | node --input-type=module" +
    (args.length ? " - " + args.join(" ") : "")
  );
}
// A row of dots that ripples while something is being read. With a count, the
// finished part stays lit.
function Working({ children, done = 0, total }) {
  const count = 24;
  return (
    <div className="working">
      <div className="workingDots" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <i
            key={i}
            className={total && i < (done / total) * count ? "lit" : undefined}
            style={{ animationDelay: i * 70 - count * 70 + "ms" }}
          />
        ))}
      </div>
      <p role="status">{children}</p>
    </div>
  );
}
// Hosted: a button that copies one terminal command and waits for its results, or a
// folder. A web page cannot read the tools' files itself. Local: one button.
function QuickConnect({ id, busy, progress, onFolder, onScan }) {
  const [copied, setCopied] = useState(false);
  // "waiting" for the command to be run, then "done" once its results are saved
  const [stage, setStage] = useState("");
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (stage !== "waiting") return;
    // The command opens the results in a new tab, which leaves a mark for this one.
    const finish = (e) => e.key === "connected" && setStage("done");
    addEventListener("storage", finish);
    return () => removeEventListener("storage", finish);
  }, [stage]);
  const [chosen, choose] = useState([]);
  const folder = useRef(),
    code = useRef();
  const picker = (
    <details className="toolPicker">
      <summary>
        {chosen.length
          ? "Only " + chosen.map((k) => sources[k][0]).join(", ")
          : "Only some tools"}
      </summary>
      <div className="autoSources" role="group" aria-label="Tools to connect">
        {autoSources.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={chosen.includes(k)}
              disabled={busy}
              onChange={() =>
                choose(
                  autoSources.filter((x) =>
                    x === k ? !chosen.includes(k) : chosen.includes(x),
                  ),
                )
              }
            />
            {sources[k][0]}
          </label>
        ))}
      </div>
    </details>
  );
  async function copy() {
    try {
      await navigator.clipboard.writeText(connectCommand(chosen));
      setBlocked(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setBlocked(true);
      getSelection().selectAllChildren(code.current);
    }
  }
  function connect() {
    // The command is on the page before it is selected, should copying be blocked.
    flushSync(() => setStage("waiting"));
    copy();
  }
  const shell = windows ? "PowerShell" : "Terminal";
  const command = (
    <code ref={code} aria-label="Connect command">
      {connectCommand(chosen)}
    </code>
  );
  const connectLabel = chosen.length
    ? "Connect selected"
    : "Connect everything";
  const copyButton = (
    <button type="button" onClick={copy} aria-live="polite">
      {copied ? "Copied ✓" : "Copy command"}
    </button>
  );
  if (!fileOnly)
    return (
      <div className="quick">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => onScan(chosen.length ? chosen : autoSources)}
        >
          {connectLabel}
        </button>
        {busy && (
          <Working {...progress}>
            {progress
              ? `Reading ${progress.name} · ${progress.done + 1} of ${progress.total}`
              : "Reading usage…"}
          </Working>
        )}
        <small>Or paste this in {shell}. It reads the same history:</small>
        {command}
        <div className="quickActions">{copyButton}</div>
        {picker}
      </div>
    );
  const steps = (
    <>
      <div className="quickActions">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={connect}
        >
          {connectLabel}
        </button>
        {(!id || folders[id]) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => folder.current.click()}
          >
            Choose folder
          </button>
        )}
      </div>
      {busy && <Working>Reading your folder…</Working>}
      {stage === "waiting" && (
        <div className="waiting">
          <Working>
            {blocked
              ? "Copy the command below, paste"
              : "Command copied. Paste"}{" "}
            it in {shell} and press Enter. Waiting for your results…
          </Working>
          {command}
          <div className="quickActions">
            {copyButton}
            <button type="button" onClick={() => setStage("")}>
              Stop waiting
            </button>
          </div>
        </div>
      )}
      {stage === "done" && (
        <p role="status">Connected. Your usage is on this page now.</p>
      )}
      <small>
        Copies one command to paste in {shell}. It needs Node.js.
        {(!id || folders[id]) && (
          <>
            {" "}
            No Node? Choose{" "}
            {id ? folders[id] : "~/.claude, ~/.codex or another tool's folder"}
            {mac
              ? " (press ⌘⇧. to show hidden folders)."
              : windows
                ? " in your user folder."
                : " (press Ctrl+H to show hidden folders)."}
            {!id && " Repeat for each one and they add up."}
          </>
        )}
      </small>
      {picker}
      <input
        hidden
        type="file"
        ref={folder}
        webkitdirectory=""
        aria-label="Usage folder"
        onChange={(e) => {
          if (e.target.files.length) onFolder([...e.target.files]);
          e.target.value = "";
        }}
      />
    </>
  );
  return (
    <div className="quick">
      {phone ? (
        <>
          <SendToLaptop year={year} command={connectCommand(chosen)} />
          <details className="agentPrompt">
            <summary>Show the command</summary>
            {command}
            {copyButton}
          </details>
        </>
      ) : (
        steps
      )}
    </div>
  );
}
function Connect({ year, data, save, remove, close, quick }) {
  const [id, select] = useState(""),
    [error, fail] = useState(""),
    [busy, setBusy] = useState(false),
    [target, setTarget] = useState(""),
    [added, setAdded] = useState("");
  const accounts = accountsOf(data, id);
  // Where file and key results go; "new" adds an account alongside the others.
  const destination = accounts.includes(target)
    ? target
    : target === "new"
      ? newAccountKey(data, id)
      : (accounts[0] ?? id);
  const file = useRef(),
    key = useRef(),
    controller = useRef();
  useEffect(() => () => controller.current?.abort(), []);
  async function sync(files, folder) {
    setBusy(true);
    fail("");
    try {
      let rows;
      if (folder) {
        rows = (await importFolder(files, year))[id];
        if (!rows)
          throw Error("No " + sources[id][0] + " usage found in that folder.");
      } else if (fileOnly || files) rows = await importFiles(files, id, year);
      else {
        controller.current = new AbortController();
        const res = await fetch("/api/usage", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ year, provider: id, key: key.current?.value }),
          signal: controller.current.signal,
        });
        const result = await res.json();
        if (!res.ok) throw Error(result.error);
        rows = result.rows;
      }
      if (!rows?.length)
        throw Error(
          "No usage found for " +
            year +
            ". Import a file containing 2026 usage.",
        );
      // A local scan already covers every account folder, so it keeps its own slot.
      const slot = !fileOnly && !files && local ? id : destination;
      if (accounts.some((k) => k !== slot && sameUsage(data[k], rows)))
        throw Error(
          "This usage matches an account you already added, so it was not counted twice.",
        );
      if (!controller.current?.signal.aborted) {
        save(slot, rows);
        setAdded(sources[id][0]);
        select("");
        setTarget("");
      }
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  }
  const local = id.endsWith("-local");
  const [search, setSearch] = useState("");
  // Many people still know Grok Build by its old name.
  const matches = Object.keys(sources).filter((k) =>
    (
      sources[k][0] +
      (/^grok(build|team)/.test(k) ? " Cursor Grok Bot Grokbot" : "")
    )
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const remote = (k) => ["openai", "anthropic", "grokteam", "xai"].includes(k);
  return (
    <Modal close={close}>
      <div className="connect">
        <h3>
          {id
            ? sources[id][0]
            : fileOnly
              ? "Import usage"
              : "Connect providers"}{" "}
          · {year}
        </h3>
        {!id ? (
          <>
            {added && (
              <div className="added">
                <p role="status">
                  Added {added}. Choose another source to combine totals.
                </p>
                <button className="primary" onClick={close}>
                  View my Wrapped
                </button>
              </div>
            )}
            <p>
              Connect several tools at once, or add sources one by one below.
              Everything is combined.
            </p>
            <QuickConnect {...quick} />
            {quick.error && <p role="alert">{quick.error}</p>}
            <input
              type="search"
              placeholder={"Search " + Object.keys(sources).length + " sources"}
              aria-label="Search providers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="sourceList">
              {!matches.length && (
                <button onClick={() => select("other")}>Import as Other</button>
              )}
              {matches.map((k) => (
                <div className="source" key={k}>
                  <button onClick={() => select(k)}>
                    <Logo id={k} />
                    {sources[k][0]}
                    <small>
                      {accountsOf(data, k).length
                        ? accountsOf(data, k).length > 1
                          ? accountsOf(data, k).length + " accounts"
                          : "Connected"
                        : fileOnly
                          ? k.endsWith("-local")
                            ? "Auto or file"
                            : "File"
                          : k.endsWith("-local")
                            ? "Local or file"
                            : !remote(k)
                              ? "File"
                              : "API or file"}
                    </small>
                    <Glyph>{"+"}</Glyph>
                  </button>
                  {accountsOf(data, k).length > 0 && (
                    <button
                      aria-label={"Remove " + sources[k][0]}
                      onClick={() => remove(accountsOf(data, k))}
                    >
                      <Glyph>{"−"}</Glyph>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <button
              disabled={busy}
              onClick={() => {
                select("");
                setTarget("");
                fail("");
              }}
            >
              <Glyph>{"←"}</Glyph>
              All providers
            </button>
            {accounts.length > 0 && (
              <div className="accounts">
                <ul>
                  {accounts.map((k) => (
                    <li key={k}>
                      <span>
                        Account {accountNumber(k)} ·{" "}
                        {compact(data[k].reduce((n, r) => n + r.tokens, 0))}{" "}
                        tokens
                      </span>
                      <button
                        disabled={busy}
                        aria-label={"Remove account " + accountNumber(k)}
                        onClick={() => remove([k])}
                      >
                        <Glyph>{"−"}</Glyph>
                      </button>
                    </li>
                  ))}
                </ul>
                <label>
                  Save {fileOnly || !local ? "next sync" : "imported files"} as{" "}
                  <select
                    disabled={busy}
                    value={target === "new" ? "new" : destination}
                    onChange={(e) => setTarget(e.target.value)}
                  >
                    {accounts.map((k) => (
                      <option key={k} value={k}>
                        Replace account {accountNumber(k)}
                      </option>
                    ))}
                    <option value="new">Add another account</option>
                  </select>
                </label>
              </div>
            )}
            {fileOnly && local && (
              <QuickConnect
                id={id}
                busy={busy}
                onFolder={(files) => sync(files, true)}
              />
            )}
            {!fileOnly && (local || remote(id)) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sync();
                }}
              >
                <p>
                  {local
                    ? "Read usage from " +
                      ({
                        "gemini-local": "~/.gemini/tmp",
                        "claude-local": "~/.claude/projects",
                        "codex-local": "~/.codex sessions",
                        "opencode-local": "the local OpenCode database",
                        "grokbuild-local":
                          "your Grok Build (Cursor) and Grok Bot account, with the login saved",
                      }[id] ?? sources[id][0] + "'s own files") +
                      " on this computer" +
                      (id === "codex-local" || id === "claude-local"
                        ? ", including other account folders such as ~/." +
                          id.split("-")[0] +
                          "-work"
                        : "") +
                      ". Only model names and usage totals grouped by date and six-hour interval reach the dashboard."
                    : "Use a " +
                      (id === "xai"
                        ? "team management key"
                        : "team or organization admin API key") +
                      ". This includes organization usage and excludes personal chat subscriptions. The local server uses your key once and does not save it."}
                </p>
                {!local && (
                  <input
                    type="password"
                    required
                    ref={key}
                    autoComplete="off"
                    placeholder={
                      id === "xai" ? "Management key" : "Admin API key"
                    }
                  />
                )}
                <button className="primary" disabled={busy}>
                  {local ? "Read local history" : "Connect with key"}
                </button>
              </form>
            )}
            <p>
              {id === "grokbuild-local" ? (
                <>
                  Or export the usage CSV from your{" "}
                  <a
                    href="https://cursor.com/dashboard/usage"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Grok Build dashboard
                  </a>
                  , then import it here. Since October it can lack Grok Bot and
                  newer plans, which the command includes.{" "}
                </>
              ) : local ? (
                ({
                  "claude-local":
                    "Or select JSONL session files from ~/.claude/projects. ",
                  "codex-local":
                    "Or select rollout JSONL files from ~/.codex/sessions. ",
                  "gemini-local":
                    "Or select session JSON or JSONL files from ~/.gemini/tmp. ",
                  "opencode-local":
                    "Or select exported OpenCode session JSON files. ",
                }[id] ?? "Or select a file with dated token usage. ")
              ) : (
                ""
              )}
              CSV or JSON with date, tokens, requests and model is also
              supported. Files stay in this browser.
            </p>
            <input
              hidden
              type="file"
              ref={file}
              multiple
              accept=".csv,.json,.jsonl"
              onChange={(e) => {
                if (e.target.files.length) sync([...e.target.files]);
                e.target.value = "";
              }}
            />
            <button disabled={busy} onClick={() => file.current.click()}>
              <Glyph>{"↑"}</Glyph>
              Import files
            </button>
            {busy && !(fileOnly && local) && <Working>Reading usage…</Working>}
            {error && <p role="alert">{error}</p>}
          </>
        )}
        <footer>Only aggregated usage is saved in this browser.</footer>
      </div>
    </Modal>
  );
}
function savedDesign() {
  try {
    const design = JSON.parse(localStorage.design || "{}");
    return scenes[design.scene] && sizes[design.size] ? design : {};
  } catch {
    return {};
  }
}
const exampleCaption = "Example: yours goes here";
function StartOptions({ year, empty, connect, quick }) {
  const [copied, setCopied] = useState(false);
  const input = useRef();
  const prompt =
    "Make my " +
    year +
    " AI Wrapped and export the PNG. Follow " +
    location.origin +
    "/skill.md";
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      input.current.focus();
      input.current.select();
    }
  }
  return (
    <section className="startOptions" aria-label="Create your AI Wrapped">
      <div className="panel startPath">
        <h2>
          <Glyph>{">_"}</Glyph>
          {fileOnly && phone
            ? "Make yours on your computer"
            : "Connect everything at once"}
        </h2>
        <p>
          {fileOnly && phone && "Your usage history lives where you code. "}
          Finds Claude Code, Codex, T3 Code, Grok Build (Cursor), Grok Bot,
          Antigravity, GitHub Copilot, OpenCode and {autoSources.length -
            6}{" "}
          more tools on your computer, desktop apps included
          {fileOnly && ", then opens your Wrapped here"}. No sign-in, and your
          chats are never uploaded.
        </p>
        <QuickConnect {...quick} />
        {quick.notice && <p role="status">{quick.notice}</p>}
        {quick.error && <p role="alert">{quick.error}</p>}
        <details className="agentPrompt" hidden={fileOnly && phone}>
          <summary>Or ask your coding agent for a PNG</summary>
          <textarea
            readOnly
            aria-label="Agent prompt"
            ref={input}
            value={prompt}
            onFocus={(e) => e.target.select()}
          />
          <button onClick={copy} aria-live="polite">
            {copied ? "Copied ✓" : "Copy prompt"}
          </button>
        </details>
      </div>
      <span className="either">OR</span>
      <div className="panel startPath">
        <h2>
          <Glyph>{"::"}</Glyph>
          {empty ? "Choose a provider" : "Connected sources"}
        </h2>
        <p>
          {fileOnly
            ? "Import a usage file from Grok Build, OpenAI, Anthropic and more."
            : "Read one local source, use an API key or import a usage file."}{" "}
          Use more than one account? Add each one and their usage is combined.
        </p>
        <div className="startAction">
          <button className="primary" onClick={connect}>
            {empty
              ? fileOnly
                ? "Import usage"
                : "Connect providers"
              : "Manage providers"}
          </button>
          <div className="providerPreview" aria-label="Supported providers">
            {[
              "claude-local",
              "codex-local",
              "grokbuild-local",
              "gemini-local",
              "antigravity-local",
            ].map((id) => (
              <Logo key={id} id={id} />
            ))}
            <small>+{Object.keys(sources).length - 6}</small>
          </div>
        </div>
      </div>
    </section>
  );
}
function App() {
  const [mode, setMode] = useState("Tokens");
  const [paused, setPaused] = useState(false);
  function cycleScene(step) {
    const ids = Object.keys(scenes);
    const next = (ids.indexOf(config.scene) + step + ids.length) % ids.length;
    // The card accent follows the scene. Line art has no colors, so it takes turns.
    const palette = Object.keys(colors);
    update({
      ...config,
      scene: ids[next],
      match: true,
      color: palette[next % palette.length],
    });
  }
  const [filter, setFilter] = useState(""),
    [modal, open] = useState("");
  const [saved, setSaved] = useState(() => readSaved(localStorage.wrapped));
  const [settings, update] = useState(() => ({
    name: "",
    scene: "aurora-fjord",
    range: [0, 11],
    chartRange: [0, 11],
    chartType: "Line",
    color: Object.keys(colors)[0],
    match: true,
    visible: fields,
    size: "story",
    ...savedDesign(),
  }));
  // The connector opens a new tab, which should show the same design.
  useEffect(() => {
    localStorage.design = JSON.stringify(settings);
  }, [settings]);
  // Line-art wallpapers have no color of their own and keep the last one.
  const config = {
    ...settings,
    color: (settings.match && tints[settings.scene]) || settings.color,
  };
  // Fetch the neighboring wallpapers early, so picture and accent change together.
  useEffect(() => {
    const ids = Object.keys(scenes);
    const at = ids.indexOf(config.scene);
    for (const step of [1, 2, -1]) {
      const id = ids[(at + step + ids.length) % ids.length];
      if (tints[id]) new Image().src = "/scenes/" + id + ".webp";
    }
  }, [config.scene]);
  const data = saved[year];
  const empty = !data || !Object.keys(data).length;
  const s = useMemo(
    () =>
      empty
        ? null
        : analyze(
            filter
              ? Object.fromEntries(
                  accountsOf(data, filter).map((k) => [k, data[k]]),
                )
              : data,
            year,
          ),
    [filter, data, empty],
  );
  const example = useMemo(() => analyze(sampleUsage(), year), []);
  const narrow = useMedia("(max-width: 720px)");
  function store(entries) {
    const next = { ...saved, [year]: entries };
    if (!Object.keys(entries).length) delete next[year];
    localStorage.wrapped = JSON.stringify(next);
    setSaved(next);
    setFilter("");
    open("");
  }
  const [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(null),
    [notice, setNotice] = useState(""),
    [error, fail] = useState("");
  // Adds several sources in one go, replacing earlier results for the same ones.
  function addAll(found, extra = "") {
    const merged = Object.entries(found).map(([id, rows]) => [
      id,
      data?.[id] ? keepOlder(data[id], rows) : rows,
    ]);
    store({ ...data, ...Object.fromEntries(merged) });
    setNotice(
      "Connected " +
        Object.keys(found)
          .map((id) => sources[id][0])
          .join(", ") +
        "." +
        extra,
    );
  }
  useEffect(() => {
    if (notice) document.querySelector(".toolbar")?.scrollIntoView();
  }, [notice]);
  async function quickly(work) {
    setBusy(true);
    setNotice("");
    fail("");
    try {
      await work();
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }
  const quick = {
    busy,
    progress,
    notice,
    error,
    onFolder: (files) =>
      quickly(async () => {
        addAll(await importFolder(files, year));
      }),
    onScan: (chosen) =>
      quickly(async () => {
        const found = {};
        let problem;
        for (const [done, provider] of chosen.entries()) {
          setProgress({
            done,
            total: chosen.length,
            name: sources[provider][0],
          });
          const res = await fetch("/api/usage", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ year, provider }),
          });
          const result = await res.json();
          if (result.rows?.length) found[provider] = result.rows;
          else if (!res.ok && res.status !== 404) problem ??= result.error;
        }
        if (!Object.keys(found).length)
          throw Error(
            problem ?? "No " + year + " usage found on this computer.",
          );
        addAll(found, problem ? " " + problem : "");
      }),
  };
  useEffect(() => {
    // The connector opens this page with its results in the fragment.
    const { hash } = location;
    if (hash.startsWith(handoffPrefix)) {
      history.replaceState(null, "", location.pathname);
      quickly(async () => {
        const found = await decodeHandoff(hash);
        const replaced = Object.keys(found).filter(
          (id) => data?.[id] && !sameUsage(data[id], found[id]),
        );
        // Links can come from anyone, so never overwrite saved usage silently.
        if (
          replaced.length &&
          !confirm(
            "Replace your saved " +
              replaced.map((id) => sources[id][0]).join(", ") +
              " usage with this new scan?",
          )
        )
          return;
        addAll(found);
        localStorage.connected = Date.now(); // ends the wait in the first tab
      });
    }
    // Keep the tab the command was copied from up to date as well.
    const sync = (e) => {
      if (e.key === "wrapped") setSaved(readSaved(e.newValue));
    };
    addEventListener("storage", sync);
    return () => removeEventListener("storage", sync);
  }, []);
  const save = (key, rows) => {
    store({ ...data, [key]: rows });
    open("connect"); // stay open so more sources can be added
  };
  const remove = (keys) =>
    store(
      Object.fromEntries(
        Object.entries(data).filter(([key]) => !keys.includes(key)),
      ),
    );
  const edit = () => open(s ? "edit" : "connect");
  return (
    <>
      <header>
        <div className="wrap row">
          <Brand />
          <a
            className="skillLink"
            href="/skill.md"
            target="_blank"
            rel="noreferrer"
          >
            [ skill.md ]
          </a>
          <a className="skillLink" href={sponsorLink}>
            [ sponsor ]
          </a>
        </div>
      </header>
      <main className="wrap">
        <div className="hero">
          <div className="gallery" style={{ "--accent": config.color }}>
            <div
              className={s ? "heroCard editable" : "heroCard"}
              onClick={s ? edit : undefined}
              role="img"
              aria-label={
                s ? "Your AI Wrapped card" : "Example AI Wrapped card"
              }
            >
              <div inert>
                <Card
                  s={s ?? example}
                  config={
                    s
                      ? config
                      : { ...config, name: config.name || exampleCaption }
                  }
                  mode={mode}
                  filter={s && filter}
                  size={narrow ? "post" : "wide"}
                  live={!modal && !paused}
                />
              </div>
            </div>
            {!s && <span className="exampleTag">Example</span>}
            <div className="sceneNav">
              <button
                aria-label="Previous scene"
                onClick={() => cycleScene(-1)}
              >
                ‹
              </button>
              <span>{scenes[config.scene]}</span>
              <button aria-label="Next scene" onClick={() => cycleScene(1)}>
                ›
              </button>
              {isAnimated(config.scene) && (
                <button
                  aria-label={paused ? "Play animation" : "Pause animation"}
                  onClick={() => setPaused(!paused)}
                >
                  {paused ? "▶" : "Ⅱ"}
                </button>
              )}
            </div>
          </div>
          <div className="yearLabel">
            <span>YEAR IN REVIEW</span> / {year}
          </div>
          <h1>
            <Title />
          </h1>
          <p>
            Your year in AI, visualized.<span>█</span>
          </p>
          <button className="primary customize" onClick={edit}>
            <Glyph>{"≡"}</Glyph>
            Customize your card
          </button>
        </div>
        <StartOptions
          year={year}
          empty={empty}
          quick={quick}
          connect={() => open("connect")}
        />
        {fileOnly && sponsor && <Sponsor />}
        {s && (
          <>
            <div className="toolbar row">
              <label>
                <Glyph>{"::"}</Glyph>
                {filter ? sources[filter][0] : "All providers"}
                <Glyph>{"▾"}</Glyph>
                <select
                  aria-label="Provider"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="">All providers</option>
                  {[...new Set(Object.keys(data).map(providerOf))].map((k) => (
                    <option key={k} value={k}>
                      {sources[k][0]}
                    </option>
                  ))}
                </select>
              </label>
              <button className="primary" onClick={edit}>
                <Glyph>{"≡"}</Glyph>
                Customize
              </button>
              <button onClick={edit}>
                <Glyph>{"↗"}</Glyph>
                Share card
              </button>
            </div>
            <Metrics s={s} />
            <Activity
              s={s}
              range={config.range}
              onChange={(range) => update({ ...config, range })}
            />
            <div className="bottom">
              <Monthly
                s={s}
                mode={mode}
                setMode={setMode}
                config={config}
                update={update}
              />
              <Providers s={s} />
              <Models s={s} />
            </div>
            <Highlights s={s} />
          </>
        )}
        <footer>
          {fileOnly
            ? "Processed in your browser · UTC · "
            : "Local scans use device time · APIs use UTC · "}
          Usage stays on this device
          <br />
          <a href={sponsorLink}>[ sponsor this website ]</a>{" "}
          <a href="https://ascii.rest/" target="_blank" rel="noreferrer">
            [ art by ascii.rest ]
          </a>{" "}
          <a
            href="https://www.ascii-magic.com/ascii"
            target="_blank"
            rel="noreferrer"
          >
            [ and ascii magic ]
          </a>
        </footer>
      </main>
      {modal === "connect" && (
        <Connect
          {...{
            year,
            data: data || {},
            save,
            remove,
            quick,
            close: () => open(""),
          }}
        />
      )}
      {modal === "edit" && s && (
        <Modal
          className="editorModal"
          aria-label="Customize your card"
          close={() => open("")}
        >
          <Editor {...{ mode, s, config, update, filter }} />
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
