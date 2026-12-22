import React from "react";
import {
  ChevronDown,
  Layers,
  CalendarDays,
  Flame,
  MessageSquare,
  ChartColumn,
  ChartLine,
  Cpu,
  Sparkles,
  Clock3,
  Trophy,
  Grid2X2,
  Boxes,
} from "lucide-react";
import {
  sources,
  months,
  compact,
  shortDate,
  summarizeDays,
  weekdays,
} from "./stats";
export function Logo({ id }) {
  const icon = sources[id][1];
  return icon ? <img width="20" alt="" src={"/" + icon + ".svg"} /> : <Boxes />;
}
export const metrics = [
  "Total tokens",
  "Requests",
  "Active days",
  "Longest streak",
];
export function Metrics({ s, show = () => true }) {
  return (
    <div className="metrics panel">
      {[Layers, MessageSquare, CalendarDays, Flame].map(
        (Icon, i) =>
          show(metrics[i]) && (
            <div key={i}>
              <label>
                <Icon />
                {metrics[i]}
              </label>
              <strong>
                {
                  [
                    compact(s.tokens),
                    s.requests ? s.requests.toLocaleString("en-US") : "—",
                    s.active,
                    s.streak,
                  ][i]
                }
              </strong>
              {i >= 2 && <small> days</small>}
            </div>
          ),
      )}
    </div>
  );
}
export function Range({ range: [start, end], onChange, prefix = "" }) {
  return (
    <span className="range">
      {["Start month", "End month"].map((title, i) => (
        <React.Fragment key={title}>
          {i === 1 && "–"}
          <label>
            {months[i ? end : start]}
            <ChevronDown />
            <select
              aria-label={prefix + title}
              value={i ? end : start}
              onChange={(e) => {
                const n = Number(e.target.value);
                onChange(i ? [Math.min(start, n), n] : [n, Math.max(end, n)]);
              }}
            >
              {months.map((m, j) => (
                <option key={m} value={j}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        </React.Fragment>
      ))}
    </span>
  );
}
export function Activity({ s, range, onChange }) {
  const [start, end] = range;
  const first = Date.UTC(s.year, start);
  const pad = new Date(first).getUTCDay();
  const days = s.days.slice(
    (first - Date.UTC(s.year, 0)) / 86400000,
    (Date.UTC(s.year, end + 1) - Date.UTC(s.year, 0)) / 86400000,
  );
  const cols = Math.ceil((pad + days.length) / 7);
  const max = Math.max(1, ...s.days.map((d) => d.value || 0));
  const summary = summarizeDays(days);
  const { peakDay, active, tokens, averages, streak } = summary;
  const band =
    cols <= 11
      ? "brief"
      : cols <= 24
        ? "medium"
        : cols <= 35
          ? "long"
          : "yearly";
  const maximum = Math.max(1, ...averages);
  const records =
    start === 0 && end === 11
      ? [
          ["Peak date", shortDate(peakDay?.date)],
          ["Top weekday", summary.peakWeekday || "—"],
          [
            "Weekend",
            summary.weekendShare === null ? "—" : summary.weekendShare + "%",
          ],
          [
            "Per active day",
            active ? compact(Math.round(tokens / active)) : "—",
          ],
        ]
      : [
          ["Active days", active],
          ["Tokens", compact(tokens)],
          ["Peak date", shortDate(peakDay?.date)],
          ["Best streak", streak + "d"],
        ];

  return (
    <section className="panel activity">
      <h2>
        <Grid2X2 />
        Activity
        {onChange ? (
          <Range range={range} onChange={onChange} />
        ) : (
          <small>
            {months[start]}
            {start !== end && " – " + months[end]}
          </small>
        )}
        <span className="legend">
          Less{" "}
          {[0, 1, 2, 3, 4].map((i) => (
            <i key={i} className={"level" + i} />
          ))}{" "}
          More
        </span>
      </h2>
      <div className={"period " + band} style={{ "--weeks": cols }}>
        <div className="activityCharts">
          <div className={"calendar" + (end - start < 8 ? " short" : "")}>
            <div className="axis">
              <span>Mon</span>
              <span>Wed</span>
              <span>Fri</span>
            </div>
            <div className="year">
              <div className="months">
                {months.map(
                  (m, i) =>
                    i >= start &&
                    i <= end && (
                      <span
                        key={m}
                        style={{
                          left:
                            (Math.floor(
                              (pad + (Date.UTC(s.year, i) - first) / 86400000) /
                                7,
                            ) *
                              100) /
                              cols +
                            "%",
                        }}
                      >
                        {m}
                      </span>
                    ),
                )}
              </div>
              <div
                className="grid"
                style={{ gridTemplateColumns: "repeat(" + cols + ",1fr)" }}
              >
                {Array.from({ length: pad }, (_, i) => (
                  <b key={i} />
                ))}
                {days.map(({ date, value }) => (
                  <i
                    key={date}
                    className={
                      "level" +
                      (value === undefined
                        ? 0
                        : 1 + Math.floor(3.99 * Math.sqrt(value / max)))
                    }
                    data-tip={
                      date +
                      " · " +
                      (value || 0).toLocaleString("en-US") +
                      " tokens"
                    }
                  />
                ))}
              </div>
            </div>
          </div>
          {band !== "yearly" && (
            <div className="weekday">
              <small>Tokens / active day</small>
              {[6, 0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i}>
                  <span>{weekdays[i]}</span>
                  <div>
                    <b
                      style={{
                        width: ((averages[i] || 0) * 100) / maximum + "%",
                      }}
                    />
                  </div>
                  <span>
                    {averages[i] === null
                      ? "—"
                      : compact(Math.round(averages[i]))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="periodStats">
          {records.map(([name, value]) => (
            <span key={name}>
              {name} <b>{value}</b>
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
export function ChartControls({ config, update }) {
  return (
    <div className="chartControls">
      <Range
        prefix="Monthly "
        range={config.chartRange}
        onChange={(chartRange) => update({ ...config, chartRange })}
      />
      <div>
        {["Line", "Bar"].map((type) => (
          <button
            key={type}
            title={type + " chart"}
            aria-label={type + " chart"}
            aria-pressed={config.chartType === type}
            onClick={() => update({ ...config, chartType: type })}
          >
            {type === "Line" ? <ChartLine /> : <ChartColumn />}
          </button>
        ))}
      </div>
    </div>
  );
}
export function Monthly({ s, mode, setMode, config, update }) {
  const active = mode === "Active days";
  const [start, end] = config.chartRange;
  const line = config.chartType === "Line";
  const values = (
    active
      ? months.map(
          (_, i) =>
            s.days.filter(
              (d) =>
                d.value !== undefined && Number(d.date.slice(5, 7)) === i + 1,
            ).length,
        )
      : s.monthly
  ).slice(start, end + 1);
  const max = Math.max(...values, 1),
    unit = 10 ** Math.floor(Math.log10(max / 4)),
    step = Math.max(1, Math.ceil(max / 4 / unit) * unit);
  const points = values.map((v, i) => [
    ((i + 0.5) * 100) / values.length,
    100 - (v * 25) / step,
  ]);
  const path = points.map((p) => p.join(",")).join(" ");
  const gradient = React.useId().replaceAll(":", "");
  return (
    <section className="panel bars">
      <h2>
        {line ? <ChartLine /> : <ChartColumn />}
        Monthly usage{" "}
        {!setMode && (
          <small className="chartDates">
            {months[start]}
            {start !== end && " – " + months[end]}
          </small>
        )}
        <small>
          {setMode ? (
            <label>
              {mode}
              <ChevronDown />
              <select
                aria-label="Monthly metric"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option>Tokens</option>
                <option>Active days</option>
              </select>
            </label>
          ) : (
            mode
          )}
        </small>
      </h2>
      {setMode && <ChartControls config={config} update={update} />}
      <div className="plot">
        {[4, 3, 2, 1, 0].map((i) => (
          <div key={i} className="line">
            <span>{compact(step * i)}</span>
          </div>
        ))}
        {line && values.length > 1 && (
          <svg
            className="trend"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="currentColor" stopOpacity=".32" />
                <stop
                  offset="100%"
                  stopColor="currentColor"
                  stopOpacity=".02"
                />
              </linearGradient>
            </defs>
            <polygon
              fill={"url(#" + gradient + ")"}
              points={
                points[0][0] + ",100 " + path + " " + points.at(-1)[0] + ",100"
              }
            />
            <polyline
              points={path}
              stroke="currentColor"
              vectorEffect="non-scaling-stroke"
              fill="none"
              strokeWidth="2"
            />
          </svg>
        )}
        <div className="columns">
          {values.map((n, i) => (
            <div
              key={i}
              data-tip={
                months[start + i] +
                " · " +
                n.toLocaleString("en-US") +
                " " +
                mode.toLowerCase()
              }
            >
              {line ? (
                <i className="point" style={{ top: points[i][1] + "%" }} />
              ) : (
                <b style={{ height: (n * 25) / step + "%" }} />
              )}
              <span>{months[start + i]}</span>
              {values.length === 1 && <em>{compact(n)}</em>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
export function Providers({ s }) {
  return (
    <section className="panel providers">
      <h2>
        <Boxes />
        Providers
      </h2>
      {s.breakdown.map(({ id, total }) => (
        <div className="provider" key={id}>
          <Logo id={id} />
          {sources[id][0]}
          <div>
            <b style={{ width: (100 * total) / (s.tokens || 1) + "%" }} />
          </div>
          <span>{compact(total)}</span>
          <small>{Math.round((total * 100) / (s.tokens || 1))}%</small>
        </div>
      ))}
    </section>
  );
}

export function Models({ s }) {
  return (
    <section className="panel models">
      <h2>
        <Cpu />
        Top 3 models<small>Tokens</small>
      </h2>
      {s.topModels.map(([name, count], i) => {
        const share = (count * 100) / (s.tokens || 1);
        return (
          <div className="rank" key={name}>
            <small>0{i + 1}</small>
            <span title={name}>{name}</span>
            <b>{compact(count)}</b>
            <small>{share.toFixed(1)}%</small>
            <div>
              <div style={{ width: share + "%" }} />
            </div>
          </div>
        );
      })}
    </section>
  );
}

export function Highlights({ s, sample }) {
  const covered = s.timeBands.reduce((a, b) => a + b, 0);
  const lines = [
    [
      "Peak day",
      s.peakDay
        ? shortDate(s.peakDay.date) +
          " · " +
          compact(s.peakDay.value) +
          " tokens"
        : "—",
    ],
    [
      "Longest streak",
      s.streak
        ? shortDate(s.streakStart) +
          (s.streak > 1 ? " – " + shortDate(s.streakEnd) : "")
        : "—",
    ],
    ["Most tokens by weekday", s.peakWeekday || "—"],
    [
      "Weekend share",
      s.weekendShare === null ? "—" : s.weekendShare + "% of tokens",
    ],
    [
      "Tokens per active day",
      s.active ? Math.round(s.tokens / s.active).toLocaleString("en-US") : "—",
    ],
    ["Peak month", s.peak || "—"],
    ["Models used", s.modelCount],
    ["First activity", shortDate(s.first)],
    ["Last activity", shortDate(s.last)],
  ];
  if (s.topTen !== null) lines.push(["Top 10 days", s.topTen + "% of tokens"]);
  return (
    <>
      <div className={"insights" + (covered ? " timed" : "")}>
        <section className="panel">
          <h2>
            <Sparkles />
            Year highlights <small>{s.year}</small>
          </h2>
          <dl>
            {lines.map(([title, value]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        {covered > 0 && <TimeOfDay s={s} sample={sample} />}
      </div>
      <section className="panel leaders">
        <h2>
          <Trophy />
          Top model by month<small>Token share</small>
        </h2>
        <div>
          {s.leaders.map((leader, i) => (
            <div key={i}>
              <small>{months[i]}</small>
              <b>{leader?.model || "—"}</b>
              {leader && <span>{leader.share}%</span>}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

export function TimeOfDay({ s, sample }) {
  const covered = s.timeBands.reduce((a, b) => a + b, 0);
  if (!covered) return null;
  return (
    <section className="panel timing">
      <h2>
        <Clock3 />
        When tokens were used
      </h2>
      {["00–06", "06–12", "12–18", "18–24"].map((label, i) => (
        <div key={i}>
          <span>{label}</span>
          <div>
            <b style={{ width: (100 * s.timeBands[i]) / covered + "%" }} />
          </div>
          <span>{Math.round((100 * s.timeBands[i]) / covered)}%</span>
        </div>
      ))}
      <small>
        {sample ? "Demo" : "Local scans"} · Device time · {compact(covered)} of{" "}
        {compact(s.tokens)} tokens
      </small>
    </section>
  );
}
