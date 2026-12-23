import React, { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { Glyph, Rule, Artifact, artworks, isAnimated, Title } from "./terminal";

import { Scene } from "./art";
import { scenes, tints } from "./scenes";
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
function Brand() {
  return (
    <b className="brand">
      <Glyph>{">_"}</Glyph>
      tokenflex<span>.</span>codes
    </b>
  );
}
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
const autoSources = [
  "claude-local",
  "codex-local",
  "gemini-local",
  "opencode-local",
];
function connectCommand(chosen) {
  const args = [
    ...(location.origin === "https://tokenflex.codes" ? [] : [location.origin]),
    ...(chosen.length < autoSources.length
      ? chosen.map((id) => id.replace("-local", ""))
      : []),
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
  const [chosen, choose] = useState(autoSources);
  const folder = useRef(),
    code = useRef();
  const picker = (
    <div className="autoSources" role="group" aria-label="Tools to connect">
      {autoSources.map((k) => {
        const on = chosen.includes(k);
        return (
          <label key={k}>
            <input
              type="checkbox"
              checked={on}
              disabled={busy || (on && chosen.length === 1)}
              onChange={() =>
                choose(
                  autoSources.filter((x) =>
                    x === k ? !on : chosen.includes(x),
                  ),
                )
              }
            />
            {sources[k][0]}
          </label>
        );
      })}
    </div>
  );
  if (!fileOnly)
    return (
      <div className="quick">
        {picker}
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => onScan(chosen)}
        >
          {busy
            ? "Reading usage…"
            : chosen.length < autoSources.length
              ? "Connect selected"
              : "Connect everything"}
        </button>
      </div>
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
  return (
    <div className="quick">
      {picker}
      <code ref={code} aria-label="Connect command">
        {connectCommand(chosen)}
      </code>
      <div className="quickActions">
        <button
          type="button"
          className="primary"
          onClick={copy}
          aria-live="polite"
        >
          {copied ? "Copied ✓" : "Copy command"}
        </button>
        {id !== "opencode-local" && (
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
        Paste in {windows ? "PowerShell" : "Terminal"} with Node.js installed.
        {id !== "opencode-local" && (
          <>
            {" "}
            No Node? Choose{" "}
            {id
              ? "~/." + id.replace("-local", "")
              : "~/.claude, ~/.codex or ~/.gemini"}
            {mac
              ? " (press ⌘⇧. to show hidden folders)."
              : windows
                ? " in your user folder."
                : " (press Ctrl+H to show hidden folders)."}
            {!id && " Repeat for each one and they add up."}
          </>
        )}
      </small>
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
        rows = (await importFolder(files, year)).data[id];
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
  const matches = Object.keys(sources).filter((k) =>
    sources[k][0].toLowerCase().includes(search.trim().toLowerCase()),
  );
  const remote = (k) => ["openai", "anthropic", "cursor", "xai"].includes(k);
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
                      {
                        "gemini-local": "~/.gemini/tmp",
                        "claude-local": "~/.claude/projects",
                        "codex-local": "~/.codex sessions",
                        "opencode-local": "the local OpenCode database",
                      }[id] +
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
              {id === "antigravity" &&
                "Choose a dated Antigravity token usage export. Raw conversation databases are unsupported. "}
              {id === "cursor" ? (
                <>
                  Export the usage CSV from your{" "}
                  <a
                    href="https://cursor.com/dashboard/usage"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Cursor dashboard
                  </a>
                  , then import it here.{" "}
                </>
              ) : local ? (
                {
                  "claude-local":
                    "Or select JSONL session files from ~/.claude/projects. ",
                  "codex-local":
                    "Or select rollout JSONL files from ~/.codex/sessions. ",
                  "gemini-local":
                    "Or select session JSON or JSONL files from ~/.gemini/tmp. ",
                  "opencode-local":
                    "Or select exported OpenCode session JSON files. ",
                }[id]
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
function Background({ scene, color, live = false, thumb = false }) {
  if (artworks[scene])
    return (
      <Artifact
        key={scene}
        scene={scene}
        color={color}
        live={live}
        thumb={thumb}
      />
    );
  return scene === "original" ? (
    <Scene color={color} />
  ) : (
    <img
      className="landscape"
      src={"/scenes/" + (thumb ? "thumb/" : "") + scene + ".webp"}
      alt=""
    />
  );
}
function Panorama({ scene, color, live = false }) {
  return (
    <div
      className="panorama"
      aria-hidden="true"
      style={{ "--tint": tints[scene] || color }}
    >
      <Background scene={scene} color={color} live={live} />
    </div>
  );
}
function Editor({ auto, mode, s, config, update, close, filter }) {
  const ref = useRef(),
    box = useRef();
  const [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  const { name, color, match, visible, scene, range } = config;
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

  useEffect(() => {
    if (auto) download(false);
  }, []);
  const show = (k) => visible.includes(k);
  useEffect(() => {
    const resize = () => {
      if (box.current)
        box.current.style.setProperty("--zoom", box.current.clientWidth / 540);
    };
    const obs = new ResizeObserver(resize);
    obs.observe(box.current);
    resize();
    return () => obs.disconnect();
  }, []);
  async function download(share) {
    setBusy(true);
    fail("");
    try {
      await document.fonts.ready;
      await Promise.all(
        [...ref.current.querySelectorAll("img")].map((img) => img.decode()),
      );
      const { toBlob } = await import("html-to-image");
      const blob = await toBlob(ref.current, {
        pixelRatio: 2,
        style: { transform: "none" },
      });
      if (!blob) throw Error();
      const file = new File([blob], "ai-wrapped-" + s.year + ".png", {
        type: "image/png",
      });
      if (share && navigator.canShare?.({ files: [file] }))
        await navigator.share({ files: [file] });
      else {
        const a = document.createElement("a");
        a.download = file.name;
        a.href = URL.createObjectURL(blob);
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        if (auto) close();
      }
    } catch (e) {
      if (e.name !== "AbortError") fail("Export failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal close={close}>
      <div className="editor">
        <div className="preview" ref={box}>
          <article ref={ref} style={{ "--accent": color }}>
            <div className="row">
              <Brand />
              {s.year}
            </div>
            <Panorama scene={scene} color={color} />
            <Title />
            <div className="caption">
              {name || "My year in AI"}
              {filter && " · " + sources[filter][0]}
            </div>
            {metrics.some(show) && <Metrics s={s} show={show} />}
            {show("Activity") && <Activity s={s} range={range} />}
            {show("Monthly usage") &&
              (showTiming ? (
                <TimeOfDay s={s} />
              ) : (
                <Monthly s={s} mode={mode} config={config} />
              ))}
            {show("Providers") && (
              <div className="mini">
                {s.breakdown.slice(0, 6).map(({ id, total }) => (
                  <span key={id}>
                    <Logo id={id} />
                    {sources[id][0]}{" "}
                    {Math.round((100 * total) / (s.tokens || 1))}%
                  </span>
                ))}
                {s.breakdown.length > 6 && (
                  <span>+{s.breakdown.length - 6} more</span>
                )}
              </div>
            )}
            {show("Top 3 models") && <Models s={s} />}
            <footer className="cardDomain">tokenflex.codes</footer>
          </article>
        </div>
        <div className="options">
          <h3>Customize card</h3>
          <p>1080 × 1920 · PNG</p>
          <div className="subhead">
            Background <span>{scenes[scene]}</span>
          </div>
          <div className="swatches">
            {Object.entries(scenes).map(([id, title]) => (
              <button
                key={id}
                title={title}
                aria-label={title}
                aria-pressed={scene === id}
                onClick={() => update({ ...config, scene: id })}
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
          <button
            className="primary"
            disabled={busy}
            onClick={() => download(false)}
          >
            <Glyph>{"↓"}</Glyph>
            {busy ? "Preparing…" : "Download PNG"}
          </button>
          {navigator.share && (
            <button disabled={busy} onClick={() => download(true)}>
              <Glyph>{"↗"}</Glyph>
              Share
            </button>
          )}
          {error && <p role="alert">{error}</p>}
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
          <Glyph>{">_"}</Glyph>Connect everything at once
        </h2>
        <p>
          Finds Claude Code, Codex, Gemini CLI and OpenCode on your computer
          {fileOnly && ", then opens your Wrapped here"}. No sign-in, and your
          chats are never uploaded.
        </p>
        <QuickConnect {...quick} />
        {quick.notice && <p role="status">{quick.notice}</p>}
        {quick.error && <p role="alert">{quick.error}</p>}
        <details className="agentPrompt">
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
            ? "Import a usage file from Cursor, OpenAI, Anthropic and more."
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
              "cursor",
              "gemini-local",
              "antigravity",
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
    update({
      ...config,
      scene: ids[(ids.indexOf(config.scene) + step + ids.length) % ids.length],
    });
  }
  const [filter, setFilter] = useState(""),
    [modal, open] = useState("");
  const [saved, setSaved] = useState(() =>
    JSON.parse(localStorage.wrapped || "{}"),
  );
  const [settings, update] = useState({
    name: "",
    scene: "aurora-fjord",
    range: [0, 11],
    chartRange: [0, 11],
    chartType: "Line",
    color: Object.keys(colors)[0],
    match: false,
    visible: fields,
  });
  // Line-art wallpapers have no color of their own and keep the last one.
  const config = {
    ...settings,
    color: (settings.match && tints[settings.scene]) || settings.color,
  };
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
    store({ ...data, ...found });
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
        const { data: found, compressed } = await importFolder(files, year);
        addAll(
          found,
          compressed
            ? ` Skipped ${compressed} compressed Codex logs. The command can read them.`
            : "",
        );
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
      if (e.key === "wrapped") setSaved(JSON.parse(e.newValue || "{}"));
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
  const edit = () => open("edit");
  return (
    <>
      <header style={{ "--accent": config.color }}>
        <div className="wrap row">
          <Brand />
          <span className="status">
            <Glyph>{"●"}</Glyph>
            {empty ? "2026" : "Your data"}
          </span>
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
      <main className="wrap" style={{ "--accent": config.color }}>
        <div className="hero">
          <div className="gallery">
            <Panorama
              live={!modal && !paused}
              scene={config.scene}
              color={config.color}
            />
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
              <button onClick={edit}>
                <Glyph>{"≡"}</Glyph>
                Customize
              </button>
              <button className="primary" onClick={() => open("export")}>
                <Glyph>{"↓"}</Glyph>
                Export card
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
          <Rule index={17} />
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
      {(modal === "edit" || modal === "export") && (
        <Editor
          auto={modal === "export"}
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
