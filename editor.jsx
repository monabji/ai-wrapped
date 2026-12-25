import React, { useEffect, useRef, useState } from "react";
import { Glyph, isAnimated } from "./terminal";
import { Background, Card, pixels, sizes } from "./card";
import { ShareActions } from "./share";
import { scenes, tints, isColor } from "./scenes";
import { metrics } from "./charts";
import { compact, months, shortDate } from "./stats";

// The later ones are sampled from the wallpapers.
export const colors = {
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
const charts = ["Activity", "Monthly usage", "Providers", "Top 3 models"];
export const fields = [...metrics, ...charts];

const tap = matchMedia("(pointer: coarse)").matches ? "Tap" : "Click";
const span = ([start, end]) =>
  months[start] + (start === end ? "" : " – " + months[end]);

export function useMedia(query) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const change = () => setMatches(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [query]);
  return matches;
}

// One choice out of a few: [id, content, accessible name if the content is not enough].
function Segments({ label, options, value, onChange, disabled }) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(([id, content, name]) => (
        <button
          key={id}
          aria-label={name}
          aria-pressed={value === id}
          disabled={disabled}
          onClick={() => onChange(id)}
        >
          {content}
        </button>
      ))}
    </div>
  );
}

// Where a click on the card leads.
const parts = [
  [".caption", "Text", "Edit text"],
  [".activity, .bars", "Months", "Change months"],
  [".metrics, .timing, .mini, .models", "Stats", "Choose stats"],
  [".panorama, .title", "Background", "Change background"],
];
const partAt = (target) => {
  for (const [selector, tab, label] of parts) {
    const node = target.closest(selector);
    if (node) return { node, tab, label };
  }
};

// The highlight is drawn over the card, never inside it, so it cannot end up in an export.
function Stage({ children, onPick }) {
  const box = useRef();
  const [spot, setSpot] = useState(null);
  function hover(e) {
    const part = e.pointerType === "mouse" && partAt(e.target);
    if (!part) return setSpot(null);
    if (part.node === spot?.node) return;
    const outer = box.current.getBoundingClientRect();
    const card = part.node.closest(".cardFrame").getBoundingClientRect();
    const rect = part.node.getBoundingClientRect();
    const left = Math.max(rect.left, card.left);
    const top = Math.max(rect.top, card.top);
    setSpot({
      ...part,
      style: {
        left: left - outer.left,
        top: top - outer.top,
        width: Math.min(rect.right, card.right) - left,
        height: Math.min(rect.bottom, card.bottom) - top,
      },
    });
  }
  return (
    <div
      className="fit"
      ref={box}
      onPointerMove={hover}
      onPointerLeave={() => setSpot(null)}
      onClick={(e) => {
        const part = partAt(e.target);
        if (part) onPick(part.tab);
      }}
    >
      {children}
      {spot && (
        <div className="spot" style={spot.style} aria-hidden="true">
          <span>{spot.label}</span>
        </div>
      )}
    </div>
  );
}

function BackgroundPanel({ config, set }) {
  const { scene, color, match } = config;
  // Whole pages instead of a scrolling list. Low screens get a shorter page.
  const low = useMedia("(max-height: 799px), (max-width: 720px)");
  const size = low ? 9 : 12;
  const [kind, setKind] = useState(isColor(scene) ? "Color" : "Monochrome");
  const inKind = (name) =>
    Object.keys(scenes).filter((id) => isColor(id) === (name === "Color"));
  const ids = inKind(kind);
  const pages = Math.ceil(ids.length / size);
  // Opens on the page with the current background.
  const [first, setFirst] = useState(() => Math.max(0, ids.indexOf(scene)));
  const page = Math.floor(first / size);
  const turn = (step) => setFirst(((page + step + pages) % pages) * size);
  const matched = match && tints[scene];
  return (
    <>
      <div className="galleryBar">
        <Segments
          label="Background type"
          options={["Color", "Monochrome"].map((name) => [
            name,
            <>
              {name} <small>{inKind(name).length}</small>
            </>,
          ])}
          value={kind}
          onChange={(name) => {
            setKind(name);
            setFirst(Math.max(0, inKind(name).indexOf(scene)));
          }}
        />
        <div className="pager">
          <button aria-label="Previous backgrounds" onClick={() => turn(-1)}>
            ‹
          </button>
          <span aria-live="polite">
            {page + 1}/{pages}
          </span>
          <button aria-label="Next backgrounds" onClick={() => turn(1)}>
            ›
          </button>
        </div>
      </div>
      <div className="swatches" role="group" aria-label="Backgrounds">
        {ids.slice(page * size, (page + 1) * size).map((id) => (
          <button
            key={id}
            title={scenes[id]}
            aria-label={scenes[id]}
            aria-pressed={scene === id}
            onClick={() => set({ scene: id })}
          >
            <Background scene={id} color={color} thumb />
          </button>
        ))}
      </div>
      <h4>Accent color</h4>
      <div className="colors" role="group" aria-label="Accent color">
        {/* Line art has no colors of its own to match. */}
        {tints[scene] && (
          <button
            className="auto"
            aria-label="Match background"
            title="Match background"
            aria-pressed={!!matched}
            onClick={() => set({ match: true })}
            style={{ background: tints[scene] }}
          >
            Auto
          </button>
        )}
        {Object.entries(colors).map(([c, title]) => (
          <button
            key={c}
            aria-label={"Accent " + title}
            title={title}
            aria-pressed={!matched && color === c}
            onClick={() => set({ color: c, match: false })}
            style={{ background: c }}
          />
        ))}
      </div>
    </>
  );
}

// Twelve bars to click or drag across, sized by the tokens of each month.
function MonthStrip({ s, label, range, onChange, help = true }) {
  const [start, end] = range;
  const strip = useRef();
  const dragged = useRef(false);
  // The first click picks one month, the second one extends it.
  const [anchor, setAnchor] = useState(null);
  const most = Math.max(1, ...s.monthly);
  const select = (a, b) => onChange([Math.min(a, b), Math.max(a, b)]);
  function press(e, i) {
    if (e.button) return;
    // Dragging an end of the selection moves that end. Anywhere else starts a new one.
    const from = i === start ? end : i === end ? start : i;
    let last = i;
    const move = (e) => {
      const { left, width } = strip.current.getBoundingClientRect();
      const month = Math.floor(((e.clientX - left) * 12) / width);
      const at = Math.min(11, Math.max(0, month));
      if (at === last) return;
      last = at;
      dragged.current = true;
      setAnchor(null);
      select(from, at);
    };
    const stop = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", stop);
      removeEventListener("pointercancel", stop);
      // After the click that may follow this drag.
      setTimeout(() => (dragged.current = false));
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", stop);
    addEventListener("pointercancel", stop);
  }
  function click(i) {
    if (dragged.current) return;
    const extend = anchor !== null && anchor !== i;
    select(extend ? anchor : i, i);
    setAnchor(extend ? null : i);
  }
  return (
    <>
      <div className="monthStrip" role="group" aria-label={label} ref={strip}>
        {months.map((name, i) => (
          <button
            key={name}
            className={
              (i === start ? "first " : "") + (i === end ? "last" : "")
            }
            aria-label={name + ", " + compact(s.monthly[i]) + " tokens"}
            aria-pressed={i >= start && i <= end}
            onPointerDown={(e) => press(e, i)}
            onClick={() => click(i)}
          >
            <span className="bar">
              <b style={{ height: (100 * s.monthly[i]) / most + "%" }} />
            </span>
            {name}
          </button>
        ))}
      </div>
      <p className="hint" role="status">
        {anchor !== null && start === end
          ? "Only " +
            months[start] +
            ". " +
            tap +
            " another month to extend it."
          : help && tap + " one month or drag across several."}
      </p>
    </>
  );
}

function MonthsPanel({
  s,
  config,
  set,
  show,
  timing,
  apart,
  setApart,
  openStats,
}) {
  const { range, chartRange } = config;
  const same = range.join() === chartRange.join();
  const activity = show("Activity");
  const monthly = show("Monthly usage") && !timing;
  const split = apart && activity && monthly;
  const setBoth = (range) => set({ range, chartRange: range });
  const current = activity || !monthly ? range : chartRange;
  const peak = s.monthly.indexOf(Math.max(...s.monthly));
  const presets = [
    ["Full year", [0, 11]],
    ["Jan – Jun", [0, 5]],
    ["Jul – Dec", [6, 11]],
    ["Best: " + months[peak], [peak, peak]],
  ];
  const chosen = split && !same ? "" : current.join();
  if (!activity && !monthly)
    return (
      <div className="emptyPanel">
        <p>Your card shows no chart with months right now.</p>
        <button onClick={openStats}>Choose stats</button>
      </div>
    );
  return (
    <>
      <div className="chips" role="group" aria-label="Quick picks">
        {presets.map(([name, value]) => (
          <button
            key={name}
            aria-pressed={chosen === value.join()}
            onClick={() => setBoth(value)}
          >
            {name}
          </button>
        ))}
      </div>
      <h4>
        {split ? "Activity" : "Months on your card"}
        <output>{span(current)}</output>
      </h4>
      <MonthStrip
        key={"activity" + split}
        s={s}
        label={split ? "Activity months" : "Months on your card"}
        range={current}
        onChange={split ? (range) => set({ range }) : setBoth}
      />
      {split && (
        <>
          <h4>
            Monthly usage
            <output>{span(chartRange)}</output>
          </h4>
          <MonthStrip
            s={s}
            label="Monthly usage months"
            help={false}
            range={chartRange}
            onChange={(chartRange) => set({ chartRange })}
          />
        </>
      )}
      {activity && monthly && (
        <label className="check">
          <input
            type="checkbox"
            checked={!split}
            onChange={() => {
              if (split) setBoth(range);
              setApart(!split);
            }}
          />
          Same months for both charts
        </label>
      )}
      {!split && (
        <p className="hint">Charts only. Your totals cover all of {s.year}.</p>
      )}
    </>
  );
}

function StatsPanel({ s, config, set, show, timed, timing }) {
  const { visible, chartType } = config;
  const values = {
    "Total tokens": compact(s.tokens),
    Requests: s.requests ? s.requests.toLocaleString("en-US") : "—",
    "Active days": s.active,
    "Longest streak": s.streak + " days",
  };
  const toggle = (k, name = k) => (
    <label className="check" key={k}>
      <input
        type="checkbox"
        checked={show(k)}
        // An empty card is never useful.
        disabled={show(k) && visible.length === 1}
        onChange={() =>
          set({
            visible: show(k) ? visible.filter((f) => f !== k) : [...visible, k],
          })
        }
      />
      {name}
      {values[k] !== undefined && <small>{values[k]}</small>}
    </label>
  );
  return (
    <>
      <h4>Numbers</h4>
      <div className="checks">{metrics.map((k) => toggle(k))}</div>
      <h4>Charts</h4>
      <div className="checks">
        {charts.map((k) =>
          k === "Monthly usage"
            ? toggle(k, timing ? "Time of day" : k)
            : toggle(k),
        )}
      </div>
      {show("Monthly usage") && (
        <>
          <h4>{timing ? "Time of day" : "Monthly usage"} style</h4>
          <Segments
            label="Chart style"
            options={[
              [
                "Line",
                <>
                  <Glyph>{"╱╲"}</Glyph> Line
                </>,
              ],
              [
                "Bar",
                <>
                  <Glyph>{"▂▅▇"}</Glyph> Bars
                </>,
              ],
              ...(timed
                ? [
                    [
                      "Time",
                      <>
                        <Glyph>{"◷"}</Glyph> Time of day
                      </>,
                    ],
                  ]
                : []),
            ]}
            value={timing ? "Time" : chartType}
            onChange={(id) =>
              set(
                id === "Time"
                  ? { timing: true }
                  : { timing: false, chartType: id },
              )
            }
          />
        </>
      )}
    </>
  );
}

const ideasShown = 6;
function TextPanel({ s, config, set }) {
  const { name } = config;
  const [from, setFrom] = useState(0);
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
  return (
    <>
      <h4>
        <label htmlFor="tagline">Tagline</label>
        <small>{name.length}/40</small>
      </h4>
      <input
        id="tagline"
        placeholder="My year in AI"
        value={name}
        maxLength={40}
        onChange={(e) => set({ name: e.target.value })}
      />
      <h4>
        Or pick one
        <button
          className="link"
          onClick={() =>
            setFrom(from + ideasShown < ideas.length ? from + ideasShown : 0)
          }
        >
          More ideas
        </button>
      </h4>
      <div className="ideas" role="group" aria-label="Tagline ideas">
        {ideas.slice(from, from + ideasShown).map((line) => (
          <button
            key={line}
            aria-pressed={name === line}
            onClick={() => set({ name: line })}
          >
            {line}
          </button>
        ))}
      </div>
    </>
  );
}

export function Editor({ mode, s, config, update, filter }) {
  const card = useRef(),
    tabs = useRef();
  const { name, color, visible, scene, range, chartRange, size } = config;
  const set = (change) => update({ ...config, ...change });
  const show = (k) => visible.includes(k);
  const timed = s.timeBands.some(Boolean);
  const timing = !!(timed && config.timing);
  const animated = isAnimated(scene);
  const [tab, setTab] = useState("Background");
  const [picked, pick] = useState("GIF");
  const format = animated ? picked : "PNG";
  const [playing, setPlaying] = useState(
    () => animated && !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  // The preview pauses meanwhile, which leaves more of the computer for the export.
  const [busy, setBusy] = useState(false);
  // Whether the two charts have months of their own. Kept here to survive a tab change.
  const [apart, setApart] = useState(range.join() !== chartRange.join());
  const dated = [
    show("Activity") && span(range),
    show("Monthly usage") && !timing && span(chartRange),
  ].filter(Boolean);
  // Every tab says what is chosen now, which also shows that it can be changed.
  const summary = {
    Background: scenes[scene],
    Months: new Set(dated).size > 1 ? "Two ranges" : (dated[0] ?? "Not shown"),
    Stats: visible.length + " of " + fields.length,
    Text: name || "My year in AI",
  };
  const names = Object.keys(summary);
  function arrows(e) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = (names.indexOf(tab) + step + names.length) % names.length;
    setTab(names[next]);
    tabs.current.children[next].focus();
  }
  const panel = { s, config, set, show, timed, timing };
  return (
    <div className="editor">
      <div className="stage">
        <Segments
          label="Card size"
          options={Object.entries(sizes).map(
            ([id, { title, width, height }]) => [
              id,
              <>
                <span
                  className="shape"
                  style={{ aspectRatio: width + "/" + height }}
                />
                {title}
              </>,
            ],
          )}
          value={size}
          onChange={(size) => set({ size })}
        />
        <Stage onPick={setTab}>
          <Card
            {...{ s, mode, filter, size, config, cardRef: card }}
            live={animated && playing && !busy && "preview"}
          />
        </Stage>
        <div className="stageBar">
          {animated && (
            <button onClick={() => setPlaying(!playing)}>
              <span aria-hidden="true">{playing ? "Ⅱ" : "▶"}</span>
              {playing ? "Pause" : "Play"}
            </button>
          )}
          <small>{tap} any part of the card to edit it</small>
        </div>
      </div>
      <div className="editorPanel">
        <h3>Customize</h3>
        <div
          className="editorTabs"
          role="tablist"
          aria-label="Customize"
          ref={tabs}
          onKeyDown={arrows}
        >
          {names.map((id) => (
            <button
              key={id}
              role="tab"
              id={"tab-" + id}
              aria-selected={tab === id}
              aria-controls="editor-tab"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
            >
              {id}
              <small>{summary[id]}</small>
            </button>
          ))}
        </div>
        <div
          key={tab}
          className="editorBody"
          role="tabpanel"
          id="editor-tab"
          aria-labelledby={"tab-" + tab}
        >
          {tab === "Background" && <BackgroundPanel {...panel} />}
          {tab === "Months" && (
            <MonthsPanel
              {...panel}
              {...{ apart, setApart }}
              openStats={() => setTab("Stats")}
            />
          )}
          {tab === "Stats" && <StatsPanel {...panel} />}
          {tab === "Text" && <TextPanel {...panel} />}
        </div>
        <div className="editorShare">
          {animated && (
            <Segments
              label="File type"
              options={["GIF", "PNG", "Video"].map((id) => [id, id])}
              value={format}
              disabled={busy}
              onChange={(id) => {
                pick(id);
                // Show what will be saved.
                setPlaying(
                  id !== "PNG" &&
                    !matchMedia("(prefers-reduced-motion: reduce)").matches,
                );
              }}
            />
          )}
          <ShareActions
            card={card}
            scene={scene}
            color={color}
            format={format}
            busy={busy}
            setBusy={setBusy}
            detail={pixels(sizes[size]) + " · " + sizes[size].hint}
            design={
              size +
              JSON.stringify([{ ...config, size: undefined }, mode, filter])
            }
            s={s}
            visible={visible}
            size={size}
            setSize={(size) => set({ size })}
          />
        </div>
      </div>
    </div>
  );
}
