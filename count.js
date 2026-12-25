const hosted = import.meta.env?.MODE === "hosted";

const send = (event) =>
  fetch("/api/count", {
    method: "POST",
    keepalive: true,
    body: JSON.stringify(event),
  }).catch(() => {});

// The tag of the first tagged link this browser opened, such as tokenflex.codes/?from=reddit.
export function linkTag() {
  try {
    return localStorage.getItem("tokenflex-from") ?? undefined;
  } catch {
    return undefined;
  }
}

// Counts a visit from a tagged link, then takes the tag out of the address so a reload or a
// copied address is not counted again. Anything after the # stays for the page to read.
export function countVisit() {
  if (!hosted) return;
  const url = new URL(location.href);
  const from = url.searchParams.get("from")?.toLowerCase();
  if (!from) return;
  url.searchParams.delete("from");
  history.replaceState(history.state, "", url);
  if (!/^[a-z0-9-]{1,32}$/.test(from)) return;
  try {
    if (!linkTag()) localStorage.setItem("tokenflex-from", from);
  } catch {
    // Without storage the visit still counts, but later cards cannot be matched to it.
  }
  send({ kind: "visit", from });
}

// Tells the public site's counter that an image was exported. Sends the button, the size and
// the tag of the link that brought this browser here, if any.
export function countExport(kind, size) {
  if (!hosted) return;
  try {
    const first = !localStorage.getItem("tokenflex-exported");
    localStorage.setItem("tokenflex-exported", "1");
    send({ kind, size, first, from: linkTag() });
  } catch {
    // Counting must never get in the way of an export.
  }
}
