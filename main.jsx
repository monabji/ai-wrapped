import React, { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { Glyph, isAnimated, Title } from "./terminal";
import { Background, Brand, Card, pixels, sizes } from "./card";
import { phone, SendToLaptop, ShareActions } from "./share";
import { sampleUsage } from "./sample";
import { scenes, tints, isColor } from "./scenes";
import {
  Range,
  Activity,
  Highlights,
  TimeOfDay,
  Monthly,
  ChartControls,
  Models,
  Providers,
  Metrics,
  Logo,
  metrics,
} from "./charts";
import {
  shortDate,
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
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "./style.css";
import "./terminal.css";
import "./card.css";

const small = matchMedia("(max-width: 720px)");
const fileOnly = import.meta.env.MODE === "hosted";

// The later ones are sampled from the wallpapers.
const colors = {
  "#70c5ff": "Sky",
  "#a796ff": "Violet",
  "#71e3af": "Mint",
  "#ff83af": "Pink",
  "#ff783e": "Orange",
  "#ff6359": "Lava",
  "#f7a072": "Peach",
  "#f0bd4f": "Gold",
  "#e8cf9a": "Sand",
  "#a9d66a": "Jungle",
  "#3fd5c8": "Reef",
  "#7f9cff": "Neon rain",
  "#d58cf2": "Orchid",
  "#e9b7c4": "Dawn",
  "#d5e0ee": "Snow",
};
const fields = [
  ...metrics,
  "Activity",
  "Monthly usage",
  "Providers",
  "Top 3 models",
];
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
function Modal({ children, close }) {
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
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
// Hosted: one terminal command, or a folder. Local: one button.
function QuickConnect({ id, busy, onFolder, onScan }) {
  const [copied, setCopied] = useState(false);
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
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      getSelection().selectAllChildren(code.current);
    }
  }
  const shell = windows ? "PowerShell" : "Terminal";
  const command = (
    <code ref={code} aria-label="Connect command">
      {connectCommand(chosen)}
    </code>
  );
  const copyButton = (
    <button
      type="button"
      className={fileOnly ? "primary" : undefined}
      onClick={copy}
      aria-live="polite"
    >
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
          {busy
            ? "Reading usage…"
            : chosen.length
              ? "Connect selected"
              : "Connect everything"}
        </button>
        <small>Or paste this in {shell}. It reads the same history:</small>
        {command}
        <div className="quickActions">{copyButton}</div>
        {picker}
      </div>
    );
  const steps = (
    <>
      {command}
      <div className="quickActions">
        {copyButton}
        {(!id || folders[id]) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => folder.current.click()}
          >
            {busy ? "Reading…" : "Choose folder"}
          </button>
        )}
      </div>
      <small>
        Paste in {shell} with Node.js installed.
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
            {steps}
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
            {busy && <p role="status">Reading usage…</p>}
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
function Editor({ mode, s, config, update, close, filter }) {
  const card = useRef();
  const { name, color, match, visible, scene, range, size } = config;
  const [playing, setPlaying] = useState(false);
  const animated = isAnimated(scene);
  const [tab, setTab] = useState(isColor(scene) ? "Color" : "Monochrome");
  const inTab = (id, name) => isColor(id) === (name === "Color");
  const timed = s.timeBands.some(Boolean);
  const showTiming = timed && config.timing;
  const ideas = [
    "I came. I saw. I prompted.",
    "One more prompt before bed.",
    "Built with tabs and caffeine.",
    "My rubber duck talks back.",
    "It worked on the first try.*",
    "Ship happens.",
    "I read the diff. Mostly.",
    compact(s.tokens) + " tokens later…",
    s.active + " days of asking why.",
    s.streak + " days. One very long streak.",
    ...(s.peak ? [s.peak + " was my power month."] : []),
    ...(s.peakDay
      ? [
          shortDate(s.peakDay.date) +
            " · " +
            compact(s.peakDay.value) +
            " tokens in a day.",
        ]
      : []),
    ...(s.topTen !== null
      ? [s.topTen + "% of my tokens in just 10 days."]
      : []),
  ];

  const show = (k) => visible.includes(k);
  return (
    <Modal close={close}>
      <div className="editor">
        <div className="preview">
          <Card
            {...{ s, mode, filter, size, cardRef: card }}
            live={playing && "preview"}
            config={config}
          />
          {animated && (
            <button className="playGif" onClick={() => setPlaying(!playing)}>
              <span aria-hidden="true">{playing ? "Ⅱ" : "▶"}</span>
              {playing ? "Pause GIF" : "Play GIF"}
            </button>
          )}
        </div>
        <div className="options">
          <h3>Your card</h3>
          <div className="sizes" role="group" aria-label="Card size">
            {Object.entries(sizes).map(([id, option]) => (
              <button
                key={id}
                aria-pressed={size === id}
                onClick={() => update({ ...config, size: id })}
              >
                <i
                  style={{ aspectRatio: option.width + "/" + option.height }}
                />
                <b>{option.title}</b>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
          <p>
            {pixels(sizes[size])} · {animated ? "PNG / GIF / video" : "PNG"}
          </p>
          <div className="subhead">
            Background <span>{scenes[scene]}</span>
          </div>
          <div className="sceneTabs" role="tablist" aria-label="Backgrounds">
            {["Color", "Monochrome"].map((name) => (
              <button
                key={name}
                role="tab"
                id={"tab-" + name}
                aria-selected={tab === name}
                aria-controls="backgrounds"
                onClick={() => setTab(name)}
              >
                {name}
                <small>
                  {Object.keys(scenes).filter((id) => inTab(id, name)).length}
                </small>
              </button>
            ))}
          </div>
          <div
            key={tab}
            className="swatches"
            role="tabpanel"
            id="backgrounds"
            aria-labelledby={"tab-" + tab}
          >
            {Object.entries(scenes)
              .filter(([id]) => inTab(id, tab))
              .map(([id, title]) => (
                <button
                  key={id}
                  title={title}
                  aria-label={title}
                  aria-pressed={scene === id}
                  onClick={() => {
                    setPlaying(false);
                    update({ ...config, scene: id });
                  }}
                >
                  <Background scene={id} color={color} thumb />
                  {scene === id && <Glyph>{"✓"}</Glyph>}
                </button>
              ))}
          </div>
          <div className="subhead">
            Tagline{" "}
            <label className="ideas">
              Ideas <Glyph>{"▾"}</Glyph>
              <select
                aria-label="Tagline ideas"
                value=""
                onChange={(e) => update({ ...config, name: e.target.value })}
              >
                <option disabled value="">
                  Choose a tagline
                </option>
                {ideas.map((line) => (
                  <option key={line}>{line}</option>
                ))}
              </select>
            </label>
          </div>
          <input
            placeholder="My year in AI"
            aria-label="Card caption"
            value={name}
            maxLength={40}
            onChange={(e) => update({ ...config, name: e.target.value })}
          />
          <div className="subhead">
            Accent color
            <label className="matchColor">
              <input
                type="checkbox"
                checked={match}
                onChange={() => update({ ...config, match: !match })}
              />
              Match wallpaper
            </label>
          </div>
          <div className="colors">
            {Object.entries(colors).map(([c, title]) => (
              <button
                aria-label={"Accent " + title}
                aria-pressed={!match && color === c}
                title={title}
                key={c}
                onClick={() => update({ ...config, color: c, match: false })}
                style={{ background: c }}
              >
                {!match && color === c && <Glyph>{"✓"}</Glyph>}
              </button>
            ))}
          </div>
          <div className="subhead">
            Activity{" "}
            <Range
              range={range}
              onChange={(range) => update({ ...config, range })}
            />
          </div>
          <div className="subhead">
            {timed ? (
              <label className="ideas">
                {showTiming ? "Time of day" : "Monthly"}
                <Glyph>{"▾"}</Glyph>
                <select
                  aria-label="Card chart"
                  value={showTiming ? "time" : "month"}
                  onChange={(e) =>
                    update({ ...config, timing: e.target.value === "time" })
                  }
                >
                  <option value="month">Monthly usage</option>
                  <option value="time">Time of day</option>
                </select>
              </label>
            ) : (
              "Monthly"
            )}{" "}
            {showTiming ? (
              <small>Device time · {s.year}</small>
            ) : (
              <ChartControls config={config} update={update} />
            )}
          </div>
          <div className="checks">
            {fields.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={show(k)}
                  disabled={show(k) && visible.length === 1}
                  onChange={() =>
                    update({
                      ...config,
                      visible: show(k)
                        ? visible.filter((f) => f !== k)
                        : [...visible, k],
                    })
                  }
                />
                {showTiming && k === "Monthly usage" ? "Time of day" : k}
              </label>
            ))}
          </div>
          <ShareActions
            card={card}
            scene={scene}
            color={color}
            design={
              size +
              JSON.stringify([{ ...config, size: undefined }, mode, filter])
            }
            s={s}
            visible={visible}
            size={size}
            setSize={(size) => update({ ...config, size })}
          />
        </div>
      </div>
    </Modal>
  );
}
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
    size: "post",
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
  const [narrow, setNarrow] = useState(small.matches);
  useEffect(() => {
    const change = () => setNarrow(small.matches);
    small.addEventListener("change", change);
    return () => small.removeEventListener("change", change);
  }, []);
  function store(entries) {
    const next = { ...saved, [year]: entries };
    if (!Object.keys(entries).length) delete next[year];
    localStorage.wrapped = JSON.stringify(next);
    setSaved(next);
    setFilter("");
    open("");
  }
  const [busy, setBusy] = useState(false),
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
    }
  }
  const quick = {
    busy,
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
        for (const provider of chosen) {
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
        <Editor
          mode={mode}
          {...{
            s,
            config,
            update,
            filter,
            close: () => open(""),
          }}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
