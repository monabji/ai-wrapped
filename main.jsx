import React, { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { Glyph, Rule, Artifact, artworks, Title } from "./terminal";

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
import { shortDate, compact, demo, sources, analyze } from "./stats";
import { importFiles } from "./imports";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "./style.css";
import "./terminal.css";

const fileOnly = import.meta.env.MODE === "hosted";
const now = new Date().getUTCFullYear();
const colors = ["#ff783e", "#a796ff", "#71e3af", "#70c5ff", "#ff83af"];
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
      ai<span>.</span>wrapped
    </b>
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
function Connect({ year, data, save, close }) {
  const [id, select] = useState(""),
    [error, fail] = useState(""),
    [busy, setBusy] = useState(false);
  const file = useRef(),
    key = useRef(),
    controller = useRef();
  useEffect(() => () => controller.current?.abort(), []);
  async function sync(files) {
    setBusy(true);
    fail("");
    try {
      let rows;
      if (fileOnly || files) rows = await importFiles(files, id, year);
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
          "No usage found for " + year + ". Try another year or import a file.",
        );
      if (!controller.current?.signal.aborted) save(id, rows);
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
            <p>
              {fileOnly
                ? "Select a source and import your usage files. No sign-in required. Only aggregated stats are saved in this browser."
                : "Choose a provider to replace the demo with your usage. Add more to combine totals."}
            </p>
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
                      {data[k]
                        ? "Connected"
                        : fileOnly
                          ? "File"
                          : k.endsWith("-local")
                            ? "Local or file"
                            : !remote(k)
                              ? "File"
                              : "API or file"}
                    </small>
                    <Glyph>{"+"}</Glyph>
                  </button>
                  {data[k] && (
                    <button
                      aria-label={"Remove " + sources[k][0]}
                      onClick={() => save(k, null)}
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
                fail("");
              }}
            >
              <Glyph>{"←"}</Glyph>
              All providers
            </button>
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
                      " on this computer. Only model names and usage totals grouped by date and six-hour interval reach the dashboard."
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
              {id === "cursor"
                ? "Export usage CSV from your Cursor dashboard. "
                : local
                  ? {
                      "claude-local":
                        "Select JSONL session files from ~/.claude/projects. ",
                      "codex-local":
                        "Select rollout JSONL files from ~/.codex/sessions. ",
                      "gemini-local":
                        "Select session JSON or JSONL files from ~/.gemini/tmp. ",
                      "opencode-local":
                        "Select exported OpenCode session JSON files. ",
                    }[id]
                  : ""}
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
            {data[id] && (
              <p>Syncing again replaces this provider’s saved year.</p>
            )}
            {busy && <p role="status">Reading usage…</p>}
            {error && <p role="alert">{error}</p>}
          </>
        )}
        <footer>Only aggregated usage is saved in this browser.</footer>
      </div>
    </Modal>
  );
}
function Background({ scene, color, live = false }) {
  if (artworks[scene])
    return <Artifact scene={scene} color={color} live={live} />;
  return scene === "original" ? (
    <Scene color={color} />
  ) : (
    <img className="landscape" src={"/scenes/" + scene + ".webp"} alt="" />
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
function Editor({ auto, mode, s, config, update, close, demoMode, filter }) {
  const ref = useRef(),
    box = useRef();
  const [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  const { name, color, visible, scene, range } = config;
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
              {demoMode ? " / DEMO" : ""}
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
                <TimeOfDay s={s} sample={demoMode} />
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
            <footer className="cardDomain">tokenflex.top</footer>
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
                <Background scene={id} color={color} />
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
          <div className="colors">
            {colors.map((c) => (
              <button
                aria-label={"Accent " + c}
                key={c}
                onClick={() => update({ ...config, color: c })}
                style={{ background: c }}
              >
                {color === c && <Glyph>{"✓"}</Glyph>}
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
function StartOptions({ year, sample, connect }) {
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
      input.current.closest("details").open = true;
      input.current.focus();
      input.current.select();
    }
  }
  return (
    <section className="startOptions" aria-label="Create your AI Wrapped">
      <div className="panel startPath">
        <h2>
          <Glyph>{">_"}</Glyph>Generate with one prompt
        </h2>
        <p>Paste into Claude Code, Codex or Gemini CLI to save a PNG.</p>
        <div className="startAction">
          <button className="primary" onClick={copy} aria-live="polite">
            {copied ? "Copied ✓" : "Copy prompt"}
          </button>
          <details>
            <summary>View prompt</summary>
            <textarea
              readOnly
              aria-label="Agent prompt"
              ref={input}
              value={prompt}
              onFocus={(e) => e.target.select()}
            />
          </details>
        </div>
      </div>
      <span className="either">OR</span>
      <div className="panel startPath">
        <h2>
          <Glyph>{"::"}</Glyph>
          {sample ? "Choose a provider" : "Connected sources"}
        </h2>
        <p>
          {fileOnly
            ? "Import a usage file to explore your stats and customize your card."
            : "Read local logs, use an API key or import a usage file."}
        </p>
        <div className="startAction">
          <button className="primary" onClick={connect}>
            {sample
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
  const [year, setYear] = useState(now),
    [filter, setFilter] = useState(""),
    [modal, open] = useState("");
  const [saved, setSaved] = useState(() =>
    JSON.parse(localStorage.wrapped || "{}"),
  );
  const [config, update] = useState({
    name: "",
    scene: "planet",
    range: [0, 11],
    chartRange: [0, 11],
    chartType: "Line",
    color: colors[0],
    visible: fields,
  });
  const data = saved[year],
    sample = !data;
  const all = useMemo(() => data || demo(year), [data, year]);
  const s = useMemo(
    () => analyze(filter ? { [filter]: all[filter] } : all, year),
    [filter, all, year],
  );
  function save(id, rows) {
    const next = { ...saved, [year]: { ...data, [id]: rows } };
    if (!rows) delete next[year][id];
    if (!Object.keys(next[year]).length) delete next[year];
    localStorage.wrapped = JSON.stringify(next);
    setSaved(next);
    setFilter("");
    open("");
  }
  const edit = () => open("edit");
  return (
    <>
      <header style={{ "--accent": config.color }}>
        <div className="wrap row">
          <Brand />
          <span className="status">
            <Glyph>{"●"}</Glyph>
            {sample ? "Demo data" : "Your data"}
          </span>
          <a
            className="skillLink"
            href="/skill.md"
            target="_blank"
            rel="noreferrer"
          >
            [ skill.md ]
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
              {artworks[config.scene] && (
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
          key={year}
          year={year}
          sample={sample}
          connect={() => open("connect")}
        />
        <div className="toolbar row">
          <label>
            <Glyph>{"#"}</Glyph>
            {year}
            <Glyph>{"▾"}</Glyph>
            <select
              aria-label="Year"
              value={year}
              onChange={(e) => {
                setYear(+e.target.value);
                setFilter("");
              }}
            >
              {Array.from({ length: now - 2019 }, (_, i) => (
                <option key={i}>{now - i}</option>
              ))}
            </select>
          </label>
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
              {Object.keys(all).map((k) => (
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
        <Highlights s={s} sample={sample} />{" "}
        <footer>
          <Rule index={17} />
          {fileOnly
            ? "Processed in your browser · UTC · "
            : "Local scans use device time · APIs use UTC · "}
          {sample
            ? "Showing sample usage for " + year
            : "Stored on this device"}
          <br />
          <a href="https://ascii.rest/" target="_blank" rel="noreferrer">
            [ art by ascii.rest ]
          </a>
        </footer>
      </main>
      {modal === "connect" && (
        <Connect {...{ year, data: data || {}, save, close: () => open("") }} />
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
            demoMode: sample,
            close: () => open(""),
          }}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
