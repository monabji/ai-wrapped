import React, { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Glyph, isAnimated, artifactRenderer, gifTime } from "./terminal";
import { isColor } from "./scenes";
import { compact } from "./stats";
import { countExport, linkTag } from "./count";

const site = "https://tokenflex.codes";
const touch = matchMedia("(pointer: coarse)").matches;
const canShareFiles = !!navigator.canShare?.({
  files: [new File([""], "card.png", { type: "image/png" })],
});
// Phones hand the image to the app itself. Computers have no such path, so the image goes
// through the clipboard or a download instead.
const shareSheet = touch && canShareFiles;
const paste = /Mac/.test(navigator.userAgent) ? "⌘V" : "Ctrl+V";

const XLogo = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
  </svg>
);
const InstagramLogo = () => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
  >
    <rect x="2" y="2" width="20" height="20" rx="5.6" />
    <circle cx="12" cy="12" r="4.6" />
    <circle cx="17.6" cy="6.4" r="1.3" fill="currentColor" stroke="none" />
  </svg>
);

// Only mentions numbers that are visible on the card.
export function postText(s, visible) {
  const facts = [
    visible.includes("Total tokens") && compact(s.tokens) + " tokens",
    visible.includes("Active days") &&
      s.active + (s.active === 1 ? " active day" : " active days"),
    visible.includes("Longest streak") && "a " + s.streak + "-day streak",
  ].filter(Boolean);
  return (
    "My " +
    s.year +
    " in AI" +
    (facts.length ? ": " + facts.join(", ") : "") +
    ".\n\nWhat does yours look like?"
  );
}

// `design` identifies the card's current look, so an unchanged card is rendered once.
export function ShareActions({
  card,
  design,
  s,
  visible,
  size,
  setSize,
  scene,
  color,
  format,
  detail,
  busy,
  setBusy,
}) {
  const [status, setStatus] = useState(null);
  const cached = useRef({});

  function render(key = design) {
    if (cached.current.key !== key) cached.current = { key, file: draw() };
    // A failed render must not stick.
    cached.current.file.catch(() => (cached.current = {}));
    return cached.current.file;
  }
  async function ready() {
    const node = card.current;
    await document.fonts.ready;
    await Promise.all(
      [...node.querySelectorAll("img")].map((img) => img.decode()),
    );
    return node;
  }
  async function draw() {
    const node = await ready();
    const { toBlob } = await import("html-to-image");
    const art = isAnimated(scene) && node.querySelector(".panorama canvas");
    const blob = await toBlob(node, {
      // PNG always uses the poster frame, even while previewing a GIF.
      onCloneNode(original, copy) {
        if (original !== art) return;
        // Color scenes keep their saved still underneath the animation.
        if (isColor(scene)) return void (copy.style.display = "none");
        const poster = art.cloneNode(false);
        artifactRenderer(poster, scene, color)(gifTime(scene, 0));
        copy.src = poster.toDataURL();
      },
      pixelRatio: 2,
      style: { transform: "none" },
    });
    if (!blob) throw Error();
    return new File([blob], "ai-wrapped-" + s.year + ".png", {
      type: "image/png",
    });
  }
  function save(file) {
    const a = document.createElement("a");
    a.download = file.name;
    a.href = URL.createObjectURL(file);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  // Must start inside the click: Safari only accepts a promised image.
  const copy = (file) =>
    navigator.clipboard.write([new ClipboardItem({ "image/png": file })]);
  // Browsers may block a tab opened after rendering, so a link is always left behind.
  function visit(url, label, text) {
    const tab = window.open(url, "_blank");
    if (tab) tab.opener = null;
    setStatus({ text, url, label });
  }
  async function run(kind, work, exported = size) {
    setBusy(true);
    setStatus(null);
    try {
      await work();
      countExport(kind, exported);
    } catch (e) {
      if (e.name === "NotAllowedError")
        setStatus({ text: "Your card is ready. Tap again to share it." });
      else if (e.name === "NotSupportedError")
        setStatus({
          text: "This browser cannot make videos. Download the GIF instead.",
          failed: true,
        });
      else if (e.name !== "AbortError")
        setStatus({ text: "Export failed. Please try again.", failed: true });
    } finally {
      setBusy(false);
    }
  }
  const download = () =>
    run("png", async () => {
      save(await render());
      setStatus({ text: "Saved to your downloads." });
    });
  const downloadGif = () =>
    run("gif", async () => {
      setStatus({ text: "Preparing GIF…" });
      const { renderGif } = await import("./gif");
      const blob = await renderGif(await ready(), scene, color, (percent) =>
        setStatus({ text: "Creating GIF… " + percent + "%" }),
      );
      save(
        new File([blob], "ai-wrapped-" + s.year + "-" + size + ".gif", {
          type: "image/gif",
        }),
      );
      setStatus({ text: "GIF saved to your downloads." });
    });
  const downloadVideo = () =>
    run("video", async () => {
      setStatus({ text: "Preparing video…" });
      const { renderVideo } = await import("./video");
      const video = await renderVideo(await ready(), scene, color, (percent) =>
        setStatus({ text: "Creating video… " + percent + "%" }),
      );
      const type = video.name.split(".").pop();
      save(
        new File([video], "ai-wrapped-" + s.year + "-" + size + "." + type, {
          type: video.type,
        }),
      );
      setStatus({
        text:
          type === "mp4"
            ? "Video saved to your downloads."
            : "Saved as WebM, because this browser cannot make MP4 videos.",
      });
    });
  const copyImage = () =>
    run("copy", async () => {
      const file = render();
      try {
        await copy(file);
        setStatus({ text: "Image copied." });
      } catch {
        save(await file);
        setStatus({
          text: "This browser cannot copy images, so the card was downloaded.",
        });
      }
    });
  const postToX = () =>
    run("x", async () => {
      const text = postText(s, visible);
      const file = render();
      if (shareSheet)
        return navigator.share({
          files: [await file],
          text: text + "\n" + site,
        });
      let copied = true;
      try {
        await copy(file);
      } catch {
        copied = false;
        save(await file);
      }
      visit(
        "https://x.com/intent/post?" + new URLSearchParams({ text, url: site }),
        "Open X",
        copied
          ? "Image copied. Press " + paste + " in your post to add it."
          : "Card downloaded. Attach it to your post.",
      );
    });
  const postToInstagram = () => {
    // Instagram crops wide images to a sliver.
    const key = size === "wide" ? design.replace(/^wide/, "post") : design;
    if (size === "wide") flushSync(() => setSize("post"));
    const exported = size === "wide" ? "post" : size;
    const work = async () => {
      const file = await render(key);
      if (shareSheet) return navigator.share({ files: [file] });
      save(file);
      visit(
        "https://www.instagram.com/",
        "Open Instagram",
        "Card downloaded. In Instagram choose Create, then select it.",
      );
    };
    return run("instagram", work, exported);
  };
  const downloads = { PNG: download, GIF: downloadGif, Video: downloadVideo };
  return (
    <div className="shareActions">
      <button className="primary" disabled={busy} onClick={downloads[format]}>
        <Glyph>{"↓"}</Glyph>
        {"Download " + (format === "Video" ? "video" : format)}
      </button>
      <div>
        <button disabled={busy} onClick={copyImage}>
          <Glyph>{"❐"}</Glyph>
          Copy image
        </button>
        <button disabled={busy} onClick={postToX}>
          <XLogo />
          Post to X
        </button>
        <button
          disabled={busy}
          aria-label="Post to Instagram"
          onClick={postToInstagram}
        >
          <InstagramLogo />
          Instagram
        </button>
      </div>
      <p
        className={status ? undefined : "idle"}
        role={status?.failed ? "alert" : "status"}
      >
        {status ? status.text : detail}{" "}
        {status?.url && (
          <a href={status.url} target="_blank" rel="noopener noreferrer">
            {status.label} ↗
          </a>
        )}
      </p>
    </div>
  );
}

const agent = navigator.userAgent;
export const phone =
  /Android|iPhone|iPod|iPad/.test(agent) ||
  (/Mac/.test(agent) && navigator.maxTouchPoints > 1);

// Usage lives on a computer, so a phone can only pass the page along.
export function SendToLaptop({ year, command }) {
  const [copied, setCopied] = useState(false);
  // Keeps the tag, so a card made on the laptop still counts for the original link.
  const from = linkTag();
  const link = location.origin + "/" + (from ? "?from=" + from : "");
  const title = "Make my " + year + " AI Wrapped";
  const mail =
    "mailto:?subject=" +
    encodeURIComponent(title) +
    "&body=" +
    encodeURIComponent(
      "Open this on the computer you code on:\n" +
        link +
        "\n\nOr paste this in Terminal (needs Node.js):\n" +
        command,
    );
  async function send() {
    try {
      await navigator.share({
        title,
        text: "Open this on the computer you code on:",
        url: link,
      });
    } catch (e) {
      if (e.name !== "AbortError") location.href = mail;
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt("Copy this link:", link);
    }
  }
  return (
    <div className="sendToLaptop">
      <button
        type="button"
        className="primary"
        onClick={navigator.share ? send : () => (location.href = mail)}
      >
        <Glyph>{"→"}</Glyph>
        Send to my laptop
      </button>
      <div>
        <a className="button" href={mail}>
          Email it
        </a>
        <button type="button" onClick={copy} aria-live="polite">
          {copied ? "Copied ✓" : "Copy link"}
        </button>
      </div>
    </div>
  );
}
