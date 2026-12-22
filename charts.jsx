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
export function Activity({ s }) {
  const pad = new Date(Date.UTC(s.year, 0)).getUTCDay(),
    cols = Math.ceil((pad + s.days.length) / 7);
  const max = Math.max(1, ...s.days.map((d) => d.value || 0));
  return (
    <section className="panel activity">
      <h2>
        <Grid2X2 />
        Activity{" "}
        <span className="legend">
          Less{" "}
          {[0, 1, 2, 3, 4].map((i) => (
            <i key={i} className={"level" + i} />
          ))}{" "}
          More
        </span>
      </h2>
      <div className="calendar">
        <div className="axis">
          <span>Mon</span>
          <span>Wed</span>
          <span>Fri</span>
        </div>
        <div className="year">
          <div className="months">
            {months.map((m, i) => (
              <span
                key={m}
                style={{
                  left:
                    (Math.floor(
                      (pad +
                        (Date.UTC(s.year, i) - Date.UTC(s.year, 0)) /
                          86400000) /
                        7,
                    ) *
                      100) /
                      cols +
                    "%",
                }}
              >
                {m}
              </span>
            ))}
          </div>
          <div
            className="grid"
            style={{ gridTemplateColumns: "repeat(" + cols + ",1fr)" }}
          >
            {Array.from({ length: pad }, (_, i) => (
              <b key={i} />
            ))}
            {s.days.map(({ date, value }) => (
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
