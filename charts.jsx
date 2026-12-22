import React from "react";
import {
  ChevronDown,
  Layers,
  CalendarDays,
  Flame,
  MessageSquare,
  ChartColumn,
  Grid2X2,
  Boxes,
} from "lucide-react";
import { sources, months, compact } from "./stats";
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
export function Range({ range: [start, end], onChange }) {
  return (
    <span className="range">
      {["Start month", "End month"].map((title, i) => (
        <React.Fragment key={title}>
          {i === 1 && "–"}
          <label>
            {months[i ? end : start]}
            <ChevronDown />
            <select
              aria-label={title}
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
                          (pad + (Date.UTC(s.year, i) - first) / 86400000) / 7,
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
    </section>
  );
}
export function Bars({ s, mode, setMode }) {
  const active = mode === "Active days";
  const values = active
    ? months.map(
        (_, i) =>
          s.days.filter(
            (d) =>
              d.value !== undefined && Number(d.date.slice(5, 7)) === i + 1,
          ).length,
      )
    : s.monthly;
  const max = Math.max(...values, 1),
    unit = 10 ** Math.floor(Math.log10(max / 4)),
    step = Math.ceil(max / 4 / unit) * unit;
  return (
    <section className="panel bars">
      <h2>
        <ChartColumn />
        Monthly usage{" "}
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
      <div className="plot">
        {[4, 3, 2, 1, 0].map((i) => (
          <div key={i} className="line">
            <span>{compact(step * i)}</span>
          </div>
        ))}
        <div className="columns">
          {values.map((n, i) => (
            <div
              key={i}
              data-tip={
                months[i] +
                " · " +
                n.toLocaleString("en-US") +
                " " +
                mode.toLowerCase()
              }
            >
              <b style={{ height: (n * 25) / step + "%" }} />
              <span>{months[i]}</span>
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
