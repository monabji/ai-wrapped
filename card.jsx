import React, { useLayoutEffect, useRef } from "react";
import { Artifact, artworks, ColorScene, Glyph, Title } from "./terminal";
import { Scene } from "./art";
import { tints } from "./scenes";
import {
  Activity,
  Metrics,
  metrics,
  Models,
  Monthly,
  TimeOfDay,
  Logo,
} from "./charts";
import { sources } from "./stats";

// Drawn at half size and exported at 2x.
export const sizes = {
  post: { title: "Post", width: 540, height: 675, hint: "4:5 feeds" },
  wide: { title: "Wide", width: 800, height: 450, hint: "X, LinkedIn" },
  story: { title: "Story", width: 540, height: 960, hint: "Stories, Reels" },
};
export const pixels = ({ width, height }) => width * 2 + " × " + height * 2;

export function Brand() {
  return (
    <b className="brand">
      <Glyph>{">_"}</Glyph>
      tokenflex<span>.</span>codes
    </b>
  );
}
export function Background({ scene, color, live = false, thumb = false }) {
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
    <>
      <img
        className="landscape"
        src={"/scenes/" + (thumb ? "thumb/" : "") + scene + ".webp"}
        alt=""
      />
      {!thumb && <ColorScene key={scene} scene={scene} live={live} />}
    </>
  );
}
export function Panorama({ scene, color, live = false }) {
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

// The finished card, scaled to the width of its frame.
export function Card({ s, config, mode, filter, size, live, cardRef }) {
  const frame = useRef();
  const { width, height } = sizes[size];
  const { name, color, visible, scene, range } = config;
  const show = (k) => visible.includes(k);
  // These stay on one line, which leaves the picture its full height.
  const shown = s.breakdown.length > 4 ? 3 : 4;
  useLayoutEffect(() => {
    const resize = () =>
      frame.current?.style.setProperty(
        "--zoom",
        frame.current.clientWidth / width,
      );
    const obs = new ResizeObserver(resize);
    obs.observe(frame.current);
    resize();
    return () => obs.disconnect();
  }, [width]);
  return (
    <div
      className={"cardFrame " + size}
      ref={frame}
      style={{ aspectRatio: width + "/" + height }}
    >
      <article
        ref={cardRef}
        className={size}
        style={{ "--accent": color, width, height }}
      >
        <div className="cardIntro">
          <div className="row">
            <Brand />
            {s.year}
          </div>
          <Panorama scene={scene} color={color} live={live} />
          <Title />
          <div className="caption">
            {name || "My year in AI"}
            {filter && " · " + sources[filter][0]}
          </div>
          {metrics.some(show) && <Metrics s={s} show={show} />}
        </div>
        <div className="cardCharts">
          {show("Activity") && <Activity s={s} range={range} />}
          {show("Monthly usage") &&
            (config.timing && s.timeBands.some(Boolean) ? (
              <TimeOfDay s={s} />
            ) : (
              <Monthly s={s} mode={mode} config={config} />
            ))}
          {show("Providers") && (
            <div className="mini">
              {s.breakdown.slice(0, shown).map(({ id, total }) => (
                <span key={id}>
                  <Logo id={id} />
                  {sources[id][2] ?? sources[id][0]}{" "}
                  {Math.round((100 * total) / (s.tokens || 1))}%
                </span>
              ))}
              {s.breakdown.length > shown && (
                <span>+{s.breakdown.length - shown} more</span>
              )}
            </div>
          )}
          {show("Top 3 models") && <Models s={s} />}
        </div>
        <footer className="cardDomain">tokenflex.codes</footer>
      </article>
    </div>
  );
}
